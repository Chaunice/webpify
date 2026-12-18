//! What the Webpify UI reaches in Rust: the conversion itself, and the folder
//! picker. A run goes to the runtime's blocking threads, so the window keeps
//! painting while it happens.
use nsh_core::prelude::*;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use webpify::{
    CompressionMode, ConversionOptions, ConversionReport, OutputFormat, ProgressReporter,
    ReplaceInputMode, ReportFormat, WebpifyCore,
    discovery::{DiscoveryOptions, discover_files},
    is_valid_image_file,
};

#[native_module("webpify-native")]
fn native(registry: &mut Registry) {
    registry.module::<Convert>().module::<Picker>();
}

#[derive(JsObject, Default, Clone, Debug)]
pub struct Options {
    pub input: String,
    pub output: String,
    pub quality: f64,
    pub lossless: bool,
    pub format: String,
    pub formats: String,
    pub min_size: f64,
    pub max_size: f64,
    pub overwrite: bool,
    pub preserve_structure: bool,
    pub reencode_webp: bool,
    pub threads: f64,
    pub replace_input: String,
}

#[derive(JsObject, Default, Clone, Debug)]
pub struct Scan {
    pub files: f64,
    pub bytes: f64,
    pub skipped: f64,
    pub error: String,
    pub note: String,
    pub estimated_saved: f64,
    pub sampled: f64,
}

#[derive(JsObject, Default, Clone, Debug)]
pub struct LogEntry {
    pub path: String,
    pub saved: i32,
    pub before: f64,
    pub after: f64,
    pub failed: bool,
    pub error: String,
}

#[derive(JsObject, Default, Clone, Debug)]
pub struct Progress {
    pub total: f64,
    pub processed: f64,
    pub failed: f64,
    pub done: f64,
    pub error: String,
    pub summary: String,
    pub log: Vec<LogEntry>,
    pub grown: f64,
    pub bytes_before: f64,
    pub bytes_after: f64,
    pub elapsed_ms: f64,
}

/// Encodes a few files for real and scales their saving up to the batch.
///
/// Sampling rather than converting everything: the answer is wanted before a
/// run, and a scan that takes as long as the run is not a scan. Mixed batches
/// make the estimate rough, so the UI says so.
fn estimate_saving(
    files: &[(std::path::PathBuf, u64)],
    options: &webpify::ConversionOptions,
) -> (f64, f64) {
    const SAMPLE: usize = 3;
    if files.is_empty() {
        return (0.0, 0.0);
    }
    let step = (files.len() / SAMPLE).max(1);
    let sample: Vec<_> = files.iter().step_by(step).take(SAMPLE).collect();
    let converter = webpify::ImageConverter::new_with_dry_run(
        options.quality,
        &options.mode,
        &options.output_format,
        false,
    );
    let Ok(dir) = tempfile::tempdir() else {
        return (0.0, 0.0);
    };
    let mut before = 0u64;
    let mut after = 0u64;
    let mut counted = 0u64;
    for (path, size) in &sample {
        let out = dir.path().join(format!("s{counted}"));
        if converter.convert_to_webp(path, &out).is_ok() {
            before += size;
            after += std::fs::metadata(&out).map(|m| m.len()).unwrap_or(*size);
            counted += 1;
        }
    }
    if counted == 0 || before == 0 || after >= before {
        return (0.0, counted as f64);
    }
    let ratio = (before - after) as f64 / before as f64;
    let total: u64 = files.iter().map(|(_, size)| size).sum();
    (total as f64 * ratio, counted as f64)
}

const ERR_REPORT_NO_RUN: &str = "!no run";
const ERR_REPORT_FAILED: &str = "!failed: ";

fn current() -> &'static Mutex<Option<Arc<Run>>> {
    static CURRENT: OnceLock<Mutex<Option<Arc<Run>>>> = OnceLock::new();
    CURRENT.get_or_init(|| Mutex::new(None))
}

