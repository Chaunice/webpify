import { signal } from "nsh";
import { Storage } from "nsh";

export function persistedFlag(key: string) {
  const held = signal(false);
  void Storage.getItem(key)
    .then((value) => {
      if (value === "1") held.set(true);
    })
    .catch(() => undefined);
  return {
    get: () => held(),
    set: (next: boolean) => {
      held.set(next);
      void Storage.setItem(key, next ? "1" : "0").catch(() => undefined);
    },
  };
}
