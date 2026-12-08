//! What the Webpify UI reaches in Rust: the conversion itself, and the
//! A conversion runs on the runtime's blocking threads, so the window keeps
use nsh_core::prelude::*;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use webpify::{
    CompressionMode, ConversionOptions, ConversionReport, OutputFormat, ProgressReporter,
    ReplaceInputMode, ReportFormat, WebpifyCore,
    discovery::{DiscoveryOptions, discover_files},
};

#[native_module("webpify-native")]
fn native(registry: &mut Registry) {
    registry.module::<Convert>().module::<Picker>();
}

#[derive(JsObject, Default, Clone)]
pub struct Options {
    /// Folder of images to read.
    pub input: String,
    /// Where the webp files go; empty means `<input>/webp_output`.
    pub output: String,
    /// 0 to 100: quantisation strength when lossy, effort when lossless.
    pub quality: f64,
    /// Pixel-perfect output, frequently larger than the input.
    pub lossless: bool,
    /// `webp` or `avif`. AVIF has no lossless path.
    pub format: String,
    /// Comma-separated extensions, or empty for every supported format.
    pub formats: String,
    /// Skip files smaller than this, in KB; 0 reads every size.
    pub min_size: f64,
    /// Skip files larger than this, in MB; 0 means no limit.
    pub max_size: f64,
    /// Replace an output that already exists.
    pub overwrite: bool,
    /// Keep the source folder's subdirectories under the output.
    pub preserve_structure: bool,
    /// Also convert existing .webp files.
    pub reencode_webp: bool,
    /// Parallel threads; 0 uses every core.
    pub threads: f64,
    /// `off`, `recycle` or `delete`: what happens to a source once converted.
    pub replace_input: String,
}

#[derive(JsObject, Default, Clone)]
pub struct Scan {
    pub files: f64,
    pub bytes: f64,
    pub skipped: f64,
    pub error: String,
}

#[derive(JsObject, Default, Clone)]
pub struct Progress {
        pub total: f64,
        pub processed: f64,
        pub failed: f64,
        pub done: f64,
        pub error: String,
        pub summary: String,
        pub log: Vec<String>,
}

fn current() -> &'static Mutex<Option<Arc<Run>>> {
    static CURRENT: OnceLock<Mutex<Option<Arc<Run>>>> = OnceLock::new();
    CURRENT.get_or_init(|| Mutex::new(None))
}

struct Run {
    progress: Mutex<Progress>,
    cancelled: AtomicBool,
    /// Kept from the run that finished, so saving a report needs no re-run.
    report: Mutex<Option<ConversionReport>>,
}

impl Run {
    fn publish(&self, edit: impl FnOnce(&mut Progress)) {
        if let Ok(mut p) = self.progress.lock() {
            edit(&mut p);
        }
    }
}

struct RunReporter(Arc<Run>);

impl ProgressReporter for RunReporter {
    fn set_total_files(&self, total: usize) {
        self.0.publish(|p| p.total = total as f64);
    }

    fn update_progress(&self, processed: usize, failed: usize) {
        self.0.publish(|p| {
            p.processed = processed as f64;
            p.failed = failed as f64;
        });
    }

    fn report_success(&self, file_path: &str, original_size: u64, compressed_size: u64) {
        let saved = if original_size > 0 {
            (original_size.saturating_sub(compressed_size)) as f64 / original_size as f64 * 100.0
        } else {
            0.0
        };
        self.0
            .publish(|p| p.log.push(format!("{file_path}: saved {saved:.0}%")));
    }

    fn report_error(&self, file_path: &str, error: &str) {
        self.0
            .publish(|p| p.log.push(format!("{file_path}: {error}")));
    }

    fn finish_conversion(&self) {
        self.0.publish(|p| p.done = 1.0);
    }
}

/// Starts and watches one conversion at a time.
#[module]
pub struct Convert;

#[module]
impl Convert {
    /// Starts converting `input` into `output` and returns at once; poll
    /// `poll` for what the run has done. Returns a refusal, or `""`.
    ///
    /// `async` so it runs as a task: the runtime's thread helpers are only
    /// available inside one.
    pub async fn start(options: Options) -> String {
        if busy() {
            return "a conversion is already running".to_owned();
        }
        let run = Arc::new(Run {
            progress: Mutex::new(Progress::default()),
            cancelled: AtomicBool::new(false),
            report: Mutex::new(None),
        });
        if let Ok(mut slot) = current().lock() {
            *slot = Some(run.clone());
        }

        let options = to_conversion(&options);
        let reporter = Arc::clone(&run);
        // Not awaited: the work runs on the blocking pool either way, and the
        // UI polls for progress instead of waiting for the run to end.
        drop(blocking(move || {
            let mut core = WebpifyCore::new(options);
            let result = core.run_with_progress(Some(Box::new(RunReporter(reporter.clone()))));
            if let Ok(report) = &result
                && let Ok(mut slot) = reporter.report.lock()
            {
                *slot = Some(report.clone());
            }
            reporter.publish(|p| {
                p.done = 1.0;
                match result {
                    Ok(report) => {
                        p.summary = format!(
                            "{} converted, {} failed, {} skipped, {} to {} bytes",
                            report.processed_files,
                            report.failed_files,
                            report.skipped_files,
                            report.original_size,
                            report.compressed_size,
                        )
                    }
                    Err(error) => p.error = format!("{error:#}"),
                }
            });
        }));

        String::new()
    }

