import { View } from "nsh";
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
    cursor: props.onPress ? "pointer" : undefined,
    ...props.style,
  });
  if (!props.onPress) {
    return <View style={baseStyle()}>{props.children}</View>;
  }
  return (
    <View
      role="button"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={press.accessibilityState()}
      onMouseEnter={press.onMouseEnter}
      onMouseLeave={press.onMouseLeave}
      onPress={press.press}
      hoverStyle={press.hoverStyle()}
      focusVisibleStyle={press.focusVisibleStyle()}
      style={baseStyle()}
    >
      {props.children}
    </View>
  );
}
