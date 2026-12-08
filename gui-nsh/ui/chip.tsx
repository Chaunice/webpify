import { Text } from "nsh";
import { Button } from "nsh/base";

/**
 * One choice of a few, as a segmented row. A VButton of nsh/base with its
 * `selected` state, so the choice is announced and the focus ring is the
 * platform's; the segment's look is here.
 */
export function Chip(props: {
  testID?: string;
  label: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      testID={props.testID}
      selected={props.selected}
      disabled={props.disabled}
      accessibilityLabel={props.label}
      onPress={props.onPress}
      class={`border rounded-(--radius-inset) ${props.selected ? "bg-primary border-primary" : "bg-card border-border"}`}
      style={{ height: 24, paddingHorizontal: 9, justifyContent: "center", opacity: props.disabled ? 0.4 : 1 }}
      hoverStyle={{ opacity: props.disabled ? 0.4 : 0.86 }}
      activeStyle={{ opacity: props.disabled ? 0.4 : 0.7 }}
    >
      <Text
        class={`text-xs ${props.selected ? "text-primary-foreground" : "text-foreground"}`}
        style={{ fontFamily: "mono" }}
      >
        {props.label}
      </Text>
    </Button>
  );
}
