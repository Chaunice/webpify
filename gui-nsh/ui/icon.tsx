import { Image } from "nsh";
import { colors, density } from "./theme";
import { densities } from "./tokens";
import { zoom } from "./zoom";
import type { Palette } from "./palette";

export function Icon(props: {
  name: string;
  size?: number;
  tone?: keyof Palette;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const c = colors();
  const size = () => (props.size ?? densities[density()].icon) * zoom();
  const src = () =>
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="' +
        c[props.tone ?? "ink"] +
        '" d="' +
        props.name +
        '"/></svg>',
    );
  return (
    <Image
      testID={props.testID}
      src={src()}
      fadeDuration={0}
      accessibilityLabel={props.accessibilityLabel}
      accessibilityElementsHidden={!props.accessibilityLabel}
      style={{ width: size(), height: size(), flexShrink: 0 }}
    />
  );
}
