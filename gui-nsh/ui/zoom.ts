import { signal } from "nsh";
import { Storage } from "nsh";

export const STEPS = [1, 1.15, 1.3, 1.5] as const;

const STORE_KEY = "webpify.zoom";
const chosen = signal(1);

export function zoom() {
  return chosen();
}

export function zoomLabel() {
  return Math.round(zoom() * 100) + "%";
}

export function setZoom(next: number) {
  const held = STEPS.includes(next as (typeof STEPS)[number]) ? next : 1;
  chosen.set(held);
  void Storage.setItem(STORE_KEY, String(held)).catch(() => undefined);
}

export const STEPS_MIN = STEPS[0];
export const STEPS_MAX = STEPS[STEPS.length - 1];

/** The next step down. */
export function cycleZoomBack() {
  const at = STEPS.indexOf(zoom() as (typeof STEPS)[number]);
  setZoom(STEPS[Math.max(0, at - 1)]);
}

export function cycleZoom() {
  const at = STEPS.indexOf(zoom() as (typeof STEPS)[number]);
  setZoom(STEPS[(at + 1) % STEPS.length]);
}

export async function loadZoom() {
  try {
    const saved = Number(await Storage.getItem(STORE_KEY));
    if (STEPS.includes(saved as (typeof STEPS)[number])) chosen.set(saved);
  } catch {
    return;
  }
}

/** Ctrl + wheel steps zoom; a notch is one step, a touchpad accumulates. */
let wheelTravel = 0;

export function wheelZoom(deltaY: number, precise: boolean) {
  if (!precise) {
    step(deltaY < 0 ? 1 : -1);
    return;
  }
  wheelTravel += deltaY;
  while (Math.abs(wheelTravel) >= 40) {
    step(wheelTravel < 0 ? 1 : -1);
    wheelTravel -= wheelTravel < 0 ? -40 : 40;
  }
}

function step(direction: number) {
  const at = STEPS.indexOf(zoom() as (typeof STEPS)[number]);
  setZoom(STEPS[Math.max(0, Math.min(STEPS.length - 1, at + direction))]);
}
