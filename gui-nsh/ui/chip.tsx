import { View } from "nsh";
import { createPressable } from "./pressable";
import { colors, row } from "./theme";
import { icon, space, weight } from "./tokens";
import { Icon } from "./icon";
import { Label } from "./text";
import { zoom } from "./zoom";
import type { Palette } from "./palette";

export function Chip(props: {
  label: string;
  icon?: string;
  selected?: boolean;
  tone?: "neutral" | "blue" | "warning" | "red";
  testID?: string;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: Record<string, unknown>;
  onPress?: () => void;
}) {
  const c = colors();
  const tone = () => props.tone ?? "neutral";
  const press = createPressable({
    label: () => props.accessibilityLabel ?? props.label,
    selected: () => props.selected,
    disabled: () => Boolean(props.disabled),
    hoverBackground: () => c.selected,
    onPress: () => props.onPress?.(),
  });
  const bg = (): string =>
    tone() === "blue"
      ? c.blueFill
      : tone() === "warning"
        ? c.warningFill
        : tone() === "red"
          ? c.redFill
          : c.selected;
  const fg = (): keyof Palette =>
    tone() === "blue"
      ? "blue"
      : tone() === "warning"
        ? "warningInk"
        : tone() === "red"
          ? "red"
          : "ink";
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      accessibilityState={press.accessibilityState()}
      onPress={press.press}
      onMouseEnter={press.onMouseEnter}
      onMouseLeave={press.onMouseLeave}
      hoverStyle={press.hoverStyle()}
      focusVisibleStyle={press.focusVisibleStyle()}
      style={{
        ...row,
        gap: space[4],
        height: 20 * zoom(),
        paddingHorizontal: space[8],
        borderWidth: 1,
        borderColor: props.selected ? c.ink : c.border,
        backgroundColor: bg(),
        borderRadius: 0,
        cursor: "pointer",
        ...props.style,
      }}
    >
      {props.icon ? <Icon name={props.icon} size={icon.sm} tone={fg()} /> : null}
      <Label variant="caption" tone={fg()} weight={props.selected ? weight.strong : weight.regular}>
        {props.label}
      </Label>
    </View>
  );
}
