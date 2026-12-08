//! What the Webpify UI reaches in Rust: the conversion itself, and the
//! A conversion runs on the runtime's blocking threads, so the window keeps
use nsh_core::prelude::*;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use webpify::{CompressionMode, ConversionOptions, ProgressReporter, WebpifyCore};

#[native_module("webpify-native")]
fn native(registry: &mut Registry) {
    registry.module::<Convert>().module::<Picker>();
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
    pub async fn start(input: String, output: String, quality: i32, lossless: bool) -> String {
        if busy() {
            return "a conversion is already running".to_owned();
        }
        let run = Arc::new(Run {
            progress: Mutex::new(Progress::default()),
            cancelled: AtomicBool::new(false),
        });
        if let Ok(mut slot) = current().lock() {
            *slot = Some(run.clone());
        }

        let options = ConversionOptions {
            input_dir: PathBuf::from(&input),
            output_dir: Some(PathBuf::from(&output)),
            quality: quality.clamp(0, 100) as u8,
            mode: if lossless {
                CompressionMode::Lossless
            } else {
                CompressionMode::Lossy
            },
            min_size: 0,
            ..ConversionOptions::default()
        };

        let reporter = Arc::clone(&run);
        drop(blocking(move || {
            let mut core = WebpifyCore::new(options);
            let result = core.run_with_progress(Some(Box::new(RunReporter(reporter.clone()))));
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
