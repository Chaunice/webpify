use anyhow::{Context, Result};
use image::{DynamicImage, GenericImageView, ImageFormat};
use std::path::Path;
use webp::{Encoder, WebPConfig};

use crate::{CompressionMode, OutputFormat, timings};

/// What one file's conversion produced.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConvertedSizes {
    /// Nothing was written (a dry run only inspects).
    DryRun,
    /// Written, and smaller than its input.
    Written {
        original_size: u64,
        compressed_size: u64,
    },
    /// The encode grew the file, so it was removed. `would_be` is what it
    /// measured before deletion, for the report.
    Skipped { original_size: u64, would_be: u64 },
}

/// Opens an image by its bytes, not by its suffix, so a mislabeled JPEG still
/// decodes. TGA has no magic number; `with_guessed_format` keeps the extension
/// hint when the bytes are inconclusive.
fn decode_image(input_path: &Path) -> Result<(DynamicImage, Option<ImageFormat>)> {
    let reader = image::ImageReader::open(input_path)
        .with_context(|| format!("Failed to read image: {}", input_path.display()))?
        .with_guessed_format()
        .with_context(|| format!("Failed to read image: {}", input_path.display()))?;
    let format = reader.format();
    let image = reader
        .decode()
        .with_context(|| format!("Failed to decode image: {}", input_path.display()))?;
    Ok((image, format))
}

fn is_lossy_source(format: Option<ImageFormat>) -> bool {
    matches!(
        format,
        Some(ImageFormat::Jpeg | ImageFormat::WebP | ImageFormat::Avif)
    )
}

pub struct ImageConverter {
    quality: f32,
    mode: CompressionMode,
    output_format: OutputFormat,
    // Dry run mode - preview without actual conversion
    dry_run: bool,
}

impl ImageConverter {
    pub fn new_with_dry_run(
        quality: u8,
        mode: &CompressionMode,
        output_format: &OutputFormat,
        dry_run: bool,
    ) -> Self {
        Self {
            quality: quality as f32,
            mode: mode.clone(),
            output_format: output_format.clone(),
            dry_run,
        }
    }

    /// Encodes one image. `Skipped` means the result would not have been
    /// smaller than the input: batch conversion exists to save space, so a
    /// larger file is written, measured and thrown away rather than kept.
    pub fn convert_to_webp(&self, input_path: &Path, output_path: &Path) -> Result<ConvertedSizes> {
        let original_size = std::fs::metadata(input_path)?.len();

        if self.dry_run {
            self.analyze_conversion(input_path, output_path)?;
            return Ok(ConvertedSizes::DryRun);
        }

        let decode_started = timings::start();
        let (img, format) = decode_image(input_path)?;
        let img = match self.validate_and_resize_image(&img)? {
            Some(resized) => resized,
            None => img,
        };
        timings::record(timings::Phase::Decode, decode_started.elapsed());

        let encode_started = timings::start();
        match self.mode {
            CompressionMode::Lossless => self.encode_output(&img, output_path, true)?,
            CompressionMode::Lossy => self.encode_output(&img, output_path, false)?,
            CompressionMode::Auto => self.encode_auto(&img, output_path, format, original_size)?,
        }
        timings::record(timings::Phase::Encode, encode_started.elapsed());

        let compressed_size = std::fs::metadata(output_path)?.len();

        // A source that is already compressed (WebP to AVIF, say) can grow.
        // Keeping that file would cost the space this tool exists to save, so
        // it is removed and reported as skipped instead.
        if compressed_size >= original_size {
            let _ = std::fs::remove_file(output_path);
            return Ok(ConvertedSizes::Skipped {
                original_size,
                would_be: compressed_size,
            });
        }

        Ok(ConvertedSizes::Written {
            original_size,
            compressed_size,
        })
    }

    fn analyze_conversion(&self, input_path: &Path, output_path: &Path) -> Result<()> {
        let (img, _) = decode_image(input_path)?;

        let (width, height) = img.dimensions();
        log::info!(
            "[DRY RUN] {} -> {} ({}x{}, mode: {:?}, quality: {})",
            input_path.display(),
            output_path.display(),
            width,
            height,
            self.mode,
            self.quality
        );

        Ok(())
    }

