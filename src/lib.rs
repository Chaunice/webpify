//! # Webpify Library
//!
//! High-performance batch image to WebP converter core library.
//!
//! This library provides the core functionality for converting images to WebP format,
//! with support for parallel processing, different compression modes, and comprehensive
//! progress tracking.

pub mod config;
pub mod converter;
pub mod core;
pub mod discovery;
pub mod options;
pub mod progress;
pub mod stats;
pub mod timings;
pub mod utils;

// Re-export commonly used types
pub use config::{Config, ConversionOptions, ProfileConfig};
pub use converter::{ConvertedSizes, ImageConverter};
pub use core::WebpifyCore;
pub use progress::ProgressReporter;
pub use stats::ConversionStats;
pub use utils::{ImageValidationError, format_duration, is_valid_image_file, validate_image_file};

use anyhow::Result;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Main conversion report structure
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ConversionReport {
    pub start_time: DateTime<Utc>,
    pub end_time: DateTime<Utc>,
    pub duration: Duration,
    pub input_dir: PathBuf,
    pub output_dir: PathBuf,
    pub total_files: u64,
    pub processed_files: u64,
    pub failed_files: u64,
    pub skipped_files: u64,
    pub original_size: u64,
    pub compressed_size: u64,
    pub compression_ratio: f64,
    pub files_per_second: f64,
    pub bytes_per_second: u64,
    pub thread_count: usize,
    pub quality: u8,
    pub mode: String,
    pub format_stats: HashMap<String, u64>,
    pub errors: Vec<String>,
}

impl Default for ConversionReport {
    /// Empty report — the base every run outcome starts from.
    fn default() -> Self {
        let now = Utc::now();
        Self {
            start_time: now,
            end_time: now,
            duration: Duration::ZERO,
            input_dir: PathBuf::new(),
            output_dir: PathBuf::new(),
            total_files: 0,
            processed_files: 0,
            failed_files: 0,
            skipped_files: 0,
            original_size: 0,
            compressed_size: 0,
            compression_ratio: 0.0,
            files_per_second: 0.0,
            bytes_per_second: 0,
            thread_count: 0,
            quality: 0,
            mode: String::new(),
            format_stats: HashMap::new(),
            errors: Vec::new(),
        }
    }
}

/// Report output formats
#[derive(Debug, Clone, PartialEq)]
pub enum ReportFormat {
    Json,
    Csv,
    Html,
}

/// Compression modes for WebP conversion
#[derive(Debug, Clone, PartialEq)]
pub enum CompressionMode {
    /// Lossless compression (larger files but perfect quality)
    Lossless,
    /// Lossy compression (smaller files with slight quality loss)
    Lossy,
    /// Auto mode (intelligently choose based on image characteristics)
    Auto,
}

/// Output format for converted images
#[derive(Debug, Clone, PartialEq)]
pub enum OutputFormat {
    Webp,
    Avif,
}

impl OutputFormat {
    pub fn extension(&self) -> &'static str {
        match self {
            OutputFormat::Webp => "webp",
            OutputFormat::Avif => "avif",
        }
    }
}

/// How to handle input files after successful conversion
#[derive(Debug, Clone, PartialEq)]
pub enum ReplaceInputMode {
    /// Do not delete input files (default)
    Off,
    /// Move input files to recycle bin after successful conversion
    Recycle,
    /// Permanently delete input files after successful conversion
    Delete,
}

/// Write a conversion report to `dir` and return the path written.
///
/// The directory is the caller's: the CLI passes the working directory, the
/// GUI the folder the user is looking at. A silent `println!` was the old
/// behaviour, which a GUI cannot show.
pub fn generate_report(
    report: &ConversionReport,
    format: &ReportFormat,
    dir: &Path,
) -> Result<PathBuf> {
    let path = match format {
        ReportFormat::Json => write_json_report(report, dir)?,
        ReportFormat::Csv => write_csv_report(report, dir)?,
        ReportFormat::Html => write_html_report(report, dir)?,
    };
    println!("Report saved to: {}", path.display());
    Ok(path)
}

fn write_json_report(report: &ConversionReport, dir: &Path) -> Result<PathBuf> {
    let json = serde_json::to_string_pretty(report)?;
    let path = dir.join("webpify_report.json");
    std::fs::write(&path, json)?;
    Ok(path)
}

