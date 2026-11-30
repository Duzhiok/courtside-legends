// B160 C3: the rotation picture for the hero, from real data. A READ-ONLY view: it decides nothing. His role is still the one thing trust
// sets (roleForTrust); this says who stands in his way on the real roster, what the coach has actually seen of him, and what moves trust.
// No second evaluation system: every number is either a roster fact, a line from his own season log, or something trust.js already owns.
import { overall, seasonToCard } from "../data/players.js";
import { coversPosition } from "./availability.js";
import { defaultTargetOf, reallocateMinutes } from "./minutes.js";
import { ROLE_LABEL, ROLE_MINUTES, expectedGameScore, roleForTrust, tierFloor } from "./trust.js";
import { chanceLeftOf } from "./tryoutRules.js";

export const RECENT_GAMES = 5;
/** Fewer games than this and a "recent form" is a coin flip, not a trend: say nothing. */
export const MIN_RECENT = 3;
/** A real rival plays real minutes: the same bar C1 uses for a rotation player. */
export const MIN_RIVAL_MPG = 10;
export const MAX_RIVALS = 3;
/** Within this much trust of the floor of his tier and falling: say so. */
export const SLIP_NEAR = 6;

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round1 = (n) => Math.round(n * 10) / 10;

/** Teammates he actually competes with: the same or an adjacent position, real minutes, the closest position and then the most minutes first. */
export function rivalsFor(rows, hero, { limit = MAX_RIVALS, out = new Set() } = {}) {
  return (rows || [])
    .filter((r) => r && r.id !== hero.id && coversPosition(hero.pos, r.pos) && Number(r.mpg) >= MIN_RIVAL_MPG)
    .map((r) => ({ id: r.id, name: r.name, pos: r.pos, mpg: round1(Number(r.mpg)), gp: Number(r.gp) || 0, ovr: Math.round(overall(seasonToCard(r))), same: r.pos === hero.pos, out: out.has(r.id) }))
    .sort((a, b) => Number(b.same) - Number(a.same) || b.mpg - a.mpg)
    .slice(0, limit);
}

/** What his own log says about the last few games of this season. Fields from before the log kept them are skipped, never read as 0. */
export function recentOf(log, year, n = RECENT_GAMES) {
  const season = (log || []).filter((g) => g.year === year);
  const last = season.slice(-n);
  const before = season.length > last.length ? season[season.length - last.length - 1] : null;
  const gs = last.map((g) => g.gs).filter(Number.isFinite);
  const trusts = last.map((g) => g.trust).filter(Number.isFinite);
  const trustThen = Number.isFinite(before?.trust) ? before.trust : null;
  const trustNow = trusts.length ? trusts[trusts.length - 1] : null;
  return {
    games: last.length,
    minutes: last.map((g) => g.min),
    avgMin: last.length ? round1(avg(last.map((g) => g.min))) : null,
    avgTarget: last.filter((g) => Number.isFinite(g.tgt)).length === last.length && last.length ? round1(avg(last.map((g) => g.tgt))) : null,
    avgGs: gs.length >= MIN_RECENT ? round1(avg(gs)) : null,
    trustChange: trustThen != null && trustNow != null ? trustNow - trustThen : null,
  };
}

/**
 * Where tonight's minutes come from: his role's target against what the roster data gives him, the difference taken from (or handed to)
 * the men at his position who are dressed tonight. `cards` = his team's present cards (the same list the game will use).
 */
export function shiftFor(cards, card, target) {
  const r = reallocateMinutes(cards, card, target, defaultTargetOf(card));
  const top = [...r.moves].sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from)).slice(0, 3);
  return { delta: r.delta, baseline: defaultTargetOf(card), moved: r.moved, shortfall: r.shortfall, top };
}

/** The whole picture. `card` is his card for the year; `rows` the season rows of his team; `out` who is out tonight; `cards` the present cards. */
export function competitionView({ reborn, rows, year, card, out = new Set(), cards = null }) {
  const trust = Number(reborn.player.coachTrust);
  const role = roleForTrust(trust);
  const recent = recentOf(reborn.player.seasonLog, year);
  const rivals = rivalsFor(rows, { id: card.id, pos: card.pos }, { out });
  const floor = tierFloor(role);
  // A chance on him (an ask, a passed tryout, a starter trial) plays him one tier up for these games: the panel says so and aims at that tier's minutes.
  const left = chanceLeftOf(reborn);
  const chance = left > 0 && roleForTrust(trust, { vacancy: true }) !== role ? { role: roleForTrust(trust, { vacancy: true }), left } : null;
  const playRole = chance ? chance.role : role;
  const slipping = role !== "dnp" && trust - floor <= SLIP_NEAR && recent.trustChange != null && recent.trustChange < 0;
  return {
    role, trust, chance, target: ROLE_MINUTES[playRole], expectedGs: expectedGameScore(role),
    you: { pos: card.pos, ovr: Math.round(overall(card)) }, rivals, recent,
    shift: cards ? shiftFor(cards, card, ROLE_MINUTES[playRole]) : null,
    slip: slipping ? { floor, room: trust - floor, change: recent.trustChange } : null,
  };
}

const L = (zh, en, lang) => (lang === "en" ? en : zh);
const roleName = (role, lang) => ROLE_LABEL[role]?.[lang === "en" ? "en" : "zh"] || role;