    fn encode_auto(
        &self,
        img: &DynamicImage,
        output_path: &Path,
        source_format: Option<ImageFormat>,
        original_size: u64,
    ) -> Result<()> {
        if is_lossy_source(source_format) || matches!(self.output_format, OutputFormat::Avif) {
            return self.encode_output(img, output_path, false);
        }

        self.encode_output(img, output_path, true)?;
        if std::fs::metadata(output_path)?.len() >= original_size {
            self.encode_output(img, output_path, false)?;
        }
        Ok(())
    }

    fn encode_output(&self, img: &DynamicImage, output_path: &Path, lossless: bool) -> Result<()> {
        match self.output_format {
            OutputFormat::Webp => self.encode_webp(img, output_path, lossless),
            OutputFormat::Avif => {
                const AVIF_ENCODE_SPEED: u8 = 8;
                let file = std::fs::File::create(output_path)
                    .with_context(|| format!("Failed to create file: {}", output_path.display()))?;
                let encoder = image::codecs::avif::AvifEncoder::new_with_speed_quality(
                    file,
                    AVIF_ENCODE_SPEED,
                    self.quality as u8,
                );
                img.write_with_encoder(encoder)
                    .with_context(|| format!("Failed to encode AVIF: {}", output_path.display()))
            }
        }
    }

    fn encode_webp(&self, img: &DynamicImage, output_path: &Path, lossless: bool) -> Result<()> {
        let converted;
        let img = match img {
            DynamicImage::ImageRgb8(_) | DynamicImage::ImageRgba8(_) => img,
            other => {
                if matches!(
                    other,
                    DynamicImage::ImageRgb32F(_) | DynamicImage::ImageRgba32F(_)
                ) {
                    log::warn!(
                        "{}: high-dynamic-range input is reduced to 8 bits; WebP has no HDR encoding",
                        output_path.display()
                    );
                }
                converted = if other.color().has_alpha() {
                    DynamicImage::ImageRgba8(other.to_rgba8())
                } else {
                    DynamicImage::ImageRgb8(other.to_rgb8())
                };
                &converted
            }
        };

        let encoder = Encoder::from_image(img)
            .map_err(|e| anyhow::anyhow!("Failed to create encoder: {}", e))?;

        let mut config = WebPConfig::new()
            .map_err(|_| anyhow::anyhow!("Failed to initialise the WebP config"))?;
        config.lossless = if lossless { 1 } else { 0 };
        config.alpha_compression = if lossless { 0 } else { 1 };
        config.quality = self.quality;

        let webp_data = encoder
            .encode_advanced(&config)
            .map_err(|e| anyhow::anyhow!("Failed to encode WebP: {:?}", e))?;
        let write_started = timings::start();
        std::fs::write(output_path, &*webp_data)
            .with_context(|| format!("Failed to save file: {}", output_path.display()))?;
        timings::record(timings::Phase::Write, write_started.elapsed());
        Ok(())
    }

