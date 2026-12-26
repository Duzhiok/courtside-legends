/** The one place that turns "an account (or guest)" into the portrait to show, so every surface agrees. */
import { readLook } from "../data/avatarLook.js";
import { readPortrait, resolvePortrait } from "../data/avatarPortrait.js";
import { portraitSrc } from "./avatarPortraitArt.js";

// Corrupt-input isolation (B404): a throwing opts/account getter reads as
// "nothing chosen / default look / guest" instead of penetrating, and only a
// real string id seeds the default preset — a coerced object/Symbol id must
// not fabricate a seed.
const read = (fn, fallback) => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};

/** @returns {{kind, presetId, image, stale, chosen, src}} */
export function portraitFor(account, opts) {
  const store = read(() => opts?.store, undefined);
  const portrait = read(() => readPortrait(account, store), null);
  const look = read(() => readLook(account, store), undefined);
  const id = read(() => account?.id, null);
  const resolved = resolvePortrait(portrait, look, typeof id === "string" && id ? id : "guest");
  return { ...resolved, src: portraitSrc(resolved) };
}
