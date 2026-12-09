# ADR-0007: Threads follow the cores; memory is documented, not bounded

- Status: accepted
- Date: 2026-12-09
- Related: `src/core.rs` (thread pool), `src/converter.rs` (encode), `README.md` (Memory and threads)

## Context

A review of the concurrency design, against research into libvips, oxipng,
imgproxy and image-rs, raised four ways the pipeline might be leaving
performance on the table, and one real risk. Each was measured on a 20-core
Linux machine with real photographs rather than taken from the literature,
because the literature disagreed with itself and with what this pipeline
actually does.

## Decision

Keep the current design: one file per rayon task, the thread count defaulting
to every core, `image` decoding each file whole. Record the measurements so
the next person does not redo them, and document the memory relationship
instead of policing it in code.

## The four changes we are not making

**`ravif::with_num_threads(Some(1))` per job.** Research warned that N
concurrent AVIF encodes each claiming the whole pool would oversubscribe N
times over. It does not: ravif's default takes the *same* rayon pool it is
already running on, so the two compose. Forcing one thread per encode made
eight PNGs to AVIF go from 5.5s to 17.7s at eight threads, and 9.1s to 19.9s
at four. rav1e parallelises within one image better than we parallelise across
images.

**A different allocator.** Cross-thread malloc contention is a documented
problem elsewhere; here mimalloc was 6.77s and 2605 MB against glibc's 6.56s
and 2052 MB at twenty threads. No gain, a dependency, and 25% more memory.

**Sorting the largest files first.** LPT scheduling predicts a shorter tail.
Measured with four 6000px images either first or last among forty small ones:
3.57s against 3.45s, which is noise. Rayon's work stealing already spreads
them.

**Narrowing `image`'s features.** The maintainers recommend it for libraries,
but this tool advertises bmp, tiff, hdr, exr, ico, pnm, dds, targa and
farbfeld, and each is a feature. Trimming would be a regression.

## The risk we are accepting

Peak memory is `threads x pixels x ~10 bytes`, measured at 415 MB, 824 MB and
2.1 GB for four, eight and twenty threads over a hundred 10-megapixel photos,
and 2 GB for four threads over four 24-megapixel ones. The default is every
core, so memory grows with the machine.

That is accepted because the batches this tool is used for are ordinary
photographs - one gigabyte at twenty threads - and the alternative costs
something real: capping the default at eight threads would be 1.6x slower on
every run to guard against a case that has not occurred. `-t` already exists
for the user who needs it, and the README now states the relationship.

Two things make this safe to leave alone. `image` refuses a decode past 512
MiB, so an enormous original fails as an ordinary conversion error and the
rest of the batch continues - verified on a 15000x14000 PNG. And the GUI has a
Threads field, so the setting is not CLI-only.

## Consequences

- Memory stays unbounded by policy. If a machine with little RAM meets a batch
  of very large originals, it will swap; the README says what to change.
- Thread-level parallelism is the wrong lever for AVIF specifically: it is
  already inside ravif. Anyone who wants faster AVIF has `speed`, not `-t`.
- `-t` above the core count gains nothing, because rayon sizes its pool and
  ravif shares it.
- Revisit if a batch of very large originals is ever the common case; the
  cheapest fix then is a default derived from available memory, not a fixed
  cap.