    /// What `start` would convert, without converting it: the dry run the
    /// GUI needs to say how much work a folder is before paying for it.
    pub async fn scan(options: Options) -> Scan {
        let options = to_conversion(&options);
        blocking(move || {
            let discovery = DiscoveryOptions::from(&options);
            match discover_files(&options.input_dir, &discovery) {
                Ok(files) => Scan {
                    files: files.len() as f64,
                    bytes: files.iter().map(|f| f.size).sum::<u64>() as f64,
                    skipped: 0.0,
                    error: String::new(),
                },
                Err(error) => Scan {
                    error: format!("{error:#}"),
                    ..Scan::default()
                },
            }
        })
        .await
        .unwrap_or_else(|error| Scan {
            error: format!("scan failed: {error}"),
            ..Scan::default()
        })
    }

    /// What the run has published so far; empty when none has started.
    pub fn poll() -> Progress {
        current()
            .lock()
            .ok()
            .and_then(|slot| {
                slot.as_ref()
                    .map(|r| r.progress.lock().ok().map(|p| p.clone()))
            })
            .flatten()
            .unwrap_or_default()
    }

    /// Writes the last run's report into `dir` as `format` (`json`, `csv` or
    /// `html`) and returns the path written, or the error.
    pub async fn save_report(dir: String, format: String) -> String {
        let report = current()
            .lock()
            .ok()
            .and_then(|slot| slot.as_ref().and_then(|r| r.report.lock().ok().and_then(|g| g.clone())));
        let Some(report) = report else {
            return "no finished run to report on".to_owned();
        };
        let format = match format.as_str() {
            "csv" => ReportFormat::Csv,
            "html" => ReportFormat::Html,
            _ => ReportFormat::Json,
        };
        let dir = PathBuf::from(dir);
        blocking(move || match webpify::generate_report(&report, &format, &dir) {
            Ok(path) => path.display().to_string(),
            Err(error) => format!("{error:#}"),
        })
        .await
        .unwrap_or_else(|error| format!("report task failed: {error}"))
    }

    /// Marks the running conversion cancelled. The core has no cancellation
    /// of its own, so the UI stops watching; files already queued still
    /// convert in the background.
    pub fn cancel() {
        if let Ok(slot) = current().lock()
            && let Some(run) = slot.as_ref()
        {
            run.cancelled.store(true, Ordering::Relaxed);
        }
    }
}

/// The UI's flat fields as the library's options. Kept in one place so the
/// two descriptions of a run cannot drift.
fn to_conversion(o: &Options) -> ConversionOptions {
    let formats: Vec<String> = o
        .formats
        .split(',')
        .map(|f| f.trim().trim_start_matches('.').to_lowercase())
        .filter(|f| !f.is_empty())
        .collect();
    let built = ConversionOptions::default();
    ConversionOptions {
        input_dir: PathBuf::from(&o.input),
        output_dir: (!o.output.is_empty()).then(|| PathBuf::from(&o.output)),
        quality: o.quality.clamp(0.0, 100.0) as u8,
        mode: if o.lossless {
            CompressionMode::Lossless
        } else {
            CompressionMode::Lossy
        },
        threads: (o.threads > 0.0).then(|| o.threads as usize),
        formats: if formats.is_empty() {
            built.formats.clone()
        } else {
            formats
        },
        overwrite: o.overwrite,
        preserve_structure: o.preserve_structure,
        max_size: (o.max_size > 0.0).then(|| o.max_size as u64),
        min_size: o.min_size.max(0.0) as u64,
        replace_input: match o.replace_input.as_str() {
            "recycle" => ReplaceInputMode::Recycle,
            "delete" => ReplaceInputMode::Delete,
            _ => ReplaceInputMode::Off,
        },
        reencode_webp: o.reencode_webp,
        dry_run: false,
        generate_report: false,
        output_format: if o.format.eq_ignore_ascii_case("avif") {
            OutputFormat::Avif
        } else {
            OutputFormat::Webp
        },
        ..built
    }
}

fn busy() -> bool {
    current()
        .lock()
        .ok()
        .and_then(|slot| {
            slot.as_ref()
                .map(|r| r.progress.lock().ok().map(|p| p.done < 1.0))
        })
        .flatten()
        .unwrap_or(false)
}

/// The system's own folder picker.
#[module]
pub struct Picker;

#[module]
impl Picker {
    /// The folder the user picked, or `""` when they cancelled.
    pub async fn folder() -> String {
        blocking(|| {
            rfd::FileDialog::new()
                .set_title("Choose a folder of images")
                .pick_folder()
        })
        .await
        .ok()
        .flatten()
        .map(|path| path.display().to_string())
        .unwrap_or_default()
    }
}
