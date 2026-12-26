// B160 C4a: "earn your way back". Shown above the game entry once he has gone three games without enough court time to be judged (and
// while a passed tryout's extra games are still to come). It says plainly where he stands, what the weekly tryout asks of a player like
// him, and what passing and failing do. It never promises a spot.
import { esc } from "../../core/html.js";
import { ROLE_LABEL, roleForTrust } from "../../reborn/trust.js";
import { STREAK_NEEDED, TRYOUT_BOOST_GAMES, TRYOUT_TRUST, GOALS_NEEDED, TRYOUT_GOALS, evaluateTryout, tryoutBlocker, tryoutBoostLeft, tryoutOffered, tryoutTrust, tryoutType, unplayedEpisodes, unplayedStreak } from "../../reborn/tryoutRules.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);
const TYPE_LABEL = { scorer: ["进攻型", "scoring"], playmaker: ["组织型", "playmaking"], defender: ["防守型", "defensive"], big: ["内线型", "big-man"] };
for (const label of Object.values(TYPE_LABEL)) Object.freeze(label);
Object.freeze(TYPE_LABEL);

// B441 corrupt-input guards: valid input renders byte-identically; corrupt
// input falls back to the existing no-card shape and never fabricates a
// streak, a tryout result, trust, or a boost. The rule helpers in
// tryoutRules.js coerce (Number(boostLeft), string minutes compare as
// unplayed), so this view hands them a sanitized copy of just the fields
// they read instead of the raw save objects.
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const read = (o, k) => { try { return o?.[k]; } catch { return undefined; } };
const finite = (v) => typeof v === "number" && Number.isFinite(v);
const JUDGED = { min: 999 }; // a corrupt log line breaks a cold-bench run; it is never counted as unplayed

function cleanLog(log) {
  if (!Array.isArray(log)) return [];
  try {
    return log.slice(-10000).map((entry) => {
      if (!isRecord(entry)) return JUDGED;
      const min = read(entry, "min");
      if (min === undefined) return {}; // legacy line with no minutes reads as unplayed, as before
      return finite(min) && min >= 0 ? { min } : JUDGED;
    });
  } catch { return []; }
}

const cleanWeek = (w) => (isRecord(w) ? { year: read(w, "year"), week: read(w, "week") } : undefined);

function cleanReport(report) {
  if (report === null || report === undefined) return null;
  if (!isRecord(report)) return undefined; // corrupt report: no card, never a fabricated result
  const passed = read(report, "passed");
  const line = read(report, "line");
  const goals = read(report, "goals");
  if (typeof passed !== "boolean" || !isRecord(line) || !Array.isArray(goals)) return undefined;
  const cleanLine = {};
  for (const k of ["min", "pts", "reb", "ast", "stl", "blk", "tov", "pf"]) {
    const v = read(line, k);
    if (!finite(v)) return undefined;
    cleanLine[k] = v;
  }
  let cleanGoals;
  try {
    cleanGoals = goals.slice(0, 100)
      .filter((x) => isRecord(x) && typeof read(x, "zh") === "string" && typeof read(x, "en") === "string")
      .map((x) => ({ zh: read(x, "zh"), en: read(x, "en"), met: read(x, "met") === true ? true : read(x, "met") === false ? false : null }));
  } catch { return undefined; }
  const type = read(report, "type");
  const trustBefore = read(report, "trustBefore");
  const trustAfter = read(report, "trustAfter");
  const bothTrust = finite(trustBefore) && finite(trustAfter);
  return {
    type: typeof type === "string" && Object.hasOwn(TYPE_LABEL, type) ? type : null,
    passed, line: cleanLine, goals: cleanGoals,
    trustBefore: bothTrust ? trustBefore : null, trustAfter: bothTrust ? trustAfter : null,
  };
}

const lineText = (l, lang) => L(
  `${l.min} 分钟 · ${l.pts} 分 ${l.reb} 板 ${l.ast} 助 ${l.stl} 断 ${l.blk} 帽 ${l.tov} 失误 ${l.pf} 犯规`,
  `${l.min} min · ${l.pts} pts ${l.reb} reb ${l.ast} ast ${l.stl} stl ${l.blk} blk ${l.tov} tov ${l.pf} pf`, lang);

