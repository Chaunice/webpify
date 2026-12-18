# Webpify (NSH GUI)

The graphical frontend, on [Native Shell](https://nsh.dev). It renders with the
platform's own controls — Win32 and Direct2D on Windows — and every control is
[ELY-NSH-Components](https://github.com/ELY-Open-Source/ELY-NSH-Components)'s
`ely/ui`, in its Orthographic Industrial look (ADR-0009).

`App.tsx` is the UI. `ext/webpify-native` is a Rust nshm that does the work and
is the only place that touches the conversion:

```text
App.tsx                        the UI: the main path, the settings drawer, the run, the log
theme.json                     the cssVars theme every control reads (nsh.json "theme")
nsh.json                       app id, window size, the native module and ely-nsh-ui
ui/paths.ts                    a dropped file reduced to the folder it is in
ui/persist.ts                  whether Advanced was left open, kept across launches
ext/webpify-native/src/lib.rs  Convert (start / scan / poll / cancel), Picker
../src                         the webpify library this crate depends on
../docs/adr/0009-gui-styled-layer-is-ely.md  why the look is a dependency
```

## Running it

```sh
nsh run                   # this machine's backend
nsh test ./App.test.tsx   # headless: builds a runner, presses real views
nsh check                 # type-check TSX against the Rust declarations
```

The first build compiles the NSH runtime, `ely-nsh-ui` and the crate, and takes a
few minutes; after that a change is under a second and the suite runs in about
eighteen. Run them here rather than waiting on CI: a cold CI run spends 12
minutes compiling before the tests start. The `gui-tests` job is there for pull
requests and `workflow_dispatch`, not for every push.

Linux needs GTK 4.14+ (`libgtk-4-dev clang` to build its host); Windows needs
Windows 10 1809+. `nsh` itself installs to `~/.nsh`, linked at
`~/.local/bin/nsh`. The `gui-tests` job pins `nsh` to v0.9.0; that pin and your
local `nsh --version` move together, and `ely-nsh-ui` is built against the same
version.

## What it does

The main path and every `ConversionOptions` field the CLI exposes:

- source and output folder, picked with the system panel or typed
- quality presets and lossless; output format WebP or AVIF
- overwrite, keep folder structure, re-encode existing WebP
- extension filter, minimum and maximum size, thread count
- what happens to a source once it converted: keep, recycle, or delete
- "Count files", which scans with the same discovery rules as a run and
  reports how many files and how many bytes a run would take on. It also
  samples up to three files, encodes them for real into a temp directory, and
  reports an estimated saving as `≈ save N kB from 3 sampled` - measured, not
  a hardcoded factor (ADR-0006)
- "Save a report" once a run finished, as JSON, CSV or HTML, written next to
  the output; a write that fails says so instead of claiming success

There is no config-file support, by decision: ADR-0001 makes config files a
CLI workflow, and this form exposes every option directly.

## Layout

A compact tool, not a form. One title bar, two path rows, one quality row,
Start; everything else the CLI accepts lives in the **Advanced drawer**, which
scrolls on its own and comes back the way it was left. Numbers use tabular
figures so columns line up. Size and weight carry hierarchy, not colour; the
accent appears on the active choice and the primary button only.

A run adds the plate of what it did (saved, converted, size, how long, what
failed) and the log, a fixed-height `List` under ELY's `SearchField`,
`SegmentedControl` and `ToggleButton`, so a run never reflows the page.

## A component body runs once

NSH re-executes only the bindings that read a changed signal, so a branch
evaluated in a component's body is a snapshot: the scan's status line was
chosen on the first frame and never changed again. Every state of a screen is
an `<If>`, and props are read in JSX. This is the one NSH rule that cost us a
debugging session; the guides state it and they are right.

## How the conversion runs

`Convert.start` returns immediately and runs the conversion on the runtime's
blocking threads, so the window keeps painting. The UI polls `Convert.poll`
every 150 ms for the progress the run has published, through `RunReporter`, the
third implementation of webpify's `ProgressReporter` trait (after the console
and the old egui one).

The folder dialog is `rfd` on a blocking thread — the same crate the CLI and
the old GUI already used. NSH's own `Picker` only offers files, so `rfd` is what
picks a folder; `huacnlee/omasend` does the same.
