import { LayoutAnimation, reduceMotion } from "nsh";
import { space } from "./tokens";

export const motion = {
  reveal: 300,
  minShown: 500,
  spin: 800,
  dialogIn: { phone: 360, window: 240 },
  dialogOut: { phone: 260, window: 180 },
  pageIn: 320,
  pageOut: 260,
  menuIn: 240,
  menuOut: 160,
  menuScale: 0.96,
  fold: 260,
  shift: space[16],
  counter: { period: 700, presence: 600, stagger: 40, fade: 0.3, appear: 120 },
  ring: { settle: 600, sweep: 1600, fade: 160 },
} as const;

export const open = [0.32, 0.72, 0, 1] as const;
export const close = [0.32, 0, 0.67, 0] as const;

export function curve(points: readonly number[]) {
  return ("cubic-bezier(" + points.join(", ") + ")") as string;
}

export function foldNext() {
  if (reduceMotion()) return;
  LayoutAnimation.configureNext({
    duration: motion.fold,
    update: { type: "easeInEaseOut" },
    create: {
      type: "easeInEaseOut",
      property: "opacity",
      duration: motion.fold / 2,
      delay: motion.fold / 2,
    },
    delete: {
      type: "easeInEaseOut",
      property: "opacity",
      duration: motion.fold * 0.3,
    },
  });
}

export const pressScale = reduceMotion() ? 1 : 0.98;
