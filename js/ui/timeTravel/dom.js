/** The one DOM lookup helper the time-travel screen's modules share. */
// Corrupt root/selector reads as no-match (B458): querySelector's existing null shape, never a
// throw — callers already treat null as "not there" (introCard even wrapped this in try/catch).
// A real string selector against a real root/document is byte-identical to before.
export const $ = (selector, root) => {
  try {
    if (typeof selector !== "string") return null;
    return (root === undefined ? document : root).querySelector(selector);
  } catch {
    return null;
  }
};