    fn validate_and_resize_image(&self, img: &DynamicImage) -> Result<Option<DynamicImage>> {
        let (width, height) = img.dimensions();

        const MAX_WEBP_DIMENSION: u32 = 16383;

        if width == 0 || height == 0 {
            return Err(anyhow::anyhow!(
                "Invalid image dimensions: {}x{} (zero dimensions)",
                width,
                height
            ));
        }

        if width <= MAX_WEBP_DIMENSION && height <= MAX_WEBP_DIMENSION {
            return Ok(None);
        }

        let scale_factor = (MAX_WEBP_DIMENSION as f64 / width.max(height) as f64).min(1.0);
        let new_width = (width as f64 * scale_factor) as u32;
        let new_height = (height as f64 * scale_factor) as u32;

        log::warn!(
            "Resizing image from {width}x{height} to {new_width}x{new_height} to fit WebP limits"
        );

        Ok(Some(img.resize(
            new_width,
            new_height,
            image::imageops::FilterType::Lanczos3,
        )))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{RgbImage, RgbaImage};

    fn converter(mode: CompressionMode, dry_run: bool) -> ImageConverter {
        ImageConverter::new_with_dry_run(80, &mode, &OutputFormat::Webp, dry_run)
    }

    fn write_test_image(dir: &Path, name: &str) -> (std::path::PathBuf, u64) {
        let path = dir.join(name);
        RgbImage::from_pixel(64, 64, image::Rgb([200, 100, 50]))
            .save(&path)
            .unwrap();
        (path.clone(), std::fs::metadata(&path).unwrap().len())
    }

    #[test]
    fn encodes_real_avif_file() {
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("in.png");
        let output = dir.path().join("out.avif");
        // Large enough and varied enough that AVIF beats the PNG source: a
        // tiny flat image grows under AVIF and is now skipped by design.
        let mut img = RgbImage::new(256, 256);
        for (x, y, px) in img.enumerate_pixels_mut() {
            let n = ((x / 8 + y / 8) % 2) as u8;
            *px = image::Rgb([n * 180 + 40, 120 + n * 60, 200 - n * 120]);
        }
        img.save(&input).unwrap();

        let converter = ImageConverter::new_with_dry_run(
            80,
            &CompressionMode::Lossy,
            &OutputFormat::Avif,
            false,
        );
        let result = converter.convert_to_webp(&input, &output).unwrap();
        assert!(
            matches!(result, ConvertedSizes::Written { .. }),
            "expected a smaller avif, got {result:?}"
        );

        let bytes = std::fs::read(&output).unwrap();
        assert!(bytes.len() > 12, "avif output too small");
        assert_eq!(&bytes[4..8], b"ftyp", "avif must start with an ftyp box");
        assert!(
            &bytes[8..12] == b"avif" || &bytes[8..12] == b"avis",
            "avif brand missing"
        );
    }

    #[test]
    fn decodes_a_jpeg_named_png_by_its_bytes() {
        let dir = tempfile::tempdir().unwrap();
        let jpg = dir.path().join("photo.jpg");
        RgbImage::from_fn(160, 160, |x, y| {
            image::Rgb([(x % 256) as u8, (y % 256) as u8, ((x + y) % 256) as u8])
        })
        .save(&jpg)
        .unwrap();
        let input = dir.path().join("photo.png");
        std::fs::rename(&jpg, &input).unwrap();
        let output = dir.path().join("photo.webp");

        let (_, detected) = decode_image(&input).unwrap();
        assert_eq!(detected, Some(ImageFormat::Jpeg));

        let result = converter(CompressionMode::Lossy, false)
            .convert_to_webp(&input, &output)
            .expect("JPEG bytes named .png must decode");
        assert!(
            matches!(result, ConvertedSizes::Written { .. }),
            "expected a smaller WebP, got {result:?}"
        );
    }

    #[test]
    fn auto_treats_jpeg_webp_and_avif_sources_as_lossy() {
        assert!(is_lossy_source(Some(ImageFormat::Jpeg)));
        assert!(is_lossy_source(Some(ImageFormat::WebP)));
        assert!(is_lossy_source(Some(ImageFormat::Avif)));
        assert!(!is_lossy_source(Some(ImageFormat::Png)));
        assert!(!is_lossy_source(Some(ImageFormat::Pnm)));
        assert!(!is_lossy_source(None));
    }

    #[test]
    fn quality_above_eighty_five_is_not_clamped() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("detail.png");
        RgbImage::from_fn(128, 128, |x, y| {
            let n = (x * 31 + y * 17) % 97;
            image::Rgb([(n * 2) as u8, (n * 3 % 256) as u8, (n * 5 % 256) as u8])
        })
        .save(&path)
        .unwrap();

        let sizes: Vec<u64> = [85u8, 90, 100]
            .into_iter()
            .map(|quality| {
                let out = dir.path().join(format!("q{quality}.webp"));
                ImageConverter::new_with_dry_run(
                    quality,
                    &CompressionMode::Lossy,
                    &OutputFormat::Webp,
                    false,
                )
                .convert_to_webp(&path, &out)
                .unwrap();
                std::fs::metadata(&out).unwrap().len()
            })
            .collect();

        assert!(
            sizes[0] < sizes[2],
            "q100 must encode differently from q85, got sizes {sizes:?}"
        );
    }

    #[test]
    fn lossless_quality_controls_effort() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("noise.png");
        let mut noise = RgbImage::new(96, 96);
        for (x, y, px) in noise.enumerate_pixels_mut() {
            *px = image::Rgb([(x * 7 % 251) as u8, (y * 13 % 241) as u8, 90]);
        }
        noise.save(&path).unwrap();

        let sizes: Vec<u64> = [0u8, 100]
            .into_iter()
            .map(|quality| {
                let out = dir.path().join(format!("l{quality}.webp"));
                ImageConverter::new_with_dry_run(
                    quality,
                    &CompressionMode::Lossless,
                    &OutputFormat::Webp,
                    false,
                )
                .convert_to_webp(&path, &out)
                .unwrap();
                std::fs::metadata(&out).unwrap().len()
            })
            .collect();

