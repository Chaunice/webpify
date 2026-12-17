use anyhow::{Context, Result};
use chrono::Utc;
use rayon::prelude::*;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::Ordering;
use std::time::Instant;

use crate::{
    ConversionReport, ReplaceInputMode,
    config::ConversionOptions,
    converter::{ConvertedSizes, ImageConverter},
    discovery::{DiscoveryOptions, FileInfo, discover_files},
    progress::ProgressReporter,
    stats::ConversionStats,
    timings,
};

/// What happened to one file. A skipped file is not a conversion, so it must
enum Outcome {
    Skipped,
    /// The encode would have been larger than the input, so nothing was
    /// written: batch conversion exists to save space.
    Grown {
        original_size: u64,
        would_be: u64,
    },
    Converted {
        original_size: u64,
        compressed_size: u64,
    },
}

pub struct WebpifyCore {
    options: ConversionOptions,
    stats: ConversionStats,
    /// Output directories already created — skips a stat+mkdir per file.
    created_dirs: Mutex<HashSet<PathBuf>>,
}

impl WebpifyCore {
    /// Create a new core engine with the given options
    pub fn new(options: ConversionOptions) -> Self {
        Self {
            options,
            stats: ConversionStats::new(),
            created_dirs: Mutex::new(HashSet::new()),
        }
    }

    /// Run the complete conversion process
    pub fn run(&mut self) -> Result<ConversionReport> {
        self.run_with_progress(None)
    }

    /// Run the conversion process with progress reporting
    pub fn run_with_progress(
        &mut self,
        progress_reporter: Option<Box<dyn ProgressReporter>>,
    ) -> Result<ConversionReport> {
        let start_time = Instant::now();
        let start_time_utc = Utc::now();

        // Create output directory
        let output_dir = self.options.get_output_dir();
        std::fs::create_dir_all(&output_dir).context("Failed to create output directory")?;

        // Scan input files with the shared discovery rules
        let files = discover_files(
            &self.options.input_dir,
            &DiscoveryOptions::from(&self.options),
        )?;

        if files.is_empty() {
            return Ok(self.base_report(start_time_utc, start_time, output_dir));
        }

        // Report progress
        if let Some(reporter) = &progress_reporter {
            reporter.set_total_files(files.len());
        }

        // Execute conversion. With an explicit thread count, run on a scoped
        // pool so repeated runs (GUI) actually honor the current setting —
        // the global pool can only be configured once per process.
        let result = match self.options.threads {
            Some(threads) => rayon::ThreadPoolBuilder::new()
                .num_threads(threads)
                .build()
                .context("Failed to build thread pool")?
                .install(|| self.convert_images(&files, &output_dir, progress_reporter)),
            None => self.convert_images(&files, &output_dir, progress_reporter),
        };
        result?;

        if let Some(breakdown) = timings::report(files.len() as u64, start_time.elapsed()) {
            eprint!("{breakdown}");
        }

        let mut report = self.base_report(start_time_utc, start_time, output_dir);
        report.total_files = files.len() as u64;
        report.processed_files = self.stats.processed_count.load(Ordering::Relaxed);
        report.failed_files = self.stats.error_count.load(Ordering::Relaxed);
        report.skipped_files = self.stats.skipped_count.load(Ordering::Relaxed);
        report.original_size = self.stats.original_size.load(Ordering::Relaxed);
        report.compressed_size = self.stats.compressed_size.load(Ordering::Relaxed);
        report.compression_ratio = self.stats.get_compression_ratio();
        report.files_per_second = self.stats.processed_count.load(Ordering::Relaxed) as f64
            / report.duration.as_secs_f64();
        report.bytes_per_second = (self.stats.compressed_size.load(Ordering::Relaxed) as f64
            / report.duration.as_secs_f64()) as u64;
        report.format_stats = self.stats.get_format_stats();
        report.errors = self.stats.get_errors();

        Ok(report)
    }

    /// Build the report skeleton shared by every run outcome.
    fn base_report(
        &self,
        start_time: chrono::DateTime<Utc>,
        start_instant: Instant,
        output_dir: PathBuf,
    ) -> ConversionReport {
        ConversionReport {
            start_time,
            end_time: Utc::now(),
            duration: start_instant.elapsed(),
            input_dir: self.options.input_dir.clone(),
            output_dir,
            thread_count: self
                .options
                .threads
                .unwrap_or_else(rayon::current_num_threads),
            quality: self.options.quality,
            mode: format!("{:?}", self.options.mode),
            ..ConversionReport::default()
        }
    }

