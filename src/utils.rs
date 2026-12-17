use std::fmt;
impl fmt::Display for ImageValidationError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ImageValidationError::InvalidExtension => write!(f, "Invalid file extension"),
            ImageValidationError::FileNotFound => write!(f, "File not found"),
            ImageValidationError::IoError(e) => write!(f, "IO error: {e}"),
            ImageValidationError::InvalidHeader => write!(f, "Invalid image header"),
            ImageValidationError::FileTooSmall => write!(f, "File too small to be a valid image"),
        }
    }
}
use image::ImageFormat;
use std::fs::File;
use std::io::{self, Read};
use std::path::Path;
use std::time::Duration;

/// Format duration in human-readable format
pub fn format_duration(duration: Duration) -> String {
    let total_seconds = duration.as_secs();
    let hours = total_seconds / 3600;
    let minutes = (total_seconds % 3600) / 60;
    let seconds = total_seconds % 60;

    if hours > 0 {
        format!("{hours}h {minutes}m {seconds}s")
    } else if minutes > 0 {
        format!("{minutes}m {seconds}s")
    } else {
        format!("{seconds}s")
    }
}

/// Get file extension (lowercase)
fn get_file_extension(path: &Path) -> Option<String> {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_lowercase())
}

/// Image formats this tool accepts as input. The `image` features in
/// Cargo.toml and this list are the two places a format is switched on or off.
const INPUT_FORMATS: &[ImageFormat] = &[
    ImageFormat::Bmp,
    ImageFormat::Dds,
    ImageFormat::OpenExr,
    ImageFormat::Farbfeld,
    ImageFormat::Gif,
    ImageFormat::Hdr,
    ImageFormat::Ico,
    ImageFormat::Jpeg,
    ImageFormat::Png,
    ImageFormat::Pnm,
    ImageFormat::Qoi,
    ImageFormat::Tga,
    ImageFormat::Tiff,
    ImageFormat::WebP,
];

/// The default extension allowlist, derived from `image`'s own mapping so a
/// second hand-written vocabulary cannot drift away from it.
pub(crate) fn default_formats() -> Vec<String> {
    INPUT_FORMATS
        .iter()
        .flat_map(|format| format.extensions_str().iter().copied())
        .map(str::to_owned)
        .collect()
}

/// Error types for image validation
#[derive(Debug)]
pub enum ImageValidationError {
    InvalidExtension,
    FileNotFound,
    IoError(io::Error),
    InvalidHeader,
    FileTooSmall,
}

impl From<io::Error> for ImageValidationError {
    fn from(error: io::Error) -> Self {
        Self::IoError(error)
    }
}

impl std::error::Error for ImageValidationError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::IoError(error) => Some(error),
            _ => None,
        }
    }
}

/// Validate if file is a valid image format with deep header checking
pub fn is_valid_image_file(path: &Path) -> bool {
    validate_image_file(path).is_ok()
}

/// Validate image file with detailed error information
pub fn validate_image_file(path: &Path) -> Result<(), ImageValidationError> {
    // Check if file exists
    if !path.exists() {
        return Err(ImageValidationError::FileNotFound);
    }

    // Check extension
    let extension = get_file_extension(path).ok_or(ImageValidationError::InvalidExtension)?;

    if !is_supported_extension(&extension) {
        return Err(ImageValidationError::InvalidExtension);
    }

    // Validate file header
    validate_image_header(path, &extension)
}

/// Check if extension is supported
fn is_supported_extension(extension: &str) -> bool {
    ImageFormat::from_extension(extension).is_some_and(|format| INPUT_FORMATS.contains(&format))
}

