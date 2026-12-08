# ADR-0005: The GUI is written on Native Shell

- Status: accepted
- Date: 2026-12-08
- Related: `gui-nsh/`, ADR-0003 (superseded)
- Supersedes: ADR-0003. The egui GUI it froze was deleted on 2026-12-08;
  that ADR's reasoning stays on record.

## Context

ADR-0003 froze the GUI because `src/gui.rs` was 2,122 lines of self-drawn
egui views with no tests, and every change to it was verified by compiling and
looking. That reasoning held. What changed is the alternative.

egui draws its own controls, so a GUI built on it never resembles the
platform's applications. That was the actual complaint: on Windows the window
looked foreign. No amount of theming within egui fixes it, because the issue is
who owns the widgets.

Native Shell renders with each platform's own views — Win32 and Direct2D on
Windows — while layout, reactivity and rendering stay in Rust. Critically, it
has a headless test runner that presses real views and reads their styles, so a
GUI can be tested in CI for the first time in this project.

The risk was that NSH is young (first crates.io release 2026-10-17). Three
unknowns were settled before committing, by building a throwaway probe:

- webpify's library links into an NSH nshm crate and the conversion runs
  inside it;
- `rfd` opens the system folder panel from that crate, which omits NSH's own
  file picker (it offers files only) — `huacnlee/omasend` does the same;
- `nsh test` runs headless without GTK or a display.

## Decision

1. The GUI is rewritten on NSH, in `gui-nsh/`: TSX for the interface, a Rust
   nshm (`ext/webpify-native`) for the conversion and the folder picker.
2. New GUI capability lands in `gui-nsh`, not in `src/gui.rs`.
3. `src/gui.rs` and the `egui`/`eframe` dependencies are deleted. Parity was
   reached on 2026-12-08: every `ConversionOptions` field, a dry-run count, and
   report saving are in the NSH GUI. There was no config-file feature to port:
   ADR-0001 made config files a CLI-only workflow, and the egui GUI never read
   one either.
4. `generate_report` now takes the directory to write into and returns the path
   written. It previously wrote to the working directory and said so with
   `println!`, which a GUI cannot show.

## Considered Options

- **Keep egui and theme it.** Cheaper, and a theme does fix the serif fallback
  and the contrast that made the first NSH build look worse. It cannot make an
  egui window look like a Windows application, which is the thing that was
  asked for.
- **GPUI or GPUI Kit** — the same team's component library, and a reasonable
  choice if the target ever narrows to the three desktops. NSH was preferred
  because it also offers the web, a headless test runner, and signed-module
  delivery.
- **Keep both GUIs forever.** Rejected: two frontends over one library is two
  places to keep consistent, and the egui one has no tests to protect it.

## Consequences

- The GUI is now testable. `nsh test` builds a runner and presses real views:
  eleven tests cover the main path, the skip-vs-overwrite distinction, the size
  filter, report saving, and the theme's font and contrast.
- A GUI change needs `nsh` on `PATH` and a first build of the NSH runtime
  (minutes). Subsequent runs are under a second. `cargo test` alone does not
  build the GUI.
- Linux builds need GTK 4.14+; Windows needs Windows 10 1809+. CI cannot build
  `gui-nsh` on the current runners without adding GTK, so the GUI's tests are
  local-only for now.
- NSH's compatibility promise covers released APIs, but the project is weeks
  old; pinning a version and reading its changelog before upgrading is the
  least that should be done.
