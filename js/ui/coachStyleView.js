/**
 * Coach style, in the player's terms (B213): what a coach is like to play for, read from the data the engine already uses (data/coachStyle.js), each fact tagged
 * with where it comes from. It is a description of STYLE, never of strength: a personality changes who plays how long and how fast, a coach's ability is his buffs,
 * and the 1500-game fit measurements (docs/implementation/coach-personality-design.md) found no squad where a personality wins. So nothing here says a coach "suits"
 * a kind of roster, and there is no score and no ranking.
 *
 *   measured       a real team-season of his: the first man's minutes and how many played 10+ (roster.json), with the league's figure beside it
 *   measured+style the same, with a designed offset for the style his teams were known for
 *   inferred       from his style line, no data behind it (most of what is below)
 *   designed       chosen for the game (defense aggression)
 *   tactics        his pace, derived from the pace of the tactics he owns
 * A coach with no profile, or a neutral one, reads "no strong lean".
 */
import { esc } from "../core/html.js";
import { STYLE_ENTRIES, coachStyleFor, provenance } from "../data/coachStyle.js";

const pick = (lang, zh, en) => (lang === "en" ? en : zh);
export const LEAN = 15; // a dial this far from 50 is a lean worth saying; the rest is "about like everyone else"

/** Each trait: which dial, the wording at each end, and where the fact comes from. */
export const TRAITS = [
  { key: "coreLoad", high: ["主力打得多", "leans on his stars"], low: ["分钟分散", "spreads the minutes"] },
  { key: "depth", high: ["轮换深", "deep rotation"], low: ["轮换短", "short rotation"] },
  { key: "tempoLean", high: ["节奏偏快", "plays fast"], low: ["节奏偏慢", "plays slow"] },
  { key: "defenseAggression", high: ["防守激进（多包夹）", "aggressive defence (doubles)"], low: ["防守保守", "conservative defence"] },
  { key: "fatigueTolerance", high: ["球员累了也不轻易换下", "keeps tired men in"], low: ["爱让主力休息", "rests his starters early"] },
  { key: "rookieTrust", high: ["敢用新秀", "trusts rookies"], low: ["不爱用新秀", "keeps rookies on the bench"] },
];
const MAX_TRAITS = 5;

/** Where one trait comes from, as the tag a player reads. */
export const SOURCE = {
  measured: ["历史实测", "measured"],
  "measured+style": ["历史实测+设计", "measured + designed"],
  inferred: ["推断", "inferred"],
  designed: ["设计", "designed"],
  tactics: ["由专属战术推出", "from his tactics"],
};
export const sourceOf = (id, key) => (key === "tempoLean" ? "tactics" : key === "defenseAggression" ? "designed" : provenance(id, key) || "inferred");

/**
 * The facts for one coach: `null` when he has no lean worth saying, else
 * `{ history: { season, team, top1Mpg, leagueTop1Mpg, deepMen, leagueDeepMen } | null, traits: [{ key, level, source }] }`, the strongest leans first.
 */
export function styleFacts(coach) {
  const profile = coachStyleFor(coach);
  if (!profile) return null;
  const traits = TRAITS
    .map((t) => ({ key: t.key, level: profile[t.key] >= 50 ? "high" : "low", away: Math.abs(profile[t.key] - 50) }))
    .filter((t) => t.away >= LEAN)
    .sort((a, b) => b.away - a.away)
    .slice(0, MAX_TRAITS)
    .map(({ key, level }) => ({ key, level, source: sourceOf(coach.id, key) }));
  const history = STYLE_ENTRIES.get(coach.id)?.measured || null;
  return traits.length || history ? { history, traits } : null;
}

const one = (n) => Number(n).toFixed(1);

/** The block a coach card shows. Always present, so a card never silently lacks the line: a coach without a lean says so. */
export function coachStyleHtml(coach, lang = "zh") {
  const facts = styleFacts(coach);
  if (!facts) return `<div class="coach-style" data-coach-style><span class="coach-style-none">${esc(pick(lang, "风格：没有明显倾向，按常规用人", "Style: no strong lean, rotates by the book"))}</span></div>`;
  const h = facts.history;
  const history = h
    ? `<div class="coach-style-history tiny">${esc(pick(lang,
      `${h.season} ${h.team} 实测：第一核心场均 ${one(h.top1Mpg)} 分钟（联盟 ${one(h.leagueTop1Mpg)}），${h.deepMen} 人打满 10 分钟（联盟 ${one(h.leagueDeepMen)}）`,
      `${h.season} ${h.team}, measured: first man ${one(h.top1Mpg)} min a game (league ${one(h.leagueTop1Mpg)}), ${h.deepMen} men at 10+ (league ${one(h.leagueDeepMen)})`))}</div>`
    : "";
  const chips = facts.traits.map((t) => {
    const def = TRAITS.find((x) => x.key === t.key);
    const [zh, en] = def[t.level];
    const [szh, sen] = SOURCE[t.source];
    return `<span class="coach-style-chip" data-trait="${t.key}" data-source="${t.source}">${esc(pick(lang, zh, en))}<i>${esc(pick(lang, szh, sen))}</i></span>`;
  }).join("");
  const none = chips ? "" : `<span class="coach-style-none">${esc(pick(lang, "没有明显倾向，按常规用人", "no strong lean, rotates by the book"))}</span>`;
  const note = pick(lang, "风格只改变用人和节奏，不代表强弱。", "Style changes who plays and how fast, not how strong the team is.");
  return `<div class="coach-style" data-coach-style>${history}<div class="coach-style-chips">${chips}${none}</div><small class="coach-style-note">${esc(note)}</small></div>`;
}
