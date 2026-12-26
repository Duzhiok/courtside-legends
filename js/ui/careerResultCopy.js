// The Gold Challenge result screen's words: title, summary and the continue button's label, one function per outcome.
// Pure. app.js (handleCareerResult) keeps the order of everything that is not text: the gold payout, the daily-task and
// challenge grants, the buttons' click handlers, the autosave. It computes the numbers, calls one of these, and writes the result.
//
// Moved out of app.js unchanged (B61): the strings are byte-for-byte what it inlined. Some outcomes follow the UI language,
// some are Chinese-only, exactly as before; i18n-phrases.js translates the Chinese ones by their exact text.

// Corrupt-input guards (B435): only real shapes print. A corrupt field falls back to the existing
// default/empty/unknown shape ("下一场" / "？" / 0 / ""); a string "false" never fabricates a win,
// a Finals exit, or a payout, and a missing/throwing label dep degrades to no label.
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const field = (obj, key) => { try { return isRecord(obj) ? obj[key] : undefined; } catch { return undefined; } };
const str = (v, fallback = "") => (typeof v === "string" ? v : fallback);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const label = (deps, key, ...args) => {
  const fn = field(deps, key);
  if (typeof fn !== "function") return "";
  try { return str(fn(...args)); } catch { return ""; }
};

/** Champions. `nextTier` is the next challenge tier id (or null); only playoff15 / champ7 give the button a new label. */
export function championCopy(input, deps) {
  const tierId = str(field(input, "tierId"), null);
  const nextTier = str(field(input, "nextTier"), null) || null;
  const tier = field(input, "tier");
  const nextLabel = str(field(tier, "nextLabel"));
  const nextLabelEn = str(field(tier, "nextLabelEn"));
  const reward = num(field(input, "reward"));
  const gold = num(field(input, "gold"));
  const injLine = str(field(input, "injLine"));
  const challengeNote = str(field(input, "challengeNote"));
  const lang = field(input, "lang");
  const title =
    tierId === "champ7" ? (lang === "en" ? "Historical Champions Challenge · Cleared!" : "历史总冠军挑战 · 通关！") : tierId === "playoff15" ? (lang === "en" ? "Playoff Challenge Champions!" : "季后赛挑战冠军！") : (lang === "en" ? "Champions!" : "总冠军！");
  let summary = (nextTier
    ? lang === "en"
      ? `Champions! Challenge budget +¤${reward} (budget balance ¤${gold}). Continue to ${nextLabelEn || nextLabel} (roster and challenge budget kept). ${injLine}`
      : `捧杯！挑战预算 +¤${reward}（预算余额 ¤${gold}）。可继续${nextLabel}（保留阵容与挑战预算）。${injLine}`
    : tierId === "champ7"
      ? lang === "en"
        ? `You beat all 7 historical champions! Challenge budget +¤${reward} (budget balance ¤${gold}). ${injLine}`
        : `你已击败 7 支历史总冠军！挑战预算 +¤${reward}（预算余额 ¤${gold}）。${injLine}`
      : lang === "en"
        ? `Champions! Challenge budget +¤${reward} (budget balance ¤${gold}). ${injLine}`
        : `捧杯！挑战预算 +¤${reward}（预算余额 ¤${gold}）。${injLine}`) + challengeNote;
  const series = field(input, "series");
  if (field(input, "wasFinals") === true && isRecord(series)) {
    const prefix = label(deps, "finalsSeriesLabel", series, lang);
    if (prefix) summary = `${prefix} · ${summary}`;
  }
  const continuesToNextTier = nextTier === "playoff15" || nextTier === "champ7";
  return { title, summary, continueLabel: continuesToNextTier && nextLabel ? nextLabel : "捧杯回主页" };
}

