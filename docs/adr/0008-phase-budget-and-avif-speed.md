# ADR-0008: Measure the phase budget, and encode AVIF at speed 8

- Status: accepted
- Date: 2026-12-13
- Related: `src/timings.rs`, `src/converter.rs` (`AVIF_ENCODE_SPEED`),
  [quality.md](../quality.md), [0007-threads-and-memory.md](0007-threads-and-memory.md)

## Context

ADR-0007 answered "which of these four changes is faster" with wall-clock A/B
tests, and all four lost. It left the prior question open: where do the
milliseconds actually go? Nothing in the codebase said whether a run spends its
time decoding, encoding or writing.

A sampling profiler is the usual answer and the wrong one here. Every hot path in
this program is inside libwebp's or rav1e's C code, so a call graph would confirm
that the time is in the encoder, which is already known, and cannot be acted on
from Rust. The missing piece was the **stage** budget, which decides whether a
profiler is worth running at all.

Two things also blocked anyone who tried: `perf` has no matching userspace tools
on a WSL2 kernel, and the release profile sets `strip = true`, so a flame graph
would have been nameless anyway.

So `src/timings.rs` adds three counters - decode, encode, write - accumulated per
file and printed at the end of a run when `WEBPIFY_TIMINGS=1` is set.
`[profile.profiling]` now produces a symbol-bearing build for the day a real
profiler is worth it.

The switch is an environment variable, not a flag, because it is a development
instrument and because the GUI must not grow options it cannot use (ADR-0001).
The counters sit behind a cached `bool`, so an ordinary run pays one predictable
branch rather than a contended cache line.

## The phase budget

Twenty-core Linux (WSL2), twelve public photographs at 3840x2400, `-q 80`, one
thread so each phase is attributable:

| mode | wall | decode | encode | write |
| --- | ---: | ---: | ---: | ---: |
| lossy WebP | 8.70s | 11.6% (84ms) | 88.3% (638ms) | 0.0% |
| auto, JPEG input | 8.53s | 11.8% | 88.2% | 0.0% |
| lossless WebP | 47.6s | 1.7% (67ms) | 98.3% (3.90s) | 0.0% |
| lossy AVIF | 184.3s | 0.4% (65ms) | 99.6% (15.29s) | 0.0% |

Encoding owns 88% to 99.6% of the budget everywhere. Writing is 4ms for the whole
batch (measured on tmpfs, so the real-disk number is unmeasured and bounded by a
few megabytes of output).

Repeat runs of the same configuration on this machine: 8.15s, 8.81s, 8.80s,
8.94s. The floor is about 5%, and long runs drift further - one six-file lossless
job produced 23.0s to 29.2s. ADR-0007's 3.45s against 3.57s verdicts sat below
that floor, which is consistent with the way it labelled them.

## What the budget rules out

**No decoder swap.** This was the strongest candidate for a native optimisation.
`image` decodes JPEG in pure Rust, and libjpeg-turbo or `zune-jpeg` is 2-3x
faster, which looked like a change worth a dependency. Decode is 11.6% of a lossy
WebP run and under 2% of a lossless or AVIF one, so the ceiling is about 8% of
total, and close to nothing on the slow paths. Recorded here so nobody re-reads
the same blog posts and reopens it.

**Nothing to fix about thread scaling.** Forty-eight tasks over the same
photographs, 4 threads 9.06s, 8 threads 5.11s, 12 threads 4.36s, 20 threads
3.31s, while per-file encode cost rose from 655ms to 1.03s as concurrency grew.
That is 2.74x for 5x the threads, and it agrees with the README's 2.79x over the
same range on a different batch. This is memory bandwidth and clocks, not a lock
or a scheduling mistake, and no Rust change moves it.

## The AVIF speed setting

`AVIF_ENCODE_SPEED` was 6 with nothing recording why. rav1e's speed is a
time-for-size dial, so the position matters. Same twelve 3840x2400 photographs,
`-q 80`, one thread:

| speed | wall | per file | bytes | size against speed 6 |
| ---: | ---: | ---: | ---: | ---: |
| 6 | 193.5s | 16.05s | 8,615,101 | - |
| 8 | 172.3s | 14.29s | 8,608,532 | -0.08% |
| 9 | 78.6s | 6.48s | 8,723,218 | +1.25% |
| 10 | 53.5s | 4.39s | 8,990,274 | +4.35% |

On that batch speed 9 looks like the obvious knee: 2.46x for 1.25% more output.
It is not, and the same twelve images resized to 1920x1080 show why. Downscaled
and re-encoded, these files are *marginal* - the AVIF barely beats its JPEG
source - so a small size penalty decides whether a file is written at all:

| speed | files written | total bytes |
| ---: | ---: | ---: |
| 6 | 10 of 12 | 1,234,875 |
| 8 | 11 of 12 | 1,506,455 |
| 9 | 7 of 12 | 745,683 |

Speed 9 lost three more files to the never-inflate rule than speed 6 did. Their
per-file penalty against speed 6 ran +12.6%, +10.1%, +2.4%, +1.7%, +1.7%, and
-4.8% - an order of magnitude worse than the 1.25% the aggregate at 9 megapixels
suggested. An aggregate hides this because AVIF wins comfortably on large
photographs, where a worse encode still beats the source.

The same signal reached the test suite: `encodes_real_avif_file` asserts that a
varied 256x256 PNG shrinks under AVIF. At speed 9 the 8,105-byte source encoded
to 10,227 bytes and was skipped; the test fails. At speeds 6 and 8 it passes. A
changed default that turns a conversion into no output at all is not a speed
improvement.

## Decision

Set `AVIF_ENCODE_SPEED` to 8.

Speed 8 is size-neutral, not merely cheap: -0.08% over twelve 9-megapixel
photographs and -0.2% to -0.7% per file at 1080p, while writing exactly the same
set of files as speed 6 there. For that it is 1.12x faster. A free win, so it goes
in; it is not a big one, and the ADR exists mostly to record the three positions
either side that were rejected.

Leave the setting hardcoded. It is a constant that should change with an ADR and
a table, not a flag that invites every user to re-derive the ladder from a sample
of two. If `--avif-speed` is ever wanted, this is the number it should default to.

## Consequences

- AVIF is about twenty times the WebP lossy encode at 9 megapixels. Speed 8 moves
  that from 24x to 21x; the format is still an order-of-magnitude slower, which is
  why WebP remains the default output format.
- **Speed 9 and 10 are available and not taken.** They buy 2.5x and 3.6x and cost
  up to 12% per file on small or marginal inputs, plus the files that stop being
  written at all. Anyone wanting that trade needs a new ADR, and has to accept
  changing the fixture in `converter.rs` that the current default satisfies.
- **Small batches are where a size penalty hurts.** A batch of already-compressed
  JPEGs is close to the never-inflate threshold by definition, so any encoder
  change shows up there first. Measure speed settings on the marginal batch, not
  on the flattering one.
- **`auto` on a PNG pays for a lossless encode and keeps it.** On the photographic
  batch lossless beat the PNG source every time, so `auto` and `lossless` produced
  byte-identical files and the lossy fallback never ran. The "+17% to +24% versus
  lossy-only" figure in [quality.md](../quality.md) does not apply when lossless
  wins outright - then `auto` costs the full lossless encode.
- The timing counters stay. They cost a branch, they answer the question that
  precedes any optimiser, and a second `WEBPIFY_TIMINGS` run is cheaper than
  reinstalling the reasoning above.