/** The headline that stays visible when the panel is closed. */
export function competitionSummary(v, lang = "zh") {
  const parts = [
    `${L("轮换", "Rotation", lang)}: ${roleName(v.role, lang)}${v.chance ? L(` → ${roleName(v.chance.role, lang)}（机会，还剩 ${v.chance.left} 场）`, ` → ${roleName(v.chance.role, lang)} (a chance, ${v.chance.left} game${v.chance.left === 1 ? "" : "s"} left)`, lang) : ""}`,
    `${L("目标约 ", "target about ", lang)}${v.target}${L(" 分钟", " min", lang)}`,
  ];
  if (v.recent.games >= MIN_RECENT) parts.push(`${L(`近 ${v.recent.games} 场平均 `, `last ${v.recent.games} avg `, lang)}${v.recent.avgMin}${L(" 分钟", " min", lang)}`);
  return parts.join(" · ");
}

/** The coach's reading, one line per fact it can back with a number. Nothing here is a promise. */
export function competitionNotes(v, lang = "zh") {
  // His role, his trust and the next step are already the header of the page, right above: not said twice here.
  const notes = [];
  const r = v.rivals[0];
  if (r) {
    const diff = v.you.ovr - r.ovr;
    const gap = diff === 0 ? ["和他相同", "the same as his"] : diff > 0 ? [`高 ${diff}`, `${diff} higher`] : [`低 ${-diff}`, `${-diff} lower`];
    notes.push(L(
      `你${r.same ? "这个位置" : "相邻位置"}上最常上场的是 ${r.name}（${r.pos}，OVR ${r.ovr}，场均 ${r.mpg} 分钟）${r.out ? "，今晚缺阵" : ""}；你的 OVR ${v.you.ovr}，${gap[0]}。`,
      `The most-used man at ${r.same ? "your position" : "a neighbouring position"} is ${r.name} (${r.pos}, OVR ${r.ovr}, ${r.mpg} min a game${r.out ? ", out tonight" : ""}); your OVR is ${v.you.ovr}, ${gap[1]}.`, lang));
  } else {
    notes.push(L(`队里没有和你位置相近、场均 ${MIN_RIVAL_MPG} 分钟以上的人。`, `Nobody near your position plays ${MIN_RIVAL_MPG}+ minutes a game on this team.`, lang));
  }
  const sh = v.shift;
  if (sh && sh.delta > 0 && sh.moved > 0) {
    const names = sh.top.map((m) => `${m.name}（${m.to - m.from}）`).join("、");
    const namesEn = sh.top.map((m) => `${m.name} (${m.to - m.from})`).join(", ");
    notes.push(L(`你的目标比名册给你的 ${sh.baseline} 分钟多 ${sh.delta}，其中 ${sh.moved} 分钟从你位置上今晚上场的队友那里出：${names}。`,
      `Your target is ${sh.delta} above the ${sh.baseline} minutes the roster gives you; ${sh.moved} of them come out of the men at your position who are dressed tonight: ${namesEn}.`, lang));
  }
  const re = v.recent;
  if (re.games >= MIN_RECENT) {
    notes.push(L(
      `近 ${re.games} 场你上场 ${re.minutes.join("、")} 分钟，平均 ${re.avgMin}${re.avgTarget != null ? `（那几场的目标平均 ${re.avgTarget}）` : ""}。`,
      `Over the last ${re.games} games you played ${re.minutes.join(", ")} minutes, ${re.avgMin} on average${re.avgTarget != null ? ` (the target for them averaged ${re.avgTarget})` : ""}.`, lang));
  }
  if (re.avgGs != null) {
    const d = round1(re.avgGs - v.expectedGs);
    notes.push(L(
      `这几场平均表现 ${re.avgGs}，「${roleName(v.role, lang)}」的预期是 ${v.expectedGs}：${d >= 0 ? `高出 ${d}` : `低了 ${-d}`}${re.trustChange != null ? `；信任 ${re.trustChange >= 0 ? "+" : ""}${re.trustChange}` : ""}。`,
      `Your average line was ${re.avgGs} against ${v.expectedGs} expected at "${roleName(v.role, lang)}": ${d >= 0 ? `${d} above` : `${-d} below`}${re.trustChange != null ? `; trust ${re.trustChange >= 0 ? "+" : ""}${re.trustChange}` : ""}.`, lang));
  }
  if (v.slip) {
    notes.push(L(
      `提醒：信任离「${roleName(v.role, lang)}」的底线只剩 ${v.slip.room}，而近几场在掉（${v.slip.change}）。再这样下去会掉一档。`,
      `Careful: you are ${v.slip.room} trust above the floor of "${roleName(v.role, lang)}" and it has been falling (${v.slip.change}). More of this and you drop a step.`, lang));
  }
  notes.push(L(
    "教练按信任定你的角色和分钟，不是逐个比较能力；但分钟是真实的：你多出来的从你位置上的队友那里出，缺阵的人不算。信任来自训练、表现和关键回合，涨了能升档，掉了也会降档，没有永久的位置。",
    "The coach sets your role and minutes by trust, not by comparing abilities; but the minutes are real: what you gain comes out of the men at your position, and a man who is out does not pay. Trust comes from training, performance and big moments. It can lift you a step and it can drop you; no spot is permanent.", lang));
  return notes;
}
