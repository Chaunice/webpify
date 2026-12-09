# webpify

Batch image → WebP/AVIF. Rust library + CLI in `src/`, Native Shell GUI in `gui-nsh/`.

```
cargo test --all-features --workspace
cargo clippy --all-targets -- -D warnings && cargo fmt --check
cd gui-nsh && nsh test ./App.test.tsx   # needs nsh; cargo alone does not cover it
```

`tests/docs.rs` owns the docs-drift checks.

## Rules

- Config files and profiles are a CLI workflow. The GUI exposes every option
  directly and must never grow config-file fields — a decision, not a gap
  (ADR-0001).
- Never invent a size. A dry run reports what goes *in*; the GUI's scan may show
  a saving measured by encoding a sample, marked `≈`. A hardcoded factor is
  banned (ADR-0004, ADR-0006).
- Peak memory is `threads × pixels` and is deliberately not capped. `-t` is the
  lever; document the relationship instead of policing it (ADR-0007).
- New capability lands in the library, then the CLI. The GUI follows (ADR-0005).

## Where the reasoning lives

`docs/adr/` — one decision each, with the measurements behind it.
`docs/quality.md` — what `--quality` buys per mode, and why 80.
