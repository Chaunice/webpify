# webpify — Domain Context

Batch image → WebP converter. Rust library + two frontends: the CLI binary (`main.rs`) and the NSH GUI in `gui-nsh/` (TSX over a Rust nshm).

## Glossary

- **OptionsAssembly** — module (`src/options.rs`). The one place config file, profile, and frontend arguments merge into `ConversionOptions`. Precedence (low→high): built-in defaults → config file → profile → frontend args. `assemble(FrontendOptions) -> (ConversionOptions, CliSettings)`.
- **FileDiscovery** — module (`src/discovery.rs`). The one place that decides what counts as a convertable file: extension whitelist, header validation, min/max size, webp-skip rule. Both frontends share it, so a preview cannot advertise files the run would skip.
- **ProgressReporting** — seam (`src/progress.rs`), `ProgressReporter` trait. Core drives start/finish and per-file success/error events through it; three adapters: `ConsoleProgressReporter` (CLI) and `RunReporter` (the NSH GUI, which the UI polls). Summary counters still flow via `update_progress`. The seam is also how a run is abandoned: `should_stop` is asked before each file, so a reporter that wants to stop only has to start answering true, and cancellation is a property of the run rather than of whoever is watching it.
- **ImageConverter** — module (`src/converter.rs`). One encode per image; owns mode selection and pixel-format normalisation. `Auto` means best quality within budget: lossless, falling back to lossy when lossless would not shrink the file.
- **ConversionReport** — data struct (`src/lib.rs`). Built from one skeleton (`Default` + core's `base_report`); run outcomes fill counters. Empty runs return a clean report — callers surface the "no files found" message themselves.
- **ConversionStats** — module (`src/stats.rs`). Thread-safe counters aggregated during a run; feeds the report. No retry/ETA surface — retries were never implemented.
- **Outcome** — enum (`src/core.rs`). What happened to one file: `Skipped` or `Converted { original_size, compressed_size }`. A skip is not a conversion, so it never reaches the processed counter.

## Decisions

- Config files are a CLI workflow; the GUI exposes every option directly and has no config-file fields (ADR-0001). The GUI never had one — that is a decision, not a gap.
- `prescan` was a no-op option (streaming scan never existed) — removed entirely rather than kept as dead surface.
- `0` values in config files mean "unlimited" (`max_size`) or "all cores" (`threads`), per `example.config.toml`/`profiles.toml` convention.
- Peak memory is `threads x pixels`, about 100 MB per worker per 10 megapixels, and is deliberately not capped in code (ADR-0007). Thread count is the wrong lever for AVIF: ravif already parallelises inside one encode.
- Unknown profile names and invalid config values error loudly — never silently ignored.
- Lossy is the default mode (ADR-0004). A lossless default made every JPEG larger than its input, so lossless is now an explicit request.
- Nothing invents an encoded size. A dry run reports which files and what sizes go *in*, never a predicted size out, and the GUI's "Count files" may additionally show a saving measured by encoding a sample (ADR-0006). The line is measured versus invented: a hardcoded factor is banned, a sampled encode is allowed and marked `≈`.
- The GUI is written on Native Shell (ADR-0005). The egui one is deleted; its freeze (ADR-0003) is history.