/** `report` = this session's tryout report for the current week (or null). */
export function recoveryHtml(opts = {}) {
  if (!isRecord(opts)) return "";
  const reborn = read(opts, "reborn");
  const card = read(opts, "card");
  const year = read(opts, "year");
  const week = read(opts, "week");
  const lang = read(opts, "lang") ?? "zh";
  const report = cleanReport(read(opts, "report"));
  if (!isRecord(reborn) || !isRecord(card) || report === undefined) return "";
  const player = read(reborn, "player");
  if (!isRecord(player)) return "";
  const seasonLog = cleanLog(read(player, "seasonLog"));
  const trustValue = read(player, "coachTrust");
  const trust = finite(trustValue) ? trustValue : 0;
  const tryout = read(player, "tryout");
  const boostValue = isRecord(tryout) ? read(tryout, "boostLeft") : undefined;
  const ask = read(player, "ask");
  const safeReborn = { player: {
    seasonLog, coachTrust: trust,
    ask: isRecord(ask) ? { tryoutWeek: cleanWeek(read(ask, "tryoutWeek")) } : undefined,
    tryout: isRecord(tryout)
      ? { year: read(tryout, "year"), week: read(tryout, "week"), boostLeft: Number.isInteger(boostValue) && boostValue > 0 ? boostValue : 0 }
      : undefined,
  } };
  const safeCard = { pos: typeof read(card, "pos") === "string" ? card.pos : undefined };
  for (const k of ["scoring", "three", "mid", "paint", "pass", "handle", "defense", "perimDef", "interiorDef", "steal", "block"]) {
    const v = read(card, k);
    safeCard[k] = finite(v) ? v : 0;
  }
  const streak = unplayedStreak(seasonLog);
  const boost = tryoutBoostLeft(safeReborn);
  const offered = tryoutOffered(safeReborn, year, week);
  if (streak < STREAK_NEEDED && !boost && !report && !offered) return "";
  const role = ROLE_LABEL[roleForTrust(trust)];
  const type = report?.type || tryoutType(safeCard);
  const typeLabel = TYPE_LABEL[type] || TYPE_LABEL.scorer;
  const blocker = tryoutBlocker(safeReborn, { year, week });
  const goals = report ? report.goals : evaluateTryout(type, { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, fgm: 0, fga: 0, gs: 0 }).goals.map((x) => ({ ...x, met: null }));
  const goalItems = goals.map((x) => `<li${x.met === true ? ' class="met"' : ""}>${x.met === true ? "✓ " : x.met === false ? "✗ " : "· "}${esc(L(x.zh, x.en, lang))}</li>`).join("");
  // B221: what must stay in view (the one-line state, the tryout button, its result) and what can fold (the long reading).
  const head = []; // the tryout's boost, under the summary
  const detail = []; // the long reading: folds
  const tail = []; // the tryout button, the note that it is taken, and its result: never folded
  if (streak >= STREAK_NEEDED) {
    const open = !report && !blocker; // the closing line points at a tryout that is still to be taken
    detail.push(`<p data-testid="recovery-coach">${esc(L(
      `教练评价：你已经连续 ${streak} 场上场不足 3 分钟，没法评价你。你现在的信任是 ${trust}，教练给你的位置是「${role.zh}」。${open ? "不是被放弃：下面的试训就是让他看你一眼的机会。" : "不是被放弃，只是还没有能评价你的比赛。"}`,
      `The coach's view: ${streak} games in a row under 3 minutes, so there is nothing to judge you on. Your trust is ${trust}, and the coach has you down as "${role.en}". ${open ? "You are not written off: the tryout below is how you get seen." : "You are not written off; there just has not been a game to judge you on."}`, lang))}</p>`);
  }
  if (offered && streak < STREAK_NEEDED && !report) {
    detail.push(`<p data-testid="recovery-coach">${esc(L(
      `教练的安排：你问过他，他要先在本周的试训里看你打。不用等到被冷落才有这个机会，这是给你的考核。`,
      `The coach's arrangement: you asked, and he wants to see you in this week's tryout first. You do not have to be out of the rotation for it; it is your test.`, lang))}</p>`);
  }
  if (boost && !report?.passed) {
    head.push(`<p data-testid="recovery-boost">${esc(L(
      `试训通过的机会：接下来 ${boost} 场你会提升一档出场；信任仍按你真实的档位评价，打得好才会真的升档。`,
      `From the tryout you passed: your next ${boost} game${boost === 1 ? "" : "s"} are played one tier up; trust is still judged at your real tier, so only a good game moves you for good.`, lang))}</p>`);
  }
  if (!report && !blocker) {
    detail.push(`<p>${esc(L(
      `本周试训（队内对抗赛，你首发约 28 分钟）。你是${typeLabel[0]}球员，所以考核你的是这几项，达成其中 ${GOALS_NEEDED} 项即通过：`,
      `This week's tryout (an intra-squad game, you start for about 28 minutes). You are a ${typeLabel[1]} player, so you are judged on these; meet ${GOALS_NEEDED} of them to pass:`, lang))}</p><ul class="reborn-tryout-goals" data-testid="recovery-goals">${goalItems}</ul>`);
    detail.push(`<p><small>${esc(L(
      `通过：${tryoutTrust(safeReborn) ? `信任 +${TRYOUT_TRUST}，` : ""}接下来 ${TRYOUT_BOOST_GAMES} 场提升一档出场${tryoutTrust(safeReborn) ? "" : "（你现在有比赛可打，所以这次没有信任奖励：信任来自训练和比赛）"}。没通过：什么都不会扣，下周可以再来。试训不计入正式数据、奖项或荣誉，也不保证任何上场时间。`,
      `Pass: ${tryoutTrust(safeReborn) ? `trust +${TRYOUT_TRUST} and ` : ""}your next ${TRYOUT_BOOST_GAMES} games one tier up${tryoutTrust(safeReborn) ? "" : " (no trust reward this time: you are playing, and trust comes from training and games)"}. Fail: nothing is taken and you can try again next week. A tryout counts for no stats, awards or honours, and promises no minutes.`, lang))}</small></p>`);
    tail.push(`<button type="button" class="btn primary" data-tryout="1" data-testid="tryout-btn">${esc(L("参加本周试训", "Take this week's tryout", lang))}</button>`);
  } else if (blocker === "used" && !report) {
    tail.push(`<p><small>${esc(L("本周的试训已经参加过，下周再来。每周训练和上场表现同样能涨信任。", "You have already taken this week's tryout; come back next week. Weekly training and any minutes you play move trust too.", lang))}</small></p>`);
  }
  if (report) {
    tail.push(`<p data-testid="recovery-result"><b>${esc(report.passed ? L("试训通过", "Tryout passed", lang) : L("试训没通过", "Tryout not passed", lang))}</b> · ${esc(lineText(report.line, lang))}</p>`
      + `<ul class="reborn-tryout-goals">${goalItems}</ul>`
      + `<p><small>${esc(report.passed
        ? L(`${report.trustAfter > report.trustBefore ? `信任 ${report.trustBefore} → ${report.trustAfter}，` : ""}接下来 ${TRYOUT_BOOST_GAMES} 场提升一档出场。`, `${report.trustAfter > report.trustBefore ? `Trust ${report.trustBefore} → ${report.trustAfter}; y` : "Y"}our next ${TRYOUT_BOOST_GAMES} games are one tier up.`, lang)
        : L("没有任何惩罚。下周还能再来，期间照常训练。", "Nothing is taken. You can try again next week; keep training meanwhile.", lang))}</small></p>`);
  }
  // The one-line state: where he stands and whether this week's tryout is still open. The button below it is never folded.
  const canTryout = !report && !blocker;
  const summary = streak >= STREAK_NEEDED
    ? L(`连续 ${streak} 场上场不足 3 分钟 · 信任 ${trust}（${role.zh}）${canTryout ? " · 本周试训可以参加" : blocker === "used" && !report ? " · 本周试训已参加，下周再来" : ""}`,
      `${streak} games in a row under 3 minutes · trust ${trust} (${role.en})${canTryout ? " · this week's tryout is open" : blocker === "used" && !report ? " · this week's tryout is taken, back next week" : ""}`, lang)
    : offered && !report ? L("教练想先在本周的试训里看你打", "The coach wants to see you in this week's tryout first", lang) : "";
  // The first cold-bench stretch opens in full; a later one shows the summary (the same words, one tap away). A tryout result or the coach's own arrangement opens it too.
  const expanded = !!report || (offered && streak < STREAK_NEEDED) || unplayedEpisodes(seasonLog) <= 1;
  const more = detail.length
    ? `<details data-testid="recovery-more"${expanded ? " open" : ""}><summary>${esc(L("为什么，以及考核什么", "Why, and what it asks", lang))}</summary>${detail.join("")}</details>`
    : "";
  return `<section class="reborn-recovery" data-testid="recovery"><h3>${esc(L("重新争取轮换", "Earn your way back", lang))}</h3>${summary ? `<p data-testid="recovery-summary">${esc(summary)}</p>` : ""}${head.join("")}${more}${tail.join("")}</section>`;
}

/** The goals for a type, as used by the panel (exported for tests and the browser check). */
export const goalsOf = (type) => (typeof type === "string" && Object.hasOwn(TRYOUT_GOALS, type) ? TRYOUT_GOALS[type] : TRYOUT_GOALS.scorer);