    /// Convert images with parallel processing
    fn convert_images(
        &self,
        files: &[FileInfo],
        output_dir: &Path,
        progress_reporter: Option<Box<dyn ProgressReporter>>,
    ) -> Result<()> {
        let converter = ImageConverter::new_with_dry_run(
            self.options.quality,
            &self.options.mode,
            &self.options.output_format,
            self.options.dry_run,
        );

        // Process files in parallel
        if let Some(reporter) = &progress_reporter {
            reporter.start_conversion();
        }

        files.par_iter().for_each(|file| {
            if progress_reporter
                .as_ref()
                .is_some_and(|reporter| reporter.should_stop())
            {
                return;
            }
            let input_path = &file.path;
            let result = self.process_single_file(&converter, input_path, output_dir);

            match result {
                Ok(Outcome::Skipped) => {}
                Ok(Outcome::Grown {
                    original_size,
                    would_be,
                }) => {
                    if let Some(reporter) = &progress_reporter {
                        reporter.report_grown(&input_path.display().to_string());
                    }
                    log::info!(
                        "{} skipped: {} bytes would grow to {}",
                        input_path.display(),
                        original_size,
                        would_be
                    );
                }
                Ok(Outcome::Converted {
                    original_size,
                    compressed_size,
                }) => {
                    self.stats.record_success(original_size, compressed_size);

                    if let Some(reporter) = &progress_reporter {
                        reporter.report_success(
                            &input_path.display().to_string(),
                            original_size,
                            compressed_size,
                        );
                    }

                    // Handle input file replacement
                    if !self.options.dry_run
                        && let Err(e) = self.handle_input_replacement(input_path)
                    {
                        log::warn!(
                            "Failed to handle input replacement for {}: {}",
                            input_path.display(),
                            e
                        );
                    }
                }
                Err(e) => {
                    let message = format!("{e:#}");
                    self.stats
                        .record_error(input_path.display().to_string(), message.clone());
                    if let Some(reporter) = &progress_reporter {
                        reporter.report_error(&input_path.display().to_string(), &message);
                    }
                    log::error!("Failed to convert {}: {:#}", input_path.display(), e);
                }
            }

            // Report progress
            if let Some(reporter) = &progress_reporter {
                reporter.update_progress(
                    self.stats.processed_count.load(Ordering::Relaxed) as usize,
                    self.stats.error_count.load(Ordering::Relaxed) as usize,
                );
            }
        });

        if let Some(reporter) = &progress_reporter {
            reporter.finish_conversion();
        }

        Ok(())
    }

    /// Process a single file conversion
    fn process_single_file(
        &self,
        converter: &ImageConverter,
        input_path: &Path,
        output_dir: &Path,
    ) -> Result<Outcome> {
        let output_path = self.calculate_output_path(input_path, output_dir)?;

        if output_path.exists() && !self.options.overwrite {
            self.stats.record_skip();
            return Ok(Outcome::Skipped);
        }

        // Create output directory if needed — once per directory, not per
        // file: the output root already exists, so this is one cached insert
        // instead of one stat+mkdir syscall per file.
        if let Some(parent) = output_path.parent()
            && self
                .created_dirs
                .lock()
                .unwrap()
                .insert(parent.to_path_buf())
        {
            std::fs::create_dir_all(parent)
                .with_context(|| format!("Failed to create directory: {}", parent.display()))?;
        }

        // Record format statistics
        if let Some(extension) = input_path.extension().and_then(|ext| ext.to_str()) {
            self.stats.record_format(&extension.to_lowercase());
        }

        // Perform conversion
        match converter.convert_to_webp(input_path, &output_path)? {
            ConvertedSizes::Written {
                original_size,
                compressed_size,
            } => Ok(Outcome::Converted {
                original_size,
                compressed_size,
            }),
            ConvertedSizes::Skipped {
                original_size,
                would_be,
            } => {
                self.stats.record_skip();
                log::info!(
                    "{} would have grown from {} to {} bytes; skipped",
                    input_path.display(),
                    original_size,
                    would_be
                );
                Ok(Outcome::Grown {
                    original_size,
                    would_be,
                })
            }
            ConvertedSizes::DryRun => Ok(Outcome::Converted {
                original_size: 0,
                compressed_size: 0,
            }),
        }
    }

    /// Calculate the output path for a given input file
    fn calculate_output_path(&self, input_path: &Path, output_dir: &Path) -> Result<PathBuf> {
        let relative_path = input_path
            .strip_prefix(&self.options.input_dir)
            .with_context(|| {
                format!(
                    "Input path {} is not under input directory {}",
                    input_path.display(),
                    self.options.input_dir.display()
                )
            })?;

        let output_path = if self.options.preserve_structure {
            output_dir.join(relative_path)
        } else {
            output_dir.join(input_path.file_name().context("Failed to get filename")?)
        };

        // Change extension to the output format
        Ok(output_path.with_extension(self.options.output_format.extension()))
    }

    /// Handle input file replacement after successful conversion
    fn handle_input_replacement(&self, input_path: &Path) -> Result<()> {
        match self.options.replace_input {
            ReplaceInputMode::Off => Ok(()),
            ReplaceInputMode::Recycle => {
                trash::delete(input_path).with_context(|| {
                    format!("Failed to move to recycle bin: {}", input_path.display())
                })?;
                Ok(())
            }
            ReplaceInputMode::Delete => {
                std::fs::remove_file(input_path)
                    .with_context(|| format!("Failed to delete file: {}", input_path.display()))?;
                Ok(())
            }
        }
    }

