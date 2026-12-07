/**
 * Reborn game report: what the hero's team actually ran tonight, counted by the engine (engine/tally.js): the pace, the offence it ran most, the doubles it sent.
 * It is the one place a coach's habits show in a game the player watched from inside one man's role. No claim about strength.
 * It also says the first man's minutes and how many men played 10+ (the box score's, once the report carries them). `[]` for a report saved before it was counted, or one with no possessions.
 */
import { sharesOf } from "../../engine/tally.js";
import { styleLine } from "../styleLine.js";
import { esc } from "../../core/html.js";

/** The fold's title: "Coach report", and whose when the report knows the coach (a report saved before that, or a coachless side, says only the first). */
export function teamStyleTitle(team, lang = "zh") {
  const base = lang === "en" ? "Coach report" : "教练战报";
  const name = team?.coach?.[lang === "en" ? "en" : "zh"];
  return name ? `${base} · ${esc(name)}` : base;
}

export function describeTeamStyle(team, lang = "zh") {
  if (!team || !(team.poss > 0)) return [];
  const line = styleLine({ pace: team.poss, doubles: team.doubles || 0, tactics: sharesOf(team.tactics), core: team.core, deep: team.deep }, { lang, perGame: false });
  return [esc(`${lang === "en" ? "How the team played: " : "球队今晚的打法："}${line}`)];
}
