// The one rule for turning any roster position string ("G", "F-C", "pg", ...) into PG/SG/SF/PF/C. The setup roster
// (js/app.js) and the Gold tactics board (js/ui/tactics) both place starters with it, so they cannot disagree.
const SLOT_IDS = ["PG", "SG", "SF", "PF", "C"];

/** Map any roster pos string into PG/SG/SF/PF/C. */
export function normalizePos(pos) {
  // Only a real string names a slot (B405): Symbol threw, and ["PG"]/{toString:()=>"C"} coerced into a
  // fabricated slot. Anything else takes the established missing-pos default, so callers still always
  // get one of PG/SG/SF/PF/C. Every plausible pos string maps exactly as before; an overlong string
  // (B458) is corrupt data, not a position — a stray "G"/"C" in 100k chars fabricated SG/C, so it
  // reads as missing too. Real pos strings ("PG", "F-C", "Point Guard") are far under the bound.
  const p = (typeof pos === "string" && pos && pos.length <= 64 ? pos : "SF").toUpperCase();
  if (SLOT_IDS.includes(p)) return p;
  if (p.includes("G") && p.startsWith("P")) return "PG";
  if (p.includes("G")) return "SG";
  if (p.includes("C")) return "C";
  if (p.includes("F") && p.startsWith("P")) return "PF";
  return "SF";
}
