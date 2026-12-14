# ADR-0009: The GUI's styled layer is ELY-NSH-Components

- Status: accepted
- Date: 2026-12-14
- Related: `gui-nsh/`, ADR-0005

## Context

ADR-0005 moved the GUI to Native Shell. NSH ships behaviour, not a look, so
`gui-nsh/ui/` grew into a design system of our own: 18 files and about 1,100
lines — tokens, a palette, a type scale, pressable states, focus rings, a
segmented control built from `ToggleGroup`, list rows, cards, an icon set and a
four-step UI zoom. Every one of those was hand-written, none was tested, and
each new settings row cost another variant.

[ELY-NSH-Components](https://github.com/ELY-Open-Source/ELY-NSH-Components) is
a community nshm built on the same NSH 0.9.0: 321 base components with the same
design intent we had arrived at independently (hairline frames, upper-case mono
labels, zero radius), ten themes, Omarchy theme following, a demo and a
six-target snapshot per component, and its own headless suite.

Two things were measured before committing, in a throwaway probe:

- **It builds here.** `nsh add --path …/crates/ely-ui` installs it and TSX
  imports `ely/ui` like our own crate. It does not build as published: its
  crates take `nsh-*` from a Git tag while the CLI links crates.io, so the host
  sees two `nsh_core` and fails with ``expected `Registry`, found
  `nsh_core::element::component::Registry` ``. Four lines in its
  `[workspace.dependencies]` fix it; the copy we build against has them.
- **Its 1× is bigger than our window.** On our own screen, 720×560 reached
  only the first field of the advanced panel: the full content needs about
  860 pt. (`Spike.fit.test.tsx` recorded it before the refactor.)

## Decision

1. **Every control is an `ely/ui` component.** `gui-nsh/ui/` is gone except
   `paths.ts` (a dropped file to its folder) and `persist.ts` (the folded
   panel). Buttons, fields, the segmented quality row, the format select, the
   switches, the run plate, the log, the dividers and the icons come from the
   nshm.
2. **The theme is a cssVars file.** `gui-nsh/theme.json` (ELY's Orthographic
   theme, pinned in `nsh.json` `"theme"`) is the only palette; ELY's components
   read role tokens and panic on a missing one, so a second palette is not
   possible.
3. **Advanced is a `Drawer`.** It holds every `ConversionOptions` field and
   scrolls; the main path — two paths, quality, Start — fits 720×560 without
   one.
4. **There is no UI zoom.** ELY's sizes are compile-time constants
   (`size::CONTROL`, `space::S4`), so a multiplier would mean rewriting 321
   files. `zoom.ts` and its keys are deleted; the system's text size is NSH's
   `fontScale` if we ever want it.
5. **Upstream is a local checkout until it is licensed.** The repository has no
   LICENSE file, so `nsh.lock` pins a path, not a version: this builds on one
   machine and is for local use. A fork with a tag is the shape it takes if it
   is ever published.
6. **A component body runs once.** Any branch inside a TSX component is a
   snapshot: `Status` rendered the empty hint forever while the scan had already
   returned three files. Screens express their states with `<If>`, and props
   are read in JSX, never in the body.

## Considered Options

- **Copy the look into our own `ui/`** — no dependency and no license question,
  but it keeps us maintaining twenty controls by hand and still misses the
  themes, the snapshots and the accessibility work.
- **Patch ELY's tokens with a scale** to keep Ctrl+wheel — 321 files of
  constants become functions; the cost is out of proportion to the feature.
- **A taller default window** instead of a drawer — the window is a tool that
  sits beside others; 900 pt tall is not that tool.

## Consequences

- One more Rust dependency to build: ~75 s the first time, ~5 s for `nsh check`
  after, and `ely-ui` must be in `~/.cargo` for a cold build.
- Upstream moves; a change to its API is a change to our `App.tsx`.
- The design-system assertions left our test suite: type, contrast and the
  states of every control are ELY's own suite. Ours is fifteen behaviour tests
  covering a conversion, the estimate, the report, the drawer and the
  confirmation before deleting originals.
- We deleted ~1,100 lines we maintained: palette, type scale, pressable,
  focus rings, icons, zoom.
