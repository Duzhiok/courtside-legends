// The four NBA playoff rounds, by round number - shared by every mode that draws a league bracket.
// Deep-frozen (B417): the entries are shared module data, so no caller may rename a round for
// every other mode by mutating an entry.
export const PLAYOFF_ROUND_NAMES = Object.freeze([
  Object.freeze({ zh: "首轮", en: "First round" }),
  Object.freeze({ zh: "分区半决赛", en: "Conference semifinals" }),
  Object.freeze({ zh: "分区决赛", en: "Conference finals" }),
  Object.freeze({ zh: "总决赛", en: "NBA Finals" }),
]);
