import { View } from "nsh";
import type { JSX } from "nsh/types";
import { colors } from "./theme";
import { space } from "./tokens";
import { Label } from "./text";

export function hint(text: string | undefined, c: ReturnType<typeof colors>): JSX.Element | undefined {
  return text ? (
    <View style={{ paddingHorizontal: space[8], paddingVertical: space[4], backgroundColor: c.ink }}>
      <Label variant="small" tone="canvas">
        {text}
      </Label>
    </View>
  ) : undefined;
}