/** Knocked out (a Finals loss, or a second loss). */
export function eliminatedCopy(input, deps) {
  const wasFinals = field(input, "wasFinals") === true;
  const losses = num(field(input, "losses"));
  const series = field(input, "series");
  const kind = str(field(input, "kind"));
  const injLine = str(field(input, "injLine"));
  let summary;
  if (wasFinals && isRecord(series)) {
    const prefix = label(deps, "finalsSeriesLabel", series);
    summary = `${prefix ? `${prefix} · ` : ""}系列赛失利出局。可回看其他对决。${injLine}`;
  } else {
    const round = field(input, "round");
    const prefix = label(deps, "careerRoundLabel", typeof round === "number" && Number.isFinite(round) ? round : 0);
    summary = `${prefix ? `${prefix} · ` : ""}${kind}失利后出局（负场 ${losses}）。可回看其他对决。${injLine}`;
  }
  return {
    title: wasFinals ? "总决赛出局" : losses >= 2 ? "两败出局" : "淘汰出局",
    summary,
    continueLabel: "回主页",
  };
}

/** A Finals series game that did not end the series. */
export function seriesGameCopy(input, deps) {
  const youWin = field(input, "youWin") === true;
  const series = field(input, "series");
  const rawGameNo = field(input, "gameNo");
  const gameNo = Number.isInteger(rawGameNo) && rawGameNo > 0 ? rawGameNo : "";
  const reward = num(field(input, "reward"));
  const gold = num(field(input, "gold"));
  const injLine = str(field(input, "injLine"));
  const nextGame = Math.max(0, num(field(series, "wins"))) + Math.max(0, num(field(series, "losses"))) + 1;
  const prefix = label(deps, "finalsSeriesLabel", isRecord(series) ? series : {});
  return {
    title: youWin ? `总决赛 G${gameNo} 拿下` : `总决赛 G${gameNo} 惜败`,
    summary:
      `${prefix ? `${prefix}。` : ""}挑战预算 +¤${reward}，预算余额 ¤${gold}。` +
      `G${nextGame} 开打前可先进市场买卖球员，调整阵容再战。${injLine}`,
    continueLabel: `备战总决赛 G${nextGame}（先进市场）`,
  };
}

/** Another game in the same group is still to be played. `nextKind` / `nextOppName` describe it ("下一场" / "？" when unknown). */
export function anotherGameCopy(input) {
  const youWin = field(input, "youWin") === true;
  const kind = str(field(input, "kind"));
  const reward = num(field(input, "reward"));
  const nextKind = str(field(input, "nextKind")) || "下一场";
  const nextOppName = str(field(input, "nextOppName")) || "？";
  const losses = num(field(input, "losses"));
  const injLine = str(field(input, "injLine"));
  return {
    title: youWin ? `${kind}过关` : `${kind}失利 · 还有机会`,
    summary: youWin
      ? `${kind}获胜（挑战预算 +¤${reward}）。组内下一场：${nextKind}（对阵 ${nextOppName}）。负场 ${losses}/2。${injLine}`
      : `${kind}失利（挑战预算 +¤${reward}）。进入 ${nextKind} 争取晋级。负场 ${losses}/2 —— 再输就出局。${injLine}`,
    continueLabel: `备战${nextKind}`,
  };
}

/** The stage is done and the next one is seeded. */
export function advanceCopy(input) {
  const youWin = field(input, "youWin") === true;
  const kind = str(field(input, "kind"));
  const reward = num(field(input, "reward"));
  const gold = num(field(input, "gold"));
  const nextLabel = str(field(input, "nextLabel"));
  const losses = num(field(input, "losses"));
  const injLine = str(field(input, "injLine"));
  return {
    title: youWin ? "晋级成功" : "惊险晋级",
    summary: `${kind}赛果已计入。挑战预算 +¤${reward}，预算余额 ¤${gold}。下一轮：${nextLabel}。负场 ${losses}/2。${injLine}`,
    continueLabel: field(input, "stageSize") === 2 ? "备战总决赛" : "备战下一轮",
  };
}