/// Validate image file headers to prevent processing of corrupted or fake files
fn validate_image_header(path: &Path, extension: &str) -> Result<(), ImageValidationError> {
    let mut file = File::open(path)?;

    let mut header = [0u8; 16];
    let bytes_read = file.read(&mut header)?;
    if bytes_read == 0 {
        return Err(ImageValidationError::FileTooSmall);
    }
    let header = &header[..bytes_read];

    // The bytes decide the format, not the suffix. `image::guess_format` is
    // the same table its decoder dispatches on, so a JPEG named `.png` opens
    // as JPEG instead of failing inside the PNG decoder.
    if let Ok(format) = image::guess_format(header) {
        if INPUT_FORMATS.contains(&format) {
            Ok(())
        } else {
            Err(ImageValidationError::InvalidHeader)
        }
    } else if extension == "tga" {
        // TGA has no magic number; the extension is the only hint there is.
        Ok(())
    } else {
        Err(ImageValidationError::InvalidHeader)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write_file(dir: &std::path::Path, name: &str, bytes: &[u8]) -> std::path::PathBuf {
        let path = dir.join(name);
        std::fs::write(&path, bytes).unwrap();
        path
    }

    #[test]
    fn validates_all_supported_formats() {
        let dir = tempfile::tempdir().unwrap();
        let pnm = &b"P6\n1 1\n255\n"[..];
        let cases = [
            ("a.jpg", &[0xFF, 0xD8, 0xFF, 0xE0][..]),
            ("a2.jpeg", &[0xFF, 0xD8, 0xFF, 0xE0][..]),
            (
                "b.png",
                &[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A][..],
            ),
            ("c.gif", &b"GIF89a"[..]),
            ("d.bmp", &b"BM"[..]),
            ("e.tiff", &[0x49, 0x49, 0x2A, 0x00][..]),
            ("e2.tif", &[0x49, 0x49, 0x2A, 0x00][..]),
            ("f.ico", &[0x00, 0x00, 0x01, 0x00][..]),
            ("g.pbm", pnm),
            ("g2.pgm", pnm),
            ("g3.ppm", pnm),
            ("g4.pam", pnm),
            ("h.qoi", &b"qoif"[..]),
            ("i.hdr", &b"#?RADIANCE\n"[..]),
            ("j.exr", &[0x76, 0x2F, 0x31, 0x01][..]),
            ("k.dds", &b"DDS "[..]),
            ("l.ff", &b"farbfeld"[..]),
            ("m.tga", &b"no magic here but valid enough"[..]),
            ("n.webp", &b"RIFF\x00\x00\x00\x00WEBP"[..]),
        ];
        for (name, bytes) in cases {
            let path = write_file(dir.path(), name, bytes);
            assert!(is_valid_image_file(&path), "{name} should validate");
        }
    }

    #[test]
    fn default_formats_follow_the_image_crate() {
        let formats = default_formats();
        for expected in [
            "jpg", "jpeg", "png", "gif", "bmp", "tiff", "tif", "webp", "ico", "pbm", "pgm", "ppm",
            "pam", "qoi", "hdr", "dds", "exr", "ff", "tga",
        ] {
            assert!(
                formats.iter().any(|f| f == expected),
                "missing {expected}: {formats:?}"
            );
        }
        for retired in ["pnm", "farbfeld"] {
            assert!(
                !formats.iter().any(|f| f == retired),
                "kept nonstandard {retired}: {formats:?}"
            );
        }
    }

    #[test]
    fn trusts_the_bytes_when_the_extension_lies() {
        let dir = tempfile::tempdir().unwrap();
        let jpeg_named_png = write_file(dir.path(), "actually-jpeg.png", &[0xFF, 0xD8, 0xFF, 0xE0]);
        assert!(is_valid_image_file(&jpeg_named_png));

        let png_named_jpg = write_file(
            dir.path(),
            "actually-png.jpg",
            &[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A],
        );
        assert!(is_valid_image_file(&png_named_jpg));
    }

    #[test]
    fn rejects_fakes_and_unknowns() {
        let dir = tempfile::tempdir().unwrap();
        let path = write_file(dir.path(), "fake.jpg", &[0x00, 0x11, 0x22, 0x33]);
        assert!(!is_valid_image_file(&path));
        let path = write_file(dir.path(), "fake.ico", &[0x01, 0x00, 0x01, 0x00]);
        assert!(!is_valid_image_file(&path));
        let path = write_file(dir.path(), "note.txt", b"P6\n");
        assert!(!is_valid_image_file(&path));
        let path = write_file(dir.path(), "empty.tga", b"");
        assert!(!is_valid_image_file(&path));
        let path = write_file(dir.path(), "tiny.png", &[0x89, 0x50]);
        assert!(!is_valid_image_file(&path));
        let path = write_file(dir.path(), "old.pnm", b"P6\n");
        assert!(!is_valid_image_file(&path));
        let path = write_file(dir.path(), "old.farbfeld", b"farbfeld");
        assert!(!is_valid_image_file(&path));
        let path = write_file(
            dir.path(),
            "not-decoded.png",
            &[0, 0, 0, 0, b'f', b't', b'y', b'p', b'a', b'v', b'i', b'f'],
        );
        assert!(
            !is_valid_image_file(&path),
            "AVIF input has no decoder enabled"
        );
    }
}
