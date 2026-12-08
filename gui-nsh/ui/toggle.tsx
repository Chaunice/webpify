import { Text, View } from "nsh";
import { Button } from "nsh/base";
import type { JSX } from "nsh/types";

/**
 * A switch. NSH 0.8.1 has no Switch element and its docs name none, so this is
 * the app's own: the whole row is one Button, which owns the press, the
 * disabled state and the keyboard focus ring. The track and its thumb are
 * decoration inside it.
 */
export function Toggle(props: {
  testID?: string;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Button
      testID={props.testID}
      disabled={props.disabled}
      accessibilityLabel={props.label}
      onPress={() => props.onChange(!props.checked)}
      class="flex-row items-center gap-3 hover:bg-accent/60 active:bg-accent"
      style={{ height: 28, paddingHorizontal: 6, marginHorizontal: -6, borderRadius: 4, opacity: props.disabled ? 0.45 : 1 }}
    >
      <Text class="flex-1 text-xs text-foreground">{props.label}</Text>
      <View
        class={props.checked ? "bg-primary" : "bg-muted"}
        style={{
          width: 28,
          height: 16,
          borderRadius: 8,
          padding: 2,
          flexDirection: "row",
          justifyContent: props.checked ? "flex-end" : "flex-start",
        }}
      >
        <View class="bg-background" style={{ width: 12, height: 12, borderRadius: 6 }} />
      </View>
    </Button>
  );
}
