# webpify — Domain Context

Batch image → WebP converter. Rust library + two frontends: CLI binary (`main.rs`) and GUI binary (`gui.rs`, egui).

## Glossary

- **OptionsAssembly** — module (`src/options.rs`). The one place config file, profile, and frontend arguments merge into `ConversionOptions`. Precedence (low→high): built-in defaults → config file → profile → frontend args. `assemble(FrontendOptions) -> (ConversionOptions, CliSettings)`.
- **FileDiscovery** — module (`src/discovery.rs`). The one place that decides what counts as a convertable file: extension whitelist, header validation, min/max size, webp-skip rule. Both frontends share it; GUI adds presentation caps (`max_files` 100, `max_depth` 5). Core and GUI preview therefore cannot disagree.
- **ProgressReporting** — seam (`src/progress.rs`), `ProgressReporter` trait. Core drives start/finish and per-file success/error events through it; two adapters: `ConsoleProgressReporter` (CLI) and `ThreadSafeGuiProgressReporter` (GUI, feeds the log panel). Summary counters still flow via `update_progress`.
- **ImageConverter** — module (`src/converter.rs`). One encode per image; owns mode selection and pixel-format normalisation. `Auto` means best quality within budget: lossless, falling back to lossy when lossless would not shrink the file.
- **ConversionReport** — data struct (`src/lib.rs`). Built from one skeleton (`Default` + core's `base_report`); run outcomes fill counters. Empty runs return a clean report — callers surface the "no files found" message themselves.
- **ConversionStats** — module (`src/stats.rs`). Thread-safe counters aggregated during a run; feeds the report. No retry/ETA surface — retries were never implemented.
- **Outcome** — enum (`src/core.rs`). What happened to one file: `Skipped` or `Converted { original_size, compressed_size }`. A skip is not a conversion, so it never reaches the processed counter.

## Decisions

- Config files are a CLI workflow; the GUI form exposes every option directly and has no config-file fields.
- `prescan` was a no-op option (streaming scan never existed) — removed entirely (flag, config key, GUI checkbox) rather than kept as dead surface.
- `0` values in config files mean "unlimited" (`max_size`) or "all cores" (`threads`), per `example.config.toml`/`profiles.toml` convention.
- Unknown profile names and invalid config values error loudly — never silently ignored.
- Lossy is the default mode (ADR-0004). A lossless default made every JPEG larger than its input, so lossless is now an explicit request.
- Nothing estimates an encoded size. Dry runs and the GUI preview report which files and what sizes go *in*, never a predicted size out — a predicted number that can point the wrong way is worse than none.
- The GUI is frozen: new capability lands in the library and CLI first (ADR-0003).
