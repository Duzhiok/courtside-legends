// The four NBA playoff rounds, by round number - shared by every mode that draws a league bracket.
// Deep-frozen (B417): the entries are shared module data, so no caller may rename a round for
// every other mode by mutating an entry. Null-prototype entries (B456): a prototype key
// ("constructor"/"toString") reads as absent, never as a fabricated round label.
export const PLAYOFF_ROUND_NAMES = Object.freeze([
  Object.freeze(Object.assign(Object.create(null), { zh: "首轮", en: "First round" })),
  Object.freeze(Object.assign(Object.create(null), { zh: "分区半决赛", en: "Conference semifinals" })),
  Object.freeze(Object.assign(Object.create(null), { zh: "分区决赛", en: "Conference finals" })),
  Object.freeze(Object.assign(Object.create(null), { zh: "总决赛", en: "NBA Finals" })),
]);
