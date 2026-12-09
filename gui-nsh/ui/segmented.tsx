import { View } from "nsh";
import { Toggle, ToggleGroup } from "nsh/base";
import { colors } from "./theme";
import { border, control, opacity, space, weight } from "./tokens";
import { Label } from "./text";
import { zoom } from "./zoom";

export interface Segment<T> {
  value: T;
  label: string;
  testID?: string;
}

export function Segmented<T>(props: {
  segments: Segment<T>[];
  value: T;
  disabled?: boolean;
  isDisabled?: (value: T) => boolean;
  onChange: (value: T) => void;
}) {
  const off = (value: T) => Boolean(props.disabled) || Boolean(props.isDisabled?.(value));
  const c = colors();
  const chosen = (value: T) => props.value === value;
  return (
    <ToggleGroup axis="horizontal">
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          borderWidth: border.hair,
          borderColor: c.border,
          flexShrink: 0,
        }}
      >
        {props.segments.map((segment, index) => (
          <View
            style={
              index === 0
                ? undefined
                : { borderLeftWidth: border.hair, borderLeftColor: c.border }
            }
          >
            <Toggle
              testID={segment.testID}
              pressed={chosen(segment.value)}
              disabled={off(segment.value)}
              accessibilityLabel={segment.label}
              onChange={() => props.onChange(segment.value)}
              hoverStyle={chosen(segment.value) || off(segment.value) ? undefined : { backgroundColor: c.selectedSoft }}
              style={{
                height: control.sm * zoom(),
                justifyContent: "center",
                paddingHorizontal: space[8],
                backgroundColor: chosen(segment.value) ? c.selected : c.canvas,
                opacity: off(segment.value) ? opacity.disabled : 1,
              }}
            >
              <Label
                variant="small"
                tone={chosen(segment.value) ? "ink" : "mutedInk"}
                weight={chosen(segment.value) ? weight.strong : weight.regular}
              >
                {segment.label}
              </Label>
            </Toggle>
          </View>
        ))}
      </View>
    </ToggleGroup>
  );
}
