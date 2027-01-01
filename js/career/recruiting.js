/**
 * B400-R1: the rules of a manager's private bond with a man on another club -- pure, no season, no DOM.
 *
 * A bond is not a score you click up and not a bonus on a signing: it is a list of REAL meetings, `{year, source}`, and it decides what the manager
 * is allowed to KNOW about the man. One meeting of one source counts once per season, so the only way to a deeper bond is more seasons, or more kinds of
 * meeting. (Today one source exists, "faced": his club really played yours. New sources add a weight here and an event in careerRecruiting.js.)
 */
import { NEED_IDS } from "../engine/playerNeeds.js";

export const RECRUIT = Object.freeze({
  /** Men on the watch-list at once: a short list is a list you look at (first value, not measured). */
  maxWatch: 8,
  /**
   * What one meeting is worth, by source. A source that is not here is worth nothing and is never counted. `interview` and `workout` are a prospect you sat
   * down with or worked out before the draft (js/modes/careerInterview.js, careerWorkout.js): once per season each, like "faced", so the bond is never farmed
   * and only a season or a different kind of meeting deepens it. It is kept under his stable id, so it is there when he is in the league.
   */
  sourceWeight: Object.freeze({ faced: 1, chat: 1, interview: 1, workout: 1 }),
  /** The points each bond level starts at: stranger, acquaintance, familiar, trusted, partner. */
  levelAt: Object.freeze([0, 1, 2, 4, 7]),
});

export const LEVEL_IDS = Object.freeze(["stranger", "acquaintance", "familiar", "trusted", "partner"]);

const isEvent = (event) => Boolean(event) && typeof event === "object" && !Array.isArray(event);

/** The meetings that count: each (year, source) once, and only for a source the rules know. */
export function countedMeetings(events) {
  const seen = new Set();
  const counted = [];
  for (const event of Array.isArray(events) ? events : []) {
    if (!isEvent(event) || !Object.hasOwn(RECRUIT.sourceWeight, event.source) || !Number.isFinite(Number(event.year))) continue;
    // "faced" is once per season; a chat is once per chat (its id is the night and the man), so two chats in a season both count.
    const key = `${Number(event.year)}|${event.source}|${event.source === "chat" ? String(event.id ?? "") : ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    counted.push({ year: Number(event.year), source: event.source, ...(event.source === "chat" ? { id: String(event.id ?? "") } : {}) });
  }
  return counted;
}

export const pointsOf = (events) => countedMeetings(events).reduce((sum, event) => sum + RECRUIT.sourceWeight[event.source], 0);

/** The bond level (0..4) these meetings reach. */
export function levelOf(events) {
  const points = pointsOf(events);
  let level = 0;
  RECRUIT.levelAt.forEach((from, index) => { if (points >= from) level = index; });
  return level;
}

/** What the manager knows of his wants: what the bond lets him read (knownNeeds) plus what the man himself said in a chat (`told`, ids only). */
export function knownNeedsFor(focus, level, told) {
  const said = (Array.isArray(told) ? told : []).filter((id) => NEED_IDS.includes(id));
  return [...new Set([...knownNeeds(focus, level), ...said])];
}

/**
 * What he has let the manager learn about what he wants: nothing as a stranger, his single most striking want once met, all of what stands out about
 * him once familiar. `focus` is playerNeeds().focus, already the game's own reading; this only decides how much of it is yours to see.
 */
export function knownNeeds(focus, level) {
  const needs = (Array.isArray(focus) ? focus : []).filter((id) => NEED_IDS.includes(id));
  if (level >= 2) return needs;
  if (level >= 1) return needs.slice(0, 1);
  return [];
}
