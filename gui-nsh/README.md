# Webpify (NSH GUI)

The graphical frontend, rewritten on [Native Shell](https://nsh.dev). It renders
with the platform's own controls — Win32 and Direct2D on Windows — instead of
egui's self-drawn ones.

`App.tsx` is the UI. `ext/webpify-native` is a Rust nshm that does the work and
is the only place that touches the conversion:

```text
App.tsx                        the single-page main path
ext/webpify-native/src/lib.rs  Convert (start / poll / cancel), Picker (folder)
webpify (../../src)            the library this crate depends on, path = ../..
```

## Running it

```sh
nsh run                   # this machine's backend
nsh test ./App.test.tsx   # headless: builds a runner, presses real views
nsh check                 # type-check TSX against the Rust declarations
```

The first build compiles the NSH runtime and takes a few minutes; after that a
change is under a second.

Linux needs GTK 4.14+; Windows needs Windows 10 1809+. `nsh` itself installs to
`~/.nsh`, linked at `~/.local/bin/nsh`.

## How the conversion runs

`Convert.start` returns immediately and runs the conversion on the runtime's
blocking threads, so the window keeps painting. The UI polls `Convert.poll`
every 150 ms for the progress the run has published, through `RunReporter`, the
third implementation of webpify's `ProgressReporter` trait (after the console
and the old egui one).

The folder dialog is `rfd` on a blocking thread — the same crate the CLI and
the old GUI already used. NSH's own `Picker` only offers files, so `rfd` is what
picks a folder; `huacnlee/omasend` does the same.
