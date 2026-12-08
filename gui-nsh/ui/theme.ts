import { context } from "nsh";
import { light, type Palette as Colors } from "./palette";
import { focus, tracking } from "./tokens";

const appFont = "Geist";
export const defaultFont = appFont + ", Inter, system-ui, sans-serif";
export const defaultMonoFont = appFont + ", 'Geist Mono', ui-monospace, monospace";

export interface Fonts { interface: string; mono: string }

export function fontFamily(family: string, fallback = defaultFont) {
  const chosen = family.trim();
  return chosen ? JSON.stringify(chosen) + ", " + fallback : fallback;
}

export function monoFontFamily(fonts: Fonts) {
  const mono = fonts.mono.trim();
  if (mono) return JSON.stringify(mono) + ", " + fontFamily(fonts.interface);
  return fontFamily(fonts.interface);
}

export const PaletteContext = context<() => Colors>(() => light);

export function colors(): Colors { return PaletteContext()(); }

export function focusRing(c: Colors, kind: "ring" | "inset" = "ring"): Record<string, unknown> {
  return { ...(kind === "inset" ? focus.ringInset : focus.ring), outlineColor: c.ring };
}

export const row = { flexDirection: "row", alignItems: "center" } as const;
export const grow = { flex: 1, minWidth: 0, minHeight: 0 } as const;

export const DensityContext = context<() => "compact" | "regular">(() => "regular");
export function density(): "compact" | "regular" { return DensityContext()(); }

export function tracked(step: "caps" | "tight", size: number) { return tracking[step] * size; }