    /// Get current conversion statistics
    pub fn get_stats(&self) -> &ConversionStats {
        &self.stats
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::ConversionOptions;
    use image::RgbImage;

    fn options_for(input: &Path, output: &Path) -> ConversionOptions {
        ConversionOptions {
            input_dir: input.to_path_buf(),
            output_dir: Some(output.to_path_buf()),
            quality: 80,
            mode: crate::CompressionMode::Lossy,
            // one thread keeps the report counters deterministic
            threads: Some(1),
            min_size: 0,
            ..ConversionOptions::default()
        }
    }

    /// Write `count` PNGs into `dir` and return their total byte size.
    fn write_images(dir: &Path, count: usize) -> u64 {
        let mut total = 0;
        for i in 0..count {
            let path = dir.join(format!("img{i}.png"));
            RgbImage::from_fn(64, 64, |x, y| {
                image::Rgb([(x + i as u32) as u8, y as u8, (i * 20) as u8])
            })
            .save(&path)
            .unwrap();
            total += std::fs::metadata(&path).unwrap().len();
        }
        total
    }

    #[test]
    fn a_reporter_that_asks_to_stop_abandons_the_rest() {
        use crate::progress::ProgressReporter;

        struct Stopper;
        impl ProgressReporter for Stopper {
            fn set_total_files(&self, _total: usize) {}
            fn update_progress(&self, _processed: usize, _failed: usize) {}
            fn should_stop(&self) -> bool {
                true
            }
        }

        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("in");
        let output = dir.path().join("out");
        std::fs::create_dir_all(&input).unwrap();
        write_images(&input, 3);

        let mut core = WebpifyCore::new(options_for(&input, &output));
        let report = core.run_with_progress(Some(Box::new(Stopper))).unwrap();

        assert_eq!(report.total_files, 3);
        assert_eq!(report.processed_files, 0);
        assert!(!output.join("img0.webp").exists());
    }

    #[test]
    fn run_converts_every_file_and_fills_the_report() {
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("in");
        let output = dir.path().join("out");
        std::fs::create_dir_all(&input).unwrap();
        let input_bytes = write_images(&input, 3);

        let mut core = WebpifyCore::new(options_for(&input, &output));
        let report = core.run().unwrap();

        assert_eq!(report.total_files, 3);
        assert_eq!(report.processed_files, 3);
        assert_eq!(report.skipped_files, 0);
        assert_eq!(report.failed_files, 0);
        assert_eq!(
            report.thread_count, 1,
            "the report names the configured pool"
        );
        assert_eq!(report.original_size, input_bytes);
        assert!(report.compressed_size > 0);
        assert!(report.errors.is_empty());
    }

    #[test]
    fn skipped_files_are_not_counted_as_processed() {
        // Regression: process_single_file returned Ok((0, 0)) for an existing
        // output and the caller unconditionally recorded a success, so the
        // processed counter always equalled the total file count.
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("in");
        let output = dir.path().join("out");
        std::fs::create_dir_all(&input).unwrap();
        write_images(&input, 3);

        let mut first = WebpifyCore::new(options_for(&input, &output));
        assert_eq!(first.run().unwrap().processed_files, 3);

        let mut second = WebpifyCore::new(options_for(&input, &output));
        let report = second.run().unwrap();

        assert_eq!(report.total_files, 3);
        assert_eq!(report.skipped_files, 3);
        assert_eq!(
            report.processed_files, 0,
            "a skipped file is not a conversion"
        );
        assert_eq!(report.compressed_size, 0);
    }

    #[test]
    fn overwrite_reconverts_what_it_would_otherwise_skip() {
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("in");
        let output = dir.path().join("out");
        std::fs::create_dir_all(&input).unwrap();
        write_images(&input, 2);

        let mut first = WebpifyCore::new(options_for(&input, &output));
        assert_eq!(first.run().unwrap().processed_files, 2);

        let mut opts = options_for(&input, &output);
        opts.overwrite = true;
        let mut second = WebpifyCore::new(opts);
        let report = second.run().unwrap();

        assert_eq!(report.skipped_files, 0);
        assert_eq!(report.processed_files, 2);
    }

    #[test]
    fn dry_run_reports_files_but_no_sizes() {
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("in");
        let output = dir.path().join("out");
        std::fs::create_dir_all(&input).unwrap();
        write_images(&input, 2);

        let mut opts = options_for(&input, &output);
        opts.dry_run = true;
        let mut core = WebpifyCore::new(opts);
        let report = core.run().unwrap();

        assert_eq!(report.total_files, 2);
        assert_eq!(report.processed_files, 2);
        assert_eq!(report.original_size, 0, "dry runs must not report sizes");
        assert_eq!(report.compressed_size, 0);
        assert_eq!(report.compression_ratio, 0.0);
        assert_eq!(output.read_dir().unwrap().count(), 0, "nothing written");
    }

    #[test]
    fn empty_input_dir_returns_a_clean_report() {
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("in");
        let output = dir.path().join("out");
        std::fs::create_dir_all(&input).unwrap();

        let mut core = WebpifyCore::new(options_for(&input, &output));
        let report = core.run().unwrap();

        assert_eq!(report.total_files, 0);
        assert_eq!(report.processed_files, 0);
        assert!(report.errors.is_empty());
    }
}