        assert!(
            sizes[1] < sizes[0],
            "higher lossless -q must mean more effort and smaller files, got {sizes:?}"
        );
    }

    #[test]
    fn auto_never_inflates_a_png() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("shot.png");
        RgbImage::from_pixel(200, 200, image::Rgb([12, 34, 56]))
            .save(&path)
            .unwrap();
        let input_size = std::fs::metadata(&path).unwrap().len();

        let out = dir.path().join("shot.webp");
        converter(CompressionMode::Auto, false)
            .convert_to_webp(&path, &out)
            .unwrap();

        let output_size = std::fs::metadata(&out).unwrap().len();
        assert!(
            output_size <= input_size,
            "auto output {output_size} must not exceed input {input_size}"
        );
    }

    #[test]
    fn auto_never_inflates_a_jpeg() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("photo.jpg");
        RgbImage::from_fn(160, 160, |x, y| {
            image::Rgb([(x % 256) as u8, (y % 256) as u8, ((x + y) % 256) as u8])
        })
        .save(&path)
        .unwrap();
        let input_size = std::fs::metadata(&path).unwrap().len();

        let out = dir.path().join("photo.webp");
        converter(CompressionMode::Auto, false)
            .convert_to_webp(&path, &out)
            .unwrap();

        let output_size = std::fs::metadata(&out).unwrap().len();
        assert!(
            output_size <= input_size,
            "auto output {output_size} must not exceed input {input_size}"
        );
    }

    #[test]
    fn converts_pixel_formats_the_webp_crate_rejects() {
        let dir = tempfile::tempdir().unwrap();

        let gray = dir.path().join("gray.png");
        image::GrayImage::from_pixel(32, 32, image::Luma([128]))
            .save(&gray)
            .unwrap();

        let alpha = dir.path().join("alpha.png");
        RgbaImage::from_pixel(32, 32, image::Rgba([10, 20, 30, 128]))
            .save(&alpha)
            .unwrap();

        let deep = dir.path().join("deep.png");
        image::ImageBuffer::<image::Rgb<u16>, Vec<u16>>::from_pixel(
            32,
            32,
            image::Rgb([1000, 2000, 3000]),
        )
        .save(&deep)
        .unwrap();

        for (path, name) in [(gray, "gray"), (alpha, "alpha"), (deep, "deep")] {
            let out = dir.path().join(format!("{name}.webp"));
            converter(CompressionMode::Lossy, false)
                .convert_to_webp(&path, &out)
                .unwrap_or_else(|e| panic!("{name} failed: {e:#}"));
            assert!(std::fs::metadata(&out).unwrap().len() > 0);
        }
    }

    #[test]
    fn dry_run_reports_no_sizes() {
        let dir = tempfile::tempdir().unwrap();
        let (input, original_size) = write_test_image(dir.path(), "in.png");
        assert!(original_size > 0);

        let out = dir.path().join("out.webp");
        let result = converter(CompressionMode::Lossy, true)
            .convert_to_webp(&input, &out)
            .unwrap();

        assert_eq!(result, ConvertedSizes::DryRun);
        assert!(!out.exists(), "dry run must not write output");
    }

    #[test]
    fn a_grown_output_is_removed_and_reported() {
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("in.png");
        let output = dir.path().join("out.avif");
        // A flat 8x8 PNG is smaller than any AVIF of it.
        RgbImage::from_pixel(8, 8, image::Rgb([9, 9, 9]))
            .save(&input)
            .unwrap();

        let converter = ImageConverter::new_with_dry_run(
            80,
            &CompressionMode::Lossy,
            &OutputFormat::Avif,
            false,
        );
        let result = converter.convert_to_webp(&input, &output).unwrap();

        assert!(
            matches!(result, ConvertedSizes::Skipped { .. }),
            "expected the grown file to be skipped, got {result:?}"
        );
        assert!(!output.exists(), "a grown output must not be left behind");
    }

    #[test]
    fn convert_to_webp_returns_both_sizes() {
        let dir = tempfile::tempdir().unwrap();
        let (input, original_size) = write_test_image(dir.path(), "in.png");

        let out = dir.path().join("out.webp");
        let result = converter(CompressionMode::Lossy, false)
            .convert_to_webp(&input, &out)
            .unwrap();

        let ConvertedSizes::Written {
            original_size: reported_original,
            compressed_size: reported_compressed,
        } = result
        else {
            panic!("expected a written file, got {result:?}");
        };
        assert_eq!(reported_original, original_size);
        assert_eq!(reported_compressed, std::fs::metadata(&out).unwrap().len());
    }
}
