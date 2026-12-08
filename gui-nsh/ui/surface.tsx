import { View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import type { JSX } from "nsh/types";
import { createPressable } from "./pressable";
import { colors } from "./theme";

export function Separator(props: {
  orientation?: "horizontal" | "vertical";
  tone?: "border" | "strong";
  style?: Record<string, unknown>;
}) {
  const c = colors();
  const vertical = () => props.orientation === "vertical";
  return (
    <View
      accessibilityElementsHidden
      style={{
        width: vertical() ? 1 : "100%",
        height: vertical() ? "100%" : 1,
        backgroundColor: c[props.tone ?? "border"],
        flexShrink: 0,
        ...props.style,
      }}
    />
  );
}

export function Card(props: {
  surface?: "canvas" | "surface" | "selected";
  padding?: number;
  gap?: number;
  selected?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: Record<string, unknown>;
  children?: JSX.Element;
}) {
  const c = colors();
  const press = createPressable({
    label: () => props.accessibilityLabel,
    selected: () => props.selected,
    onPress: props.onPress,
  });
  const baseStyle = (): Record<string, unknown> => ({
    borderWidth: 1,
    borderColor: props.selected ? c.ink : c.border,
    backgroundColor: props.surface ? c[props.surface] : undefined,
    borderRadius: 0,
    padding: props.padding,
    gap: props.gap,
    ...props.style,
  });
  if (!props.onPress) {
    return <View style={baseStyle()}>{props.children}</View>;
  }
  return (
    <BaseButton
      accessibilityLabel={props.accessibilityLabel}
      onMouseEnter={press.onMouseEnter}
      onMouseLeave={press.onMouseLeave}
      onPress={press.press}
      onPressDown={press.pressDown}
      onPressUp={press.pressUp}
      hoverStyle={press.hoverStyle()}
      activeStyle={press.activeStyle}
      focusVisibleStyle={press.focusVisibleStyle()}
      style={baseStyle()}
    >
      {props.children}
    </BaseButton>
  );
}
