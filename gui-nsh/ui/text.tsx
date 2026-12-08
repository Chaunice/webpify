import { Text, View, fontScale } from "nsh";
import type { JSX } from "nsh/types";
import { colors, defaultFont, defaultMonoFont, density } from "./theme";
import { densities, opacity, space, tracking, weight, type TextVariant, typeScale } from "./tokens";
import type { Palette } from "./palette";
import { zoom } from "./zoom";

interface LabelProps {
  children?: JSX.Element | string | number;
  variant?: TextVariant;
  tone?: keyof Palette;
  weight?: number;
  mono?: boolean;
  tracking?: "caps" | "tight";
  lines?: number;
  testID?: string;
  style?: Record<string, unknown>;
}

export function Label(props: LabelProps) {
  const c = colors();
  const role = () => props.variant ?? densities[density()].text;
  const face = () => typeScale[role()];
  const scaled = () => face().size * fontScale() * zoom();
  return (
    <Text
      testID={props.testID}
      style={{
        fontFamily: props.mono ? defaultMonoFont : defaultFont,
        fontSize: scaled(),
        lineHeight: face().line * fontScale() * zoom(),
        fontWeight: props.weight ?? weight.regular,
        color: c[props.tone ?? "ink"],
        numberOfLines: props.lines,
        ...(props.tracking ? { letterSpacing: tracking[props.tracking] * scaled() } : {}),
        ...props.style,
      }}
    >
      {props.children}
    </Text>
  );
}

export function Caption(props: { text: string; tone?: keyof Palette; style?: Record<string, unknown> }) {
  return (
    <Label
      variant="caption"
      tone={props.tone ?? "muted"}
      tracking="caps"
      style={{ textTransform: "uppercase", ...props.style }}
    >
      {props.text}
    </Label>
  );
}

export function RowChevron() {
  return (
    <View accessibilityElementsHidden style={{ width: space[16], alignItems: "center", flexShrink: 0 }}>
      <View style={{ opacity: opacity.disabled }} />
    </View>
  );
}