struct Run {
    /// Counted atomically, not through `publish`: conversions run in parallel,
    /// and a read-modify-write on the shared Progress loses increments.
    grown: AtomicUsize,
    started: std::time::Instant,
    bytes_before: AtomicU64,
    bytes_after: AtomicU64,
    progress: Mutex<Progress>,
    cancelled: AtomicBool,
    report: Mutex<Option<ConversionReport>>,
}

impl Run {
    fn publish(&self, edit: impl FnOnce(&mut Progress)) {
        let mut p = self.progress.lock().expect("progress lock poisoned");
        edit(&mut p);
        p.grown = self.grown.load(Ordering::Relaxed) as f64;
        p.bytes_before = self.bytes_before.load(Ordering::Relaxed) as f64;
        p.bytes_after = self.bytes_after.load(Ordering::Relaxed) as f64;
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
            (original_size as f64 - compressed_size as f64) / original_size as f64 * 100.0
        } else {
            0.0
        };
        self.0
            .bytes_before
            .fetch_add(original_size, Ordering::Relaxed);
        self.0
            .bytes_after
            .fetch_add(compressed_size, Ordering::Relaxed);
        self.0.publish(|p| {
            p.log.push(LogEntry {
                path: file_path.to_string(),
                saved: saved.round() as i32,
                before: original_size as f64,
                after: compressed_size as f64,
                failed: false,
                error: String::new(),
            })
        });
    }

    fn report_grown(&self, _file_path: &str) {
        self.0.grown.fetch_add(1, Ordering::Relaxed);
    }

    fn should_stop(&self) -> bool {
        self.0.cancelled.load(Ordering::Relaxed)
    }

    fn report_error(&self, file_path: &str, error: &str) {
        self.0.publish(|p| {
            p.log.push(LogEntry {
                path: file_path.to_string(),
                saved: 0,
                before: 0.0,
                after: 0.0,
                failed: true,
                error: error.to_string(),
            });
        });
    }

    fn finish_conversion(&self) {
        let elapsed = self.0.started.elapsed().as_secs_f64() * 1000.0;
        self.0.publish(|p| {
            p.done = 1.0;
            p.elapsed_ms = elapsed;
        });
    }
}

/// Starts and polls a conversion run.
#[module]
pub struct Convert;

