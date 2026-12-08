import { Text } from "nsh";
import { Button as BaseButton } from "nsh/base";
import type { JSX } from "nsh/types";
import { Icon } from "nsh-icon";

/** What a button means, not how it looks: the look of every variant lives here. */
export type Variant = "primary" | "secondary" | "ghost";

const SHELL: Record<Variant, string> = {
  primary: "bg-primary border-primary",
  secondary: "bg-card border-border",
  ghost: "bg-transparent border-transparent",
};

const LABEL: Record<Variant, string> = {
  primary: "text-primary-foreground",
  secondary: "text-foreground",
  ghost: "text-muted-foreground",
};

/**
 * The app's one button. It wraps nsh/base's Button, which owns the press, the
 * disabled, selected and busy states and the keyboard focus ring; this adds the
 * look and nothing else. Layout comes from the caller.
 */
export function Button(props: {
  testID?: string;
  label?: string;
  icon?: string;
  variant?: Variant;
  size?: "default" | "small";
  disabled?: boolean;
  selected?: boolean;
  busy?: boolean;
  accessibilityLabel?: string;
  onPress?: () => void;
  children?: JSX.Element;
}) {
  const variant = props.variant ?? "secondary";
  const small = props.size === "small";
  return (
    <BaseButton
      testID={props.testID}
      disabled={props.disabled}
      selected={props.selected}
      busy={props.busy}
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      onPress={props.onPress}
      class={`flex-row items-center justify-center gap-2 border rounded-(--radius) ${SHELL[variant]}`}
      style={{
        height: small ? 24 : 32,
        paddingHorizontal: small ? 8 : 12,
        opacity: props.disabled ? 0.45 : 1,
      }}
      hoverStyle={{ opacity: props.disabled ? 0.45 : 0.86 }}
      activeStyle={{ opacity: props.disabled ? 0.45 : 0.72 }}
    >
      {props.icon ? <Icon icon={props.icon} size={small ? 12 : 14} class={LABEL[variant]} /> : null}
      {props.label ? (
        <Text class={`text-xs ${LABEL[variant]}`} style={{ fontFamily: "mono" }}>
          {props.label}
        </Text>
      ) : null}
      {props.children}
    </BaseButton>
  );
}
