import { signal } from "nsh";
import type { Palette } from "./palette";
import { colors, focusRing } from "./theme";

export interface PressableOptions {
  label?: () => string | undefined;
  disabled?: () => boolean;
  busy?: () => boolean;
  selected?: () => boolean | undefined;
  expanded?: () => boolean | undefined;
  checked?: () => boolean | "mixed" | undefined;
  focusRingKind?: "ring" | "inset";
  hoverBackground?: () => string | undefined;
  onPress?: () => void;
}

export function createPressable(options: PressableOptions) {
  const c = colors();
  const hovered = signal(false);
  const pressed = signal(false);
  const disabled = () => Boolean(options.disabled?.());
  const busy = () => Boolean(options.busy?.());
  const interactive = () => !disabled() && !busy() && Boolean(options.onPress);

  const accessibilityState = () => ({
    disabled: disabled(),
    busy: busy(),
    selected: options.selected?.(),
    expanded: options.expanded?.(),
    checked: options.checked?.(),
  });

  const press = () => { if (interactive()) options.onPress?.(); };
  const pressDown = () => { if (interactive()) pressed.set(true); };
  const pressUp = () => pressed.set(false);
  const activeStyle = (): Record<string, unknown> | undefined =>
    pressed() && !disabled() ? { opacity: 0.72 } : undefined;
  const hoverStyle = (): Record<string, unknown> | undefined => {
    if (disabled()) return undefined;
    const bg = options.hoverBackground ? options.hoverBackground() : c.selected;
    return bg ? { backgroundColor: bg } : undefined;
  };

  return {
    hovered: () => hovered(),
    pressed: () => pressed(),
    pressDown,
    pressUp,
    activeStyle,
    disabled,
    busy,
    interactive,
    press,
    accessibilityState,
    hoverStyle,
    focusVisibleStyle: () => focusRing(c, options.focusRingKind ?? "ring"),
    onMouseEnter: () => hovered.set(!disabled()),
    onMouseLeave: () => hovered.set(false),
  };
}
