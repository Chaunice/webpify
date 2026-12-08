
export const space = {
  1: 1,
  2: 2,
  4: 4,
  8: 8,
  12: 12,
  16: 16,
  20: 20,
  24: 24,
  32: 32,
  40: 40,
  48: 48,
  64: 64,
} as const;

export const control = { sm: 24, md: 28, lg: 32, touch: 44 } as const;

export const icon = { sm: 12, md: 16, lg: 20, xl: 32 } as const;

export const weight = { regular: 400, strong: 600 } as const;

export const tracking = { caps: 0.08, tight: -0.02 } as const;

export const border = { hair: 1, thick: 2 } as const;

export const opacity = { disabled: 0.45, muted: 0.7 } as const;

export const layer = { sticky: 10, modal: 100, toast: 1000 } as const;

export const shadow = {
  popover: { x: 0, y: 8, blur: 24, color: "#0000001f" },
  float: { x: 0, y: 4, blur: 16, color: "#0a0a0a14" },
} as const;

export const focus = {
  ring: { outlineWidth: 2, outlineOffset: 2 },
  ringInset: { outlineWidth: 1, outlineOffset: -1 },
} as const;

export const sizes = { sidebar: 288, panel: 400, header: 40, sectionHeader: 36 } as const;

export const field = { narrow: 92, wide: 140 } as const;

export const log = { height: 200 } as const;

export type DensityName = "compact" | "regular";

export const densities: Record<DensityName, { text: TextVariant; button: number; icon: number }> = {
  regular: { text: "body", button: control.sm, icon: icon.md },
  compact: { text: "small", button: control.sm, icon: icon.sm },
};

export type TextVariant = "caption" | "small" | "body" | "subtitle" | "title" | "display";

export interface TextFace {
  size: number;
  line: number;
  prose: number;
}

const face = (size: number, line: number, prose: number): TextFace => ({ size, line, prose });

export const typeScale: Record<TextVariant, TextFace> = {
  caption: face(10, 14, 16),
  small: face(12, 16, 18),
  body: face(14, 20, 22),
  subtitle: face(16, 22, 24),
  title: face(20, 26, 28),
  display: face(30, 36, 36),
};
