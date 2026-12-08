import { Text, View } from "nsh";
import type { JSX } from "nsh/types";

/** A label and its control on one line, the label in a fixed column. */
export function Field(props: { label: string; children: JSX.Element }) {
  return (
    <View class="flex-row items-center gap-3" style={{ minHeight: 28 }}>
      <Text class="text-xs text-muted-foreground" style={{ width: 88 }}>
        {props.label}
      </Text>
      <View class="flex-1 flex-row items-center gap-2">{props.children}</View>
    </View>
  );
}

/** A titled group of fields. */
export function Group(props: { title: string; children: JSX.Element }) {
  return (
    <View class="gap-1">
      <Text class="text-[10px] text-muted-foreground" style={{ letterSpacing: 0.7, paddingBottom: 1 }}>
        {props.title}
      </Text>
      {props.children}
    </View>
  );
}