fn write_csv_report(report: &ConversionReport, dir: &Path) -> Result<PathBuf> {
    let path = dir.join("webpify_report.csv");
    let mut writer = csv::Writer::from_path(&path)?;
    writer.write_record(["metric", "value"])?;

    let start_time = report
        .start_time
        .format("%Y-%m-%d %H:%M:%S UTC")
        .to_string();
    let end_time = report.end_time.format("%Y-%m-%d %H:%M:%S UTC").to_string();
    let input_dir = report.input_dir.display().to_string();
    let output_dir = report.output_dir.display().to_string();
    let rows: [(&str, String); 17] = [
        ("start_time", start_time),
        ("end_time", end_time),
        ("duration_seconds", report.duration.as_secs().to_string()),
        ("input_dir", input_dir),
        ("output_dir", output_dir),
        ("total_files", report.total_files.to_string()),
        ("processed_files", report.processed_files.to_string()),
        ("failed_files", report.failed_files.to_string()),
        ("skipped_files", report.skipped_files.to_string()),
        ("original_size_bytes", report.original_size.to_string()),
        ("compressed_size_bytes", report.compressed_size.to_string()),
        (
            "compression_ratio",
            format!("{:.2}", report.compression_ratio),
        ),
        (
            "files_per_second",
            format!("{:.2}", report.files_per_second),
        ),
        ("bytes_per_second", report.bytes_per_second.to_string()),
        ("thread_count", report.thread_count.to_string()),
        ("quality", report.quality.to_string()),
        ("mode", report.mode.clone()),
    ];
    for (metric, value) in rows {
        writer.write_record([metric, value.as_str()])?;
    }
    writer.flush()?;
    Ok(path)
}

fn write_html_report(report: &ConversionReport, dir: &Path) -> Result<PathBuf> {
    let html = format!(
        r#"<!DOCTYPE html>
<html>
<head>
    <title>Webpify Conversion Report</title>
    <style>
        body {{ font-family: Arial, sans-serif; margin: 40px; }}
        .header {{ color: #2c3e50; }}
        .stats {{ background: #f8f9fa; padding: 20px; border-radius: 5px; }}
        .metric {{ margin: 10px 0; }}
        .success {{ color: #27ae60; }}
        .error {{ color: #e74c3c; }}
    </style>
</head>
<body>
    <h1 class="header">Webpify Conversion Report</h1>
    <div class="stats">
        <div class="metric"><strong>Duration:</strong> {} seconds</div>
        <div class="metric"><strong>Files Processed:</strong> <span class="success">{}</span></div>
        <div class="metric"><strong>Files Failed:</strong> <span class="error">{}</span></div>
        <div class="metric"><strong>Files Skipped:</strong> {}</div>
        <div class="metric"><strong>Compression Ratio:</strong> {:.2}%</div>
        <div class="metric"><strong>Processing Speed:</strong> {:.2} files/sec</div>
        <div class="metric"><strong>Quality:</strong> {}</div>
        <div class="metric"><strong>Mode:</strong> {}</div>
    </div>
</body>
</html>"#,
        report.duration.as_secs(),
        report.processed_files,
        report.failed_files,
        report.skipped_files,
        report.compression_ratio * 100.0,
        report.files_per_second,
        report.quality,
        report.mode
    );

    let path = dir.join("webpify_report.html");
    std::fs::write(&path, html)?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn report_lands_in_the_directory_it_is_given() {
        let dir = tempfile::tempdir().unwrap();
        for (format, name) in [
            (ReportFormat::Json, "webpify_report.json"),
            (ReportFormat::Csv, "webpify_report.csv"),
            (ReportFormat::Html, "webpify_report.html"),
        ] {
            let path = generate_report(&ConversionReport::default(), &format, dir.path()).unwrap();
            assert_eq!(path, dir.path().join(name));
            assert!(path.exists(), "{name} was not written");
        }
    }

    #[test]
    fn csv_report_quotes_paths_with_commas_and_quotes() {
        let dir = tempfile::tempdir().unwrap();
        let report = ConversionReport {
            input_dir: PathBuf::from("/tmp/a, b \"quoted\"\nline"),
            output_dir: PathBuf::from("/tmp/out, x"),
            mode: "Lossy, custom".to_string(),
            ..ConversionReport::default()
        };
        let path = generate_report(&report, &ReportFormat::Csv, dir.path()).unwrap();

        let mut reader = csv::Reader::from_path(&path).unwrap();
        let mut rows = HashMap::new();
        for record in reader.records() {
            let record = record.unwrap();
            rows.insert(
                record.get(0).unwrap().to_string(),
                record.get(1).unwrap().to_string(),
            );
        }
        assert_eq!(rows["input_dir"], report.input_dir.display().to_string());
        assert_eq!(rows["output_dir"], report.output_dir.display().to_string());
        assert_eq!(rows["mode"], "Lossy, custom");
    }

    #[test]
    fn default_report_is_all_zeroes_with_no_errors() {
        let report = ConversionReport::default();
        assert_eq!(report.total_files, 0);
        assert_eq!(report.processed_files, 0);
        assert_eq!(report.failed_files, 0);
        assert!(report.errors.is_empty());
        assert!(report.format_stats.is_empty());
    }
}
