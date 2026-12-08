import { View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import type { JSX } from "nsh/types";
import { createPressable } from "./pressable";
import { colors, row } from "./theme";
import { icon, opacity, space, weight } from "./tokens";
import { Icon } from "./icon";
import { Label } from "./text";
import { zoom } from "./zoom";
import { hint } from "./tooltip";
import type { Palette } from "./palette";
import type { TextVariant } from "./tokens";

export interface ButtonProps {
  label?: string;
  testID?: string;
  accessibilityLabel?: string;
  tooltip?: string;
  icon?: string;
  iconTestID?: string;
  iconOnly?: boolean;
  iconSize?: number;
  tone?: "primary" | "plain" | "ghost" | "danger";
  selected?: boolean;
  disabled?: boolean;
  busy?: boolean;
  dimDisabled?: boolean;
  size?: number;
  labelVariant?: TextVariant;
  labelWeight?: number;
  labelTone?: keyof Palette;
  hoverTone?: keyof Palette;
  expanded?: boolean;
  shortcut?: string;
  focusRingKind?: "ring" | "inset";
  end?: string;
  style?: Record<string, unknown>;
  onPress: () => void;
  children?: JSX.Element;
}

export function Button(props: ButtonProps) {
  const color = colors();
  const primary = () => props.tone === "primary";
  const ghost = () => props.tone === "ghost";
  const size = () => (props.size ?? 24) * zoom();
  const press = createPressable({
    label: () => props.accessibilityLabel ?? props.label,
    disabled: () => Boolean(props.disabled),
    busy: () => Boolean(props.busy),
    selected: () => props.selected,
    expanded: () => props.expanded,
    focusRingKind: props.focusRingKind,
    hoverBackground: () => (primary() ? color.hoverStrong : color.hover),
    onPress: () => props.onPress(),
  });
  const iconSize = () => props.iconSize ?? icon.sm * zoom();
  const textTone = () =>
    primary()
      ? "buttonInk"
      : props.tone === "danger"
        ? "red"
        : press.hovered() && props.hoverTone
          ? props.hoverTone
          : (props.labelTone ?? "ink");
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      tooltip={hint(props.tooltip, color)}
      disabled={props.disabled}
      selected={props.selected}
      busy={props.busy}
      expanded={props.expanded}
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
        justifyContent: "center",
        gap: space[4],
        flexShrink: 0,
        height: size(),
        minWidth: size(),
        paddingHorizontal: props.iconOnly ? space[4] : space[8],
        borderWidth: ghost() ? 0 : 1,
        borderColor: props.selected ? color.ink : primary() ? color.button : color.strong,
        backgroundColor: primary()
          ? color.button
          : props.selected
            ? color.selected
            : ghost()
              ? undefined
              : color.canvas,
        opacity: props.disabled && props.dimDisabled !== false ? opacity.disabled : 1,
        ...props.style,
      }}
    >
      <If when={props.icon !== undefined}>
        <Icon name={props.icon!} tone={textTone()} size={iconSize()} testID={props.iconTestID} />
      </If>
      <If when={!props.iconOnly}>
        <Label
          variant={props.labelVariant ?? "small"}
          weight={props.labelWeight ?? (props.selected ? weight.strong : weight.regular)}
          tone={textTone()}
        >
          {props.label}
        </Label>
      </If>
      <If when={props.end !== undefined}>
        <Icon name={props.end!} tone={primary() ? "buttonInk" : "muted"} size={icon.sm} />
      </If>
    </BaseButton>
  );
}

export function CloseButton(props: { onPress: () => void; disabled?: boolean; size?: number }) {
  return (
    <Button
      label="close"
      icon="close"
      iconOnly
      tone="ghost"
      onPress={props.onPress}
      disabled={props.disabled}
      size={props.size}
    />
  );
}
