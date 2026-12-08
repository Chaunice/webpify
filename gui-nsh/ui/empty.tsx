import { View } from "nsh";
import type { JSX } from "nsh/types";
import type { Palette } from "./palette";
import { colors, grow } from "./theme";
import { icon, space, weight, type TextVariant } from "./tokens";
import { Icon } from "./icon";
import { Label } from "./text";

export const emptyWidth = { narrow: 320, wide: 448 } as const;

export function Empty(props: {
  title: string;
  description?: string;
  icon?: string;
  iconSize?: number;
  iconTone?: keyof Palette;
  titleVariant?: TextVariant;
  titleWeight?: number;
  titleTone?: keyof Palette;
  descriptionVariant?: TextVariant;
  descriptionWidth?: number;
  children?: JSX.Element;
  style?: Record<string, unknown>;
}) {
  return (
    <View
      style={{
        ...grow,
        justifyContent: "center",
        alignItems: "center",
        gap: space[8],
        paddingHorizontal: space[24],
        ...props.style,
      }}
    >
      <If when={props.icon !== undefined}>
        <Icon name={props.icon!} size={props.iconSize ?? icon.lg} tone={props.iconTone ?? "muted"} />
      </If>
      <Label
        variant={props.titleVariant ?? "body"}
        weight={props.titleWeight ?? weight.regular}
        tone={props.titleTone ?? (props.description ? "ink" : "muted")}
        style={{ textAlign: "center" }}
      >
        {props.title}
      </Label>
      <If when={props.description !== undefined}>
        <Label
          tone="muted"
          variant={props.descriptionVariant ?? "small"}
          style={{
            textAlign: "center",
            maxWidth: props.descriptionWidth ?? emptyWidth.narrow,
          }}
        >
          {props.description}
        </Label>
      </If>
      {props.children}
    </View>
  );
}