#[module]
impl Convert {
    // ~keep
    /// Starts converting `options` in the background; empty on success, or why it was refused.
    pub async fn start(options: Options) -> String {
        if busy() {
            return "a conversion is already running".to_owned();
        }
        let run = Arc::new(Run {
            grown: AtomicUsize::new(0),
            started: std::time::Instant::now(),
            bytes_before: AtomicU64::new(0),
            bytes_after: AtomicU64::new(0),
            progress: Mutex::new(Progress::default()),
            cancelled: AtomicBool::new(false),
            report: Mutex::new(None),
        });
        *current().lock().expect("run slot lock poisoned") = Some(run.clone());

        let options = to_conversion(&options);
        let reporter = Arc::clone(&run);
        // Not awaited: the work runs on the blocking pool either way, and the
        // UI polls for progress instead of waiting for the run to end.
        drop(blocking(move || {
            let mut core = WebpifyCore::new(options);
            let result = core.run_with_progress(Some(Box::new(RunReporter(reporter.clone()))));
            if let Ok(report) = &result {
                *reporter.report.lock().expect("report lock poisoned") = Some(report.clone());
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

    // ~keep
    /// Counts the files a run would convert and estimates the saving from a sample.
    pub async fn scan(options: Options) -> Scan {
        let options = to_conversion(&options);
        blocking(move || {
            let discovery = DiscoveryOptions::from(&options);
            match discover_files(&options.input_dir, &discovery) {
                Ok(files) => {
                    let (seen, note) = why_empty(&options.input_dir, &discovery, files.len());
                    let pairs: Vec<_> = files.iter().map(|f| (f.path.clone(), f.size)).collect();
                    let (estimated_saved, sampled) = estimate_saving(&pairs, &options);
                    Scan {
                        files: files.len() as f64,
                        bytes: files.iter().map(|f| f.size).sum::<u64>() as f64,
                        skipped: seen.saturating_sub(files.len()) as f64,
                        error: String::new(),
                        note,
                        estimated_saved,
                        sampled,
                    }
                }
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

    // ~keep
    /// The current run's progress, cloned for the UI.
    pub fn poll() -> Progress {
        let slot = current().lock().expect("run slot lock poisoned");
        let Some(run) = slot.as_ref().cloned() else {
            return Progress::default();
        };
        let mut p = run.progress.lock().expect("progress lock poisoned").clone();
        // Read the counter at poll time: conversions run in parallel, so the
        // last increment can land after the publish that carried it.
        p.grown = run.grown.load(Ordering::Relaxed) as f64;
        p
    }

    // ~keep
    /// Writes the last run's report into `dir`; the path, or a `!` message on failure.
    pub async fn save_report(dir: String, format: String) -> String {
        let report = current()
            .lock()
            .expect("run slot lock poisoned")
            .as_ref()
            .and_then(|run| run.report.lock().expect("report lock poisoned").clone());
        let Some(report) = report else {
            return ERR_REPORT_NO_RUN.to_owned();
        };
        let format = match format.as_str() {
            "csv" => ReportFormat::Csv,
            "html" => ReportFormat::Html,
            _ => ReportFormat::Json,
        };
        let dir = PathBuf::from(dir);
        blocking(
            move || match webpify::generate_report(&report, &format, &dir) {
                Ok(path) => path.display().to_string(),
                Err(error) => format!("{ERR_REPORT_FAILED}{error:#}"),
            },
        )
        .await
        .unwrap_or_else(|error| format!("{ERR_REPORT_FAILED}{error}"))
    }

    // ~keep
    /// Asks the current run to stop.
    pub fn cancel() {
        if let Some(run) = current().lock().expect("run slot lock poisoned").as_ref() {
            run.cancelled.store(true, Ordering::Relaxed);
        }
    }
}

/// Counts every file under the folder and says why the run would be empty, so
/// pressing Count files never answers with nothing at all.
fn why_empty(
    input: &std::path::Path,
    discovery: &DiscoveryOptions,
    found: usize,
) -> (usize, String) {
    let mut total = 0usize;
    let mut webp = 0usize;
    let mut images = 0usize;
    let mut readable = 0usize;
    for entry in walkdir::WalkDir::new(input).follow_links(false) {
        let Ok(entry) = entry else { continue };
        if !entry.file_type().is_file() {
            continue;
        }
        let Some(ext) = entry
            .path()
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_lowercase())
        else {
            continue;
        };
        total += 1;
        if ext == "webp" {
            webp += 1;
        }
        if discovery.formats.contains(&ext) {
            images += 1;
            if is_valid_image_file(entry.path()) {
                readable += 1;
            }
        }
    }
    if found > 0 {
        return (total, String::new());
    }
    let note = if total == 0 {
        "The folder has no files in it.".to_string()
    } else if images == 0 {
        format!("None of the {total} files is an image this converts to.")
    } else if readable == 0 {
        format!("None of the {images} images can be read as an image.")
    } else if webp == images && !discovery.reencode_webp {
        format!(
            "All {webp} images are already WebP. Turn on Re-encode WebP sources to convert them again."
        )
    } else {
        format!("None of the {images} images passes the size filter.")
    };
    (total, note)
}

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
        threads: (o.threads > 0.0).then_some(o.threads as usize),
        formats: if formats.is_empty() {
            built.formats.clone()
        } else {
            formats
        },
        overwrite: o.overwrite,
        preserve_structure: o.preserve_structure,
        max_size: (o.max_size > 0.0).then_some(o.max_size as u64),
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
    let slot = current().lock().expect("run slot lock poisoned");
    slot.as_ref()
        .is_some_and(|run| run.progress.lock().expect("progress lock poisoned").done < 1.0)
}

// ~keep
/// Opens the system's folder picker.
#[module]
pub struct Picker;

#[module]
impl Picker {
    // ~keep
    /// The chosen folder's path, or empty when the dialog was dismissed.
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn discovery() -> DiscoveryOptions {
        DiscoveryOptions::from(&ConversionOptions::default())
    }

    fn image(dir: &Path, name: &str, signature: &[u8]) -> PathBuf {
        image_of_size(dir, name, signature, 2048)
    }

    fn image_of_size(dir: &Path, name: &str, signature: &[u8], size: usize) -> PathBuf {
        let path = dir.join(name);
        let mut data = signature.to_vec();
        data.resize(size, 0);
        std::fs::write(&path, data).unwrap();
        path
    }

    /// The note a failed scan would show, given what discovery actually found.
    fn note(dir: &Path, opts: &DiscoveryOptions) -> String {
        let found = discover_files(dir, opts).unwrap().len();
        assert_eq!(found, 0, "the fixture is supposed to find nothing");
        why_empty(dir, opts, found).1
    }

    #[test]
    fn an_unreadable_image_is_not_blamed_on_the_size_filter() {
        let dir = tempfile::tempdir().unwrap();
        image(dir.path(), "broken.jpg", &[0x00, 0x11]);

        let said = note(dir.path(), &discovery());
        assert!(
            said.contains("can be read"),
            "a file with the right extension and the wrong bytes was blamed on the size filter: {said}"
        );
    }

    #[test]
    fn a_jpeg_named_png_is_counted_as_an_image() {
        let dir = tempfile::tempdir().unwrap();
        image(dir.path(), "really-jpeg.png", &[0xFF, 0xD8, 0xFF, 0xE0]);

        let opts = discovery();
        assert_eq!(discover_files(dir.path(), &opts).unwrap().len(), 1);
        assert_eq!(why_empty(dir.path(), &opts, 1).1, "");
    }

    #[test]
    fn a_file_that_is_too_large_is_blamed_on_the_size_filter() {
        let dir = tempfile::tempdir().unwrap();
        image_of_size(
            dir.path(),
            "big.jpg",
            &[0xFF, 0xD8, 0xFF, 0xE0],
            2 * 1024 * 1024,
        );

        let mut opts = discovery();
        opts.max_size_mb = Some(1);
        let said = note(dir.path(), &opts);
        assert!(said.contains("size filter"), "said {said}");
    }

    #[test]
    fn a_folder_of_webp_says_how_to_convert_it_again() {
        let dir = tempfile::tempdir().unwrap();
        image(dir.path(), "already.webp", b"RIFF\x00\x00\x00\x00WEBP");

        let said = note(dir.path(), &discovery());
        assert!(said.contains("Re-encode"), "said {said}");

        let mut opts = discovery();
        opts.reencode_webp = true;
        assert_eq!(discover_files(dir.path(), &opts).unwrap().len(), 1);
    }
}

#[cfg(test)]
mod gui_contract {
    /// ADR-0001 made config files a CLI-only workflow and the GUI form the only
    /// way to set an option. A `config` or `profile` field on the options struct
    /// would be the first step back towards the gap that ADR closed, so this
    /// fails rather than letting the decision erode one field at a time.
    #[test]
    fn the_gui_options_carry_no_config_file_surface() {
        let source = include_str!("lib.rs");
        let block = source
            .split_once("pub struct Options {")
            .expect("the options struct is where the GUI stops")
            .1
            .split_once("\n}")
            .expect("the struct is closed")
            .0;

        for field in block
            .lines()
            .map(str::trim)
            .filter(|l| l.starts_with("pub "))
        {
            let name = field
                .trim_start_matches("pub ")
                .split(':')
                .next()
                .unwrap_or("");
            assert!(
                !name.contains("config") && !name.contains("profile"),
                "the GUI grew a config-file field `{name}` (ADR-0001)"
            );
        }

        assert!(block.contains("pub input:"), "the struct was not parsed");
    }
}
