export function isManagedCareer(career) {
  return Boolean(
    career &&
      typeof career === "object" &&
      career.management &&
      typeof career.management === "object" &&
      !Array.isArray(career.management),
  );
}

export function careerForPersistence(career, season) {
  // B328: a corrupt non-object career (string/array) used to spread into an
  // index-keyed object; it reads as no career, same as the falsy case. A
  // corrupt non-object season is ignored rather than passed through.
  if (!career || typeof career !== "object" || Array.isArray(career)) return null;
  const validSeason =
    season && typeof season === "object" && !Array.isArray(season) ? season : null;
  const preserveDraft =
    isManagedCareer(career) &&
    career.phase === "draft" &&
    validSeason?.phase === "done";
  return {
    ...career,
    phase: preserveDraft ? "draft" : (validSeason?.phase ?? career.phase),
    season: validSeason ?? career.season,
  };
}

export function runCareerTransition(currentCareer, transition) {
  if (!currentCareer || typeof transition !== "function") {
    throw new TypeError("current career and transition function are required");
  }
  return transition(structuredClone(currentCareer));
}

// B19: season/career phase ids (regular | awards | playoffs | done | draft)
// must never leak into UI text verbatim — map them to readable labels.
const SEASON_PHASE_LABELS = {
  draft: { zh: "选秀", en: "Draft" },
  regular: { zh: "常规赛", en: "Regular Season" },
  awards: { zh: "评奖", en: "Awards" },
  playoffs: { zh: "季后赛", en: "Playoffs" },
  done: { zh: "已结束", en: "Finished" },
};

export function seasonPhaseLabel(phase, lang = "zh") {
  // Own-key lookup: "constructor"/"__proto__"/"toString" must fall back to
  // "—", not read inherited prototype values and return undefined.
  const entry = Object.hasOwn(SEASON_PHASE_LABELS, phase)
    ? SEASON_PHASE_LABELS[phase]
    : undefined;
  if (!entry) return "—";
  return lang === "en" ? entry.en : entry.zh;
}
