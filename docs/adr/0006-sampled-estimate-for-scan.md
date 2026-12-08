# ADR-0006: A sampled estimate, not a guessed factor

- Status: accepted
- Date: 2026-12-08
- Related: `gui-nsh/ext/webpify-native/src/lib.rs` (`estimate_saving`), `CONTEXT.md` (FileDiscovery), ADR-0004

## Context

ADR-0004 deleted `estimate_output_size`, which multiplied each file's size by a
hardcoded factor (0.7 lossless, 0.6-0.2 by quality, x0.6 for AVIF). Measured
against real batches it claimed 30% saved where the run saved 69%, and 30% where
lossless grew the batch by 113%. The number was invented, so it could point the
wrong way with no relationship to what the encoder would do. `CONTEXT.md` has
carried the rule ever since: report what goes *in*, never a predicted size out.

The GUI then gained "Count files", which answers how many files a run would
take, and that turned out not to answer the question people actually have
before pressing Convert: will this be worth doing at all?

## Decision

Report an estimate, but only one measured from the encoder, and only when it is
actually measured:

- Sample up to three files spread across the batch, encode each for real with
  the current settings, and scale their ratio up to the batch total.
- Mark it as an estimate in the UI (`≈ save 52 kB`).
- Return nothing when the sample does not produce a smaller file, or when no
  sample encodes. No fallback factor, no default percentage.

The distinction this ADR turns on is not "estimate versus fact". It is
**measured versus invented**. A sampled encode can still be wrong about a mixed
batch, but it is wrong in the direction the encoder itself points, and it is
wrong by a margin the sample explains. A hardcoded 0.7 was wrong independently
of the data.

## Consequences

- `CONTEXT.md`'s rule narrows from "never a predicted size out" to "never an
  invented size out". The estimated figure belongs to the GUI's scan, not to the
  CLI's dry run, which still reports only what goes in.
- A scan now encodes files, so it writes to a temp directory and is slower than
  a pure walk. It stays fast because the sample is capped at three files.
- The estimate is worst on a heterogeneous batch, where three files do not
  represent the rest. The `≈` is the only warning the UI gives; a per-format
  sample would be the next step if it proves misleading in practice.
- If the estimate is removed later, it goes with its `estimated_saved` field
  rather than being replaced by a cheaper approximation.
