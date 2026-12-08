# ADR-0003: Freeze the GUI; new features land in the library and CLI

- Status: accepted
- Date: 2026-12-07
- Related: `src/gui.rs`, `CONTEXT.md`

## Context

`gui.rs` is 2,122 lines — 46% of the repository — and carries zero tests.
egui draw code cannot be exercised headlessly in CI, so every change to it is
verified by compiling and looking. It is also the only part of the codebase
with platform-specific branches (the Windows system-font block), which is how
a `cargo clippy --fix` run on Linux silently removed a `mut` and broke the
Windows build.

The project's remaining commitment is a wrap-up, not a feature roadmap.

## Decision

The GUI is frozen. It receives no new features. When the library or CLI gains
a capability, the GUI catches up only to stay consistent with
`ConversionOptions` — it does not lead. Work that would require rethinking the
GUI's shape is out of scope unless this ADR is superseded.

## Consequences

- New capability goes into the library, then the CLI. The GUI follows or lags.
- The GUI's untested draw code is an accepted, named risk rather than an
  oversight. Its logic that *is* testable (form state, validation, job
  orchestration) can be extracted into the library later without touching
  what this ADR freezes.
- Windows stays a supported target, so the GUI must still compile and launch
  there; the freeze is about features, not about dropping the platform.

## Superseded in part

ADR-0005 replaces the freeze for a new frontend: the GUI is being rewritten on
Native Shell in `gui-nsh/`, and new GUI capability lands there. This ADR's
reasoning still governs `src/gui.rs`, which stays frozen and untested until the
NSH GUI reaches parity, then is deleted.
