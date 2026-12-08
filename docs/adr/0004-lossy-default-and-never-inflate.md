# ADR-0004: Lossy is the default; auto means "best quality within budget"

- Status: accepted
- Date: 2026-12-07
- Related: `src/converter.rs`, `src/config.rs`, `docs/quality.md`

## Context

The default compression mode was `Lossless`, and `-q` defaulted to 80. The two
contradicted each other, and the lossless default cost real money on the tool's
main use case. Measured on 100 JPEGs at 1920×1080:

| Mode | Wall clock | Output |
| --- | --- | --- |
| Lossy q80 | 1.55 s | 4.9 MB |
| Lossless | 7.39 s | 29.5 MB |

The input was 11.7 MB, so the default configuration made every photo **2.5×
larger** while taking 4.8× as long, and the README promised "significant space
savings". JPEG is already lossy; re-encoding it losslessly cannot recover
detail, only inflate.

`Auto` mode existing to avoid this decision for the user, but its heuristic
sampled at most 100 pixels and called an image "graphical" if it found fewer
than 64 unique colours. On the same 100 JPEGs it chose lossless **100 times out
of 100**.

## Decision

1. The default compression mode is `Lossy`, matching `-q 80` and matching what
   other batch tools do (`cwebp` defaults to q75 lossy).
2. `Auto` means **best quality within budget**: encode lossless, and if that
   result is not smaller than the input, re-encode lossy. The output of `Auto`
   is never larger than its input.
3. As a free pre-check, `Auto` sends JPEG input straight to lossy — a JPEG can
   never benefit from a lossless re-encode, so the lossless pass would be
   guaranteed waste.
4. ~~Explicit modes do what they say.~~ **Amended:** no mode keeps an output
   larger than its input. The encoder still runs at the mode asked for; the
   result is measured, and if it is not smaller the file is removed and the run
   reports it as skipped. This covers the case the original rule missed: a
   source that is already compressed (WebP re-encoded to AVIF, for instance)
   grows under any setting, so "do what the user asked" produced a file that
   cost the space the tool exists to save. The cost is that a user who wants
   the AVIF for its compatibility, and not for its size, does not get it.

## Considered Options

- **Keep lossless default.** Honours "no quality loss ever", but makes the
  headline feature (space savings) false for the most common input.
- **Classify content into photo vs graphic profiles.** This is the real fix and
  the eventual goal, but it needs a calibrated sample corpus and a perceptual
  metric to tune against. Tracked as a separate goal, not part of this change.
- **Keep the pixel-sampling heuristic and add a size backstop.** Preserves dead
  code around a coin flip. Dropped.

## Consequences

- `Auto` now costs a lossless encode on most inputs. Measured worst case is
  +17% (single 1080p) to +24% (50 PNGs) versus lossy-only. JPEG input skips
  that cost entirely.
- The colour-complexity heuristic is deleted, and with it the possibility of
  "auto silently chose lossless" surprising anyone.
- `Auto` gains a property a test can assert: `output_size <= input_size`.
- Users relying on the old default get smaller, faster output. Anyone who
  genuinely needs pixel-perfect output must now say `--mode lossless`.
