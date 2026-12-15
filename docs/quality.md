# Quality and speed knobs

What each option actually does, and which numbers to pick. Everything here was
measured against libwebp through this tool, not copied from a blog post.

## The two knobs are not the same knob

`--quality` means **two different things** depending on the mode. This is
libwebp's semantics, not ours; other tools that wrap libwebp behave the same.

| Mode | What `--quality` controls | Range that matters |
| --- | --- | --- |
| `lossy` | Quantisation strength. Higher keeps more detail, bigger files | 0–100, linear |
| `lossless` | Compression **effort**. Higher searches harder for a smaller file. Output is pixel-identical at every value | 0–100, saturates fast |
| `auto` | Whatever the chosen path then uses | — |

In lossless mode the output is always pixel-perfect. `--quality` only trades
encode time for file size, and the trade is steep: on a 512×512 noisy image,
effort 0 took 25 ms and produced 786 KB, effort 100 took 585 ms and produced
the same 786 KB. On real screenshots the spread is about 5% in size
(33,596 bytes at effort 0 versus 31,942 at effort 100). Lossless defaults to the
effort you pass, so the usual recommendation is: leave it at 80 unless you are
chasing the last few percent.

## Choosing a lossy quality

These ranges held across the samples measured for this project:

| `-q` | Looks like | Typical use |
| --- | --- | --- |
| 50–60 | Visible softening in detailed areas | Thumbnails, backgrounds |
| 75–85 | Indistinguishable from source at normal viewing distance | **Default. Start here.** |
| 90–95 | Nearly transparent, noticeably larger files | Assets that get re-encoded again |
| 96–100 | Almost no visible change, large files | Archival of already-good sources |

`-q 80` is the default because it is the knee of the curve for photographic
content, and it matches what most other batch tools ship.

## Why "quality 80" is not a universal number

The number is a dial position, not a guarantee. libwebp's 80, libjpeg's 80 and
libaom's 80 are three unrelated scales, and even the same encoder drifts
between versions. Copying a number from one tool to another gives you either
bloated files or visible artefacts.

If you ever need this to be a real guarantee rather than a dial position, the
method is: take a few hundred of your own images, and for each one binary-search
the encoder's quality until a perceptual metric (SSIMULACRA 2, or butteraugli)
hits the score your reference JPEG gets. Take the **median** of those settings.
Record the sample size, library version and resulting number next to the code
that uses it.

That calibration is deliberately **not** part of this tool. It needs a
representative corpus of your images and a metric toolchain; guessing at it
would produce a number that looks authoritative and is not.

## Auto mode

`auto` means **best quality within budget**: it encodes lossless, and if the
result is not smaller than the input, it re-encodes lossy. The guarantee is
narrow and testable — **auto never produces a file larger than its input**.

Two shortcuts skip the lossless attempt because it cannot pay for itself:

- A JPEG is already lossy. Re-encoding it losslessly cannot recover detail, only
  inflate the file. Auto sends JPEG input straight to lossy.
- AVIF has no lossless path in this encoder, so auto is lossy for AVIF.

The cost: on non-JPEG input, auto pays for a lossless encode first. Measured at
+17% (single 1080p image) to +24% (50 PNGs) versus lossy-only. That is the price
of the guarantee.

Auto does **not** try to classify content as photo versus screenshot. That is
the eventual goal, and it needs the calibration described above to be worth
doing.

## Lossless is a request, not a default

`--mode lossless` produces lossless output even when that makes the file bigger,
because you asked for it. It frequently does make it bigger: a JPEG at
116,846 bytes became 294,896 bytes. Only ask for lossless when the source is
already lossless (PNG, GIF, BMP, TIFF) or when pixel identity genuinely matters.

## High dynamic range and deep colour

WebP has no HDR encoding. HDR and EXR inputs are decoded and reduced to 8 bits,
and the tool warns once per file when it does so. 16-bit PNG and 48-bit PNG are
handled the same way. If you need the dynamic range preserved, WebP is the wrong
output format.

## Speed

Encoding is parallel and scales with cores; on a 20-core machine, 100 JPEGs at
1920×1080 with `-q 80` converted in 1.55 s, which is on par with running
`ffmpeg` 20 ways in parallel.

Where the time goes:

- **AVIF costs about twenty times what WebP does** at 9 megapixels, and the
  encoder's speed setting is the lever that moves that number. Measured at
  3840×2400 on 12 public photographs: 14.3 s each as AVIF against 0.64 s each as
  WebP. This is why WebP is the default output format. The setting is fixed in
  `src/converter.rs` rather than exposed; why it sits where it does, and what
  the neighbouring positions cost, is in
  [adr/0008-phase-budget-and-avif-speed.md](adr/0008-phase-budget-and-avif-speed.md).
- **The encoder's speed setting is not free where you would expect it to be
  cheapest.** On already-compressed or small inputs an AVIF barely beats its
  source, so a few percent of extra output is enough to make the file grow and
  get skipped under the never-inflate rule. Tune that number against a marginal
  batch, not against large photographs.
- **Lossless costs about 5× more than lossy** on photographic input.
- **Decoding dominates small files.** For a directory of small images the
  per-file overhead is decode, not encode.
