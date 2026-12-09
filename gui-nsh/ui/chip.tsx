import { Button as BaseButton } from "nsh/base";
import { createPressable } from "./pressable";
import { colors, row } from "./theme";
import { control, icon, space, weight } from "./tokens";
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
    hoverBackground: () => c.hover,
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
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      disabled={props.disabled}
      selected={props.selected}
      onPress={press.press}
      onPressDown={press.pressDown}
      onPressUp={press.pressUp}
      onMouseEnter={press.onMouseEnter}
      onMouseLeave={press.onMouseLeave}
      hoverStyle={press.hoverStyle()}
      activeStyle={press.activeStyle}
      focusVisibleStyle={press.focusVisibleStyle()}
      style={{
        ...row,
        gap: space[4],
        height: control.sm * zoom(),
        paddingHorizontal: space[8],
        borderWidth: 1,
        borderColor: props.selected ? c.ink : c.border,
        backgroundColor: bg(),
        borderRadius: 0,
        ...props.style,
      }}
    >
      {props.icon ? <Icon name={props.icon} size={icon.sm} tone={fg()} /> : null}
      <Label variant="small" tone={fg()} weight={props.selected ? weight.strong : weight.regular}>
        {props.label}
      </Label>
    </BaseButton>
  );
}
