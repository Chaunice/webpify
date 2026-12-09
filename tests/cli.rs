use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use image::{ImageFormat, RgbImage};

fn webpify(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_webpify"))
        .args(args)
        .output()
        .expect("the built binary runs")
}

fn stdout(out: &Output) -> String {
    String::from_utf8_lossy(&out.stdout).into_owned()
}

fn stderr(out: &Output) -> String {
    String::from_utf8_lossy(&out.stderr).into_owned()
}

fn jpeg_in(dir: &Path, name: &str) -> PathBuf {
    let mut img = RgbImage::new(200, 200);
    for (x, y, pixel) in img.enumerate_pixels_mut() {
        *pixel = image::Rgb([(x * 3) as u8, (y * 7) as u8, 160]);
    }
    let path = dir.join(name);
    img.save_with_format(&path, ImageFormat::Jpeg)
        .expect("writes a jpeg fixture");
    path
}

#[test]
fn version_prints_and_exits_zero() {
    let out = webpify(&["--version"]);
    assert!(out.status.success(), "exit {:?}", out.status);
    assert!(
        stdout(&out).contains("webpify"),
        "stdout {:?}",
        stdout(&out)
    );
}

#[test]
fn help_names_the_flags_it_accepts() {
    let out = webpify(&["--help"]);
    assert!(out.status.success(), "exit {:?}", out.status);
    let text = stdout(&out) + &stderr(&out);
    for flag in ["--quality", "--min-size", "--dry-run", "--threads"] {
        assert!(text.contains(flag), "--help does not mention {flag}");
    }
}

#[test]
fn a_missing_input_directory_fails_and_names_it() {
    let out = webpify(&[
        "-i",
        "/nonexistent/webpify-test",
        "-o",
        "/tmp/webpify-unused",
    ]);
    assert!(!out.status.success(), "a missing directory must not exit 0");
    assert!(
        stderr(&out).contains("/nonexistent/webpify-test"),
        "the error should name the directory, got {:?}",
        stderr(&out)
    );
}

#[test]
fn converts_a_jpeg_and_keeps_the_saving() {
    let work = tempfile::tempdir().expect("temp dir");
    let input = work.path().join("in");
    let output = work.path().join("out");
    std::fs::create_dir_all(&input).expect("input dir");
    let source = jpeg_in(&input, "photo.jpg");
    let before = std::fs::metadata(&source).expect("source size").len();

    let out = webpify(&[
        "-i",
        input.to_str().expect("utf8"),
        "-o",
        output.to_str().expect("utf8"),
        "-q",
        "80",
    ]);
    assert!(
        out.status.success(),
        "exit {:?}: {}",
        out.status,
        stderr(&out)
    );

    let written = output.join("photo.webp");
    let after = std::fs::metadata(&written)
        .unwrap_or_else(|_| panic!("no output at {}", written.display()))
        .len();
    assert!(
        after < before,
        "output {after} is not smaller than {before}"
    );
}

#[test]
fn dry_run_reports_the_work_but_writes_nothing() {
    let work = tempfile::tempdir().expect("temp dir");
    let input = work.path().join("in");
    let output = work.path().join("out");
    std::fs::create_dir_all(&input).expect("input dir");
    jpeg_in(&input, "photo.jpg");

    let out = webpify(&[
        "-i",
        input.to_str().expect("utf8"),
        "-o",
        output.to_str().expect("utf8"),
        "--dry-run",
    ]);
    assert!(out.status.success(), "exit {:?}", out.status);
    let written: Vec<_> = std::fs::read_dir(&output)
        .map(|dir| dir.filter_map(Result::ok).collect())
        .unwrap_or_default();
    assert!(written.is_empty(), "dry run wrote {} files", written.len());
}

#[test]
fn an_encode_that_would_grow_the_file_is_not_kept() {
    let work = tempfile::tempdir().expect("temp dir");
    let input = work.path().join("in");
    let output = work.path().join("out");
    std::fs::create_dir_all(&input).expect("input dir");
    let source = jpeg_in(&input, "photo.jpg");
    let before = std::fs::metadata(&source).expect("source size").len();

    // Lossless on a JPEG always grows; ADR-0004 keeps no output that is bigger.
    let out = webpify(&[
        "-i",
        input.to_str().expect("utf8"),
        "-o",
        output.to_str().expect("utf8"),
        "-m",
        "lossless",
    ]);
    assert!(out.status.success(), "exit {:?}", out.status);

    let written = output.join("photo.webp");
    if let Ok(meta) = std::fs::metadata(&written) {
        assert!(
            meta.len() < before,
            "kept a file that grew from {before} to {}",
            meta.len()
        );
    }
}

#[test]
fn a_quality_above_the_range_is_refused_not_clamped() {
    let work = tempfile::tempdir().expect("temp dir");
    let input = work.path().join("in");
    std::fs::create_dir_all(&input).expect("input dir");
    jpeg_in(&input, "photo.jpg");

    let out = webpify(&[
        "-i",
        input.to_str().expect("utf8"),
        "-o",
        work.path().join("out").to_str().expect("utf8"),
        "-q",
        "150",
    ]);
    assert!(
        !out.status.success(),
        "-q 150 was accepted; it should be refused rather than clamped, stdout {:?}",
        stdout(&out)
    );
}
