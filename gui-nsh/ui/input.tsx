import { View } from "nsh";
import { Input } from "nsh/base";
import { colors, defaultFont, density } from "./theme";
import { control, space, weight, typeScale } from "./tokens";
import type { TextVariant } from "./tokens";
import type { JSX } from "nsh/types";
import { Label } from "./text";
import { zoom } from "./zoom";

export function Field(props: {
  label: string;
  value: string;
  placeholder?: string;
  testID?: string;
  compact?: boolean;
  invalid?: boolean;
  readonly?: boolean;
  style?: Record<string, unknown>;
  onChange: (value: string) => void;
  onSubmit?: () => void;
}) {
  const c = colors();
  const role: TextVariant = props.compact ? "small" : "body";
  const face = typeScale[role];
  return (
    <Input
      testID={props.testID}
      accessibilityLabel={props.label}
      readonly={props.readonly}
      value={props.value}
      placeholder={props.placeholder}
      submitBehavior={props.onSubmit ? "submit" : "blurAndSubmit"}
      onChange={({ value }) => props.onChange(value)}
      onSubmit={() => props.onSubmit?.()}
      focusStyle={{ borderColor: props.invalid ? c.red : c.ink }}
      style={{
        color: c.ink,
        placeholderColor: props.compact ? c.faint : c.muted,
        backgroundColor: c.canvas,
        fontFamily: defaultFont,
        fontSize: face.size,
        lineHeight: face.line,
        width: "100%",
        height: (props.compact ? control.md : space[32]) * zoom(),
        paddingHorizontal: space[8],
        paddingVertical: props.compact ? 0 : space[4],
        borderWidth: 1,
        borderColor: props.invalid ? c.red : props.compact ? c.strong : c.border,
        borderRadius: 0,
        ...props.style,
      }}
    />
  );
}

export function FormField(props: {
  label: string;
  hint?: string;
  error?: string;
  children?: JSX.Element;
  style?: Record<string, unknown>;
}) {
  return (
    <View
      style={{ gap: space[4], width: "100%", ...props.style }}
    >
      <Label variant="small" weight={weight.strong}>
        {props.label}
      </Label>
      {props.children}
      {props.hint ? (
        <Label variant="caption" tone="muted">
          {props.hint}
        </Label>
      ) : null}
      {props.error ? (
        <Label variant="caption" tone="red">
          {props.error}
        </Label>
      ) : null}
    </View>
  );
}
