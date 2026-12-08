import { View } from "nsh";
import type { JSX } from "nsh/types";
import { createPressable } from "./pressable";
import { colors, row } from "./theme";
import { control, icon, space, weight } from "./tokens";
import { Icon } from "./icon";
import { Label } from "./text";

const listRowHeight = 56;

export function ListRow(props: {
  title: string;
  detail?: string;
  detailLines?: number;
  leading?: JSX.Element;
  trailing?: JSX.Element;
  chevron?: boolean;
  selected?: boolean;
  disabled?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  style?: Record<string, unknown>;
  onPress?: () => void;
}) {
  const c = colors();
  const press = createPressable({
    label: () => props.accessibilityLabel ?? props.title,
    disabled: () => Boolean(props.disabled),
    selected: () => props.selected,
    focusRingKind: "inset",
    onPress: props.onPress,
  });
  const baseStyle = (): Record<string, unknown> => ({
    ...row,
    minHeight: listRowHeight,
    gap: space[8],
    paddingHorizontal: space[16],
    paddingVertical: space[8],
    borderBottomWidth: 1,
    borderColor: c.border,
    backgroundColor: props.selected ? c.selected : undefined,
    cursor: props.onPress && !props.disabled ? "pointer" : undefined,
    ...props.style,
  });
  const inner = () => (
    <>
      {props.leading}
      <View style={{ flex: 1, minWidth: 0, gap: space[2] }}>
        <Label variant="small" weight={weight.regular}>{props.title}</Label>
        <If when={props.detail}>
          <Label variant="small" tone="muted" lines={props.detailLines ?? 2}>
            {props.detail}
          </Label>
        </If>
      </View>
      {props.trailing}
      <If when={props.chevron ?? (props.onPress && !props.trailing)}>
        <Icon name="caretRight" size={icon.sm} tone="muted" />
      </If>
    </>
  );
  if (!props.onPress) {
    return (
      <View testID={props.testID} style={baseStyle()}>
        {inner()}
      </View>
    );
  }
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.accessibilityLabel ?? props.title}
      accessibilityState={press.accessibilityState()}
      onPress={press.press}
      onMouseEnter={press.onMouseEnter}
      onMouseLeave={press.onMouseLeave}
      hoverStyle={press.hoverStyle()}
      focusVisibleStyle={press.focusVisibleStyle()}
      style={baseStyle()}
    >
      {inner()}
    </View>
  );
}

export function SectionHeader(props: {
  title: string;
  count?: string | number;
  description?: string;
  muted?: boolean;
  rowHeight?: number;
  leading?: JSX.Element;
  children?: JSX.Element;
}) {
  const c = colors();
  return (
    <View
      style={{
        flexShrink: 0,
        gap: space[2],
        paddingHorizontal: space[16],
        paddingVertical: space[8],
        borderBottomWidth: 1,
        borderColor: c.border,
      }}
    >
      <View
        style={{
          ...row,
          height: props.rowHeight ?? space[24],
          gap: space[8],
        }}
      >
        {props.leading}
        <View style={{ ...row, alignItems: "baseline", flex: 1, minWidth: 0, gap: space[8] }}>
          <Label variant="small" weight={weight.strong} lines={1} tone={props.muted ? "muted" : "ink"}>
            {props.title}
          </Label>
          <If when={props.count !== undefined}>
            <Label variant="small" tone="muted">
              {props.count}
            </Label>
          </If>
        </View>
        <If when={props.children}>
          <View style={{ ...row, gap: space[8] }}>{props.children}</View>
        </If>
      </View>
      <If when={props.description}>
        <Label variant="small" tone="muted">
          {props.description}
        </Label>
      </If>
    </View>
  );
}
