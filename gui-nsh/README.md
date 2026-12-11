# Webpify (NSH GUI)

The graphical frontend, rewritten on [Native Shell](https://nsh.dev). It renders
with the platform's own controls — Win32 and Direct2D on Windows — instead of
egui's self-drawn ones.

`App.tsx` is the UI. `ext/webpify-native` is a Rust nshm that does the work and
is the only place that touches the conversion:

```text
App.tsx                        the UI: main path, settings, progress, log
ui/tokens.ts                   spacing, control and icon sizes
ui/theme.ts                    font stack, colour and light/dark selection
ui/palette.ts                  the colour values theme.ts picks from
ext/webpify-native/src/lib.rs  Convert (start / scan / poll / cancel), Picker
../src                         the webpify library this crate depends on
nsh.json                       app id, window size, the native module dependency
```

## Running it

```sh
nsh run                   # this machine's backend
nsh test ./App.test.tsx   # headless: builds a runner, presses real views
nsh check                 # type-check TSX against the Rust declarations
```

The first build compiles the NSH runtime and takes a few minutes; after that a
change is under a second and the suite runs in about twelve. Run them here rather
than waiting on CI: a cold CI run spends 12 minutes compiling before the tests
start. The `gui-tests` job is there for pull requests and `workflow_dispatch`,
not for every push.

Linux needs GTK 4.14+; Windows needs Windows 10 1809+. `nsh` itself installs to
`~/.nsh`, linked at `~/.local/bin/nsh`. The `gui-tests` job pins `nsh` to
v0.9.0; that pin and your local `nsh --version` move together.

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

A compact tool, not a form: one toolbar line, two path rows with a fixed label
column so they align, one quality row, a folded Advanced panel grouped by
what the setting affects (Output / Which files / Running), then Start.
Numbers use tabular figures so columns line up. Size and weight carry
hierarchy, not colour; the accent appears on the active choice and the primary
button only.

The log is evidence, not a control: it appears once there is something to read
and takes the height left over.

## Controls sit on nsh/base

Every control wraps its `nsh/base` counterpart rather than being rebuilt from
`View`: `Switch` and `Checkbox` wrap the element of the same name, `Segmented`
wraps `ToggleGroup` and `Toggle` (one Tab stop, arrow keys inside it), and
`Button` and `Chip` wrap `Button`. Popups, focus, keyboard and accessibility
therefore come from NSH instead of being reimplemented per control.

The exception is `Select`: it laid out at zero size in a headless run, so the
app has not used it. If a future NSH fixes that, the note goes with it.

A test asserts every control in the settings panel has a usable size, so if a
future NSH breaks one of them, this shows up rather than producing another
window full of dead controls.

## How the conversion runs

`Convert.start` returns immediately and runs the conversion on the runtime's
blocking threads, so the window keeps painting. The UI polls `Convert.poll`
every 150 ms for the progress the run has published, through `RunReporter`, the
third implementation of webpify's `ProgressReporter` trait (after the console
and the old egui one).

The folder dialog is `rfd` on a blocking thread — the same crate the CLI and
the old GUI already used. NSH's own `Picker` only offers files, so `rfd` is what
picks a folder; `huacnlee/omasend` does the same.
