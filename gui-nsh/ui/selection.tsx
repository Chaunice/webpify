import { Checkbox as BaseCheckbox, Switch as BaseSwitch } from "nsh/base";
import type { JSX } from "nsh/types";
import { colors, focusRing, row } from "./theme";
import { icon, opacity, space } from "./tokens";
import { Icon } from "./icon";

const trackWidth = { compact: 28, regular: 36 } as const;

export function CheckControl(props: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  size: number;
  onChange: (checked: boolean) => void;
  children?: JSX.Element;
}) {
  const c = colors();
  return (
    <BaseCheckbox
      accessibilityLabel={props.label}
      checked={props.checked}
      disabled={props.disabled}
      onChange={({ checked }) => props.onChange(checked)}
      focusVisibleStyle={focusRing(c, "inset")}
      indicatorStyle={{
        width: props.size,
        height: props.size,
        flexShrink: 0,
        borderWidth: 1,
        borderColor: c.strong,
        backgroundColor: props.checked ? c.button : c.canvas,
        alignItems: "center",
        justifyContent: "center",
      }}
      indicator={
        <If when={props.checked}>
          <Icon name={ICON_CHECK} size={icon.sm} tone="buttonInk" />
        </If>
      }
    >
      {props.children}
    </BaseCheckbox>
  );
}

export function ToggleSwitch(props: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  compact?: boolean;
  testID?: string;
  onChange: (checked: boolean) => void;
}) {
  const c = colors();
  const thumb = () => (props.compact ? 10 : 14);
  return (
    <BaseSwitch
      testID={props.testID}
      accessibilityLabel={props.label}
      checked={props.checked}
      disabled={props.disabled}
      onChange={({ checked }) => props.onChange(checked)}
      style={{ flexShrink: 0, cursor: props.disabled ? "default" : "pointer" }}
      disabledStyle={{ opacity: opacity.disabled }}
      focusVisibleStyle={focusRing(c)}
      trackStyle={{
        ...row,
        width: props.compact ? trackWidth.compact : trackWidth.regular,
        height: props.compact ? space[16] : space[20],
        paddingHorizontal: space[2],
        justifyContent: props.checked ? "flex-end" : "flex-start",
        borderWidth: 1,
        borderColor: props.checked ? c.button : c.strong,
        backgroundColor: props.checked ? c.button : c.canvas,
      }}
      thumbStyle={{
        width: thumb(),
        height: thumb(),
        backgroundColor: props.checked ? c.buttonInk : props.compact ? c.muted : c.strong,
      }}
    />
  );
}

export const ICON_CHECK =
  "M229.66,77.66l-128,128a8,8,0,0,1-11.32,0l-56-56a8,8,0,0,1,11.32-11.32L96,188.69,218.34,66.34a8,8,0,0,1,11.32,11.32Z";
