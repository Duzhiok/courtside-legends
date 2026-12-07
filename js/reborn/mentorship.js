/**
 * #7 师徒 / 传奇传承 — first playable slice (?exp=mentor), owner-approved 2026-12-02 (P1, APPROVED WITH DECISIONS).
 *
 * What this slice is: a same-team veteran can be the hero's mentor (one at a time, picked or changed only in the
 * offseason), and the mentor can teach the hero a signature — through the EXISTING weekly study slot, at the
 * EXISTING study cost, with the study gates unchanged. The mentor never lowers a threshold and never adds a growth
 * multiplier: Q1 keeps the fixed 15% offseason boost unwired (the `mentor: 0.15` slot in development.js stays
 * dead), Q5 keeps legend mentors for Academy, Q7 keeps the skill-tree fragment-free node path unwired.
 *
 * Mentor eligibility (Q3, owner ruling): NEVER card age — 99% of cards carry the default age 26, so the league's
 * age >= 27 bar finds nobody. A mentor qualifies on four verifiable conditions:
 *   1. real career length, derived from history season records (distinct seasons with a roster row, up to now);
 *   2. specialty ability + IQ (iq >= 72, and elite — >= 78 — in an attribute of a skill family he owns);
 *   3. skills already owned (at least one signature to teach from);
 *   4. fit with the hero's development direction (owns a skill in a family the hero is developing: his training
 *      focus, a rule he could study, or a skill he already has; a hero with no direction yet fits any veteran).
 *
 * The mentorship record lives on the run (`reborn.player.mentorship`); an old save without one reads as no mentor.
 * The account's relationship ledger gets an idempotent copy with source tag `reborn-mentor` (Q8, shared with
 * Academy) via mirrorMentorshipToAccount — the run is the truth, the account follows. Strength starts at 50 and
 * moves only from the real shared-activity counts the teamplay ledger already tracks (Q6); with no teamplay
 * record it stays 50. When the mentor leaves the team, teaching PAUSES but the history stays — in the run's
 * record and in the ledger, never deleted (owner ruling).
 *
 * Pure functions: inputs are never mutated. The experiment flag is read by the view, never here.
 */
import { EPIPHANY_RULES } from "../data/epiphany.js";
import { overall } from "../data/players.js";
import { studyableRules } from "../career/player/signatureAwakening.js";
import { shelfOf } from "./skillTree.js";
import { fragmentLedger } from "./fragments.js";
import { STUDY_COST } from "./study.js";
import { focusAttributes } from "./training.js";
import { teamplayOf } from "./teamplay.js";
import { addRelationship, adjustRelationship, personById, recordPerson } from "../career/careerRelationships.js";
import { selfPersonId } from "./rivalry.js";

/** A veteran: at least this many real seasons on record. */
export const MENTOR_MIN_CAREER_SEASONS = 5;
/** The league bar's IQ half, kept: a mentor has to be a smart player. */
export const MENTOR_MIN_IQ = 72;
/** Elite in his own specialty: the best attribute of a family he owns a skill in. */
export const MENTOR_MIN_SPECIALTY = 78;
/** A mentorship starts at the same neutral strength as every other relationship the ledger records. */
export const MENTORSHIP_START_STRENGTH = 50;
/** Source tag on the ledger record, shared with Academy (Q8). */
export const MENTORSHIP_SOURCE = "reborn-mentor";

/** The attributes a specialisation trains, per awakening family (same map as fragments.js SPECIALTY_ATTRIBUTES). */
const FAMILY_ATTRIBUTES = Object.freeze({
  playmaker: Object.freeze(["pass", "iq"]),
  shooter: Object.freeze(["three"]),
  scorer: Object.freeze(["mid", "scoring"]),
  finisher: Object.freeze(["paint", "strength"]),
  rebounder: Object.freeze(["rebound", "strength"]),
  rim: Object.freeze(["block", "defense"]),
  thief: Object.freeze(["steal", "defense"]),
});

const skillFamily = (skillId) => EPIPHANY_RULES.find((rule) => rule.skills.includes(skillId))?.id || null;
const skillIdsOf = (card) => [...new Set(card?.skills || [])];
const familyAttrs = (family) => FAMILY_ATTRIBUTES[family] || [];

/**
 * Real career length: distinct seasons with a roster row for `bref`, up to and including `year`. The rows are the
 * history season records — a 1997 Stockton has 13, a rookie has 1 — so this works where card age (default 26 for
 * 99% of players) cannot. A player with no rows reads as 0 seasons, never as a veteran.
 */
export function careerSeasons(players, bref, year) {
  if (!bref || !Number.isInteger(year)) return 0;
  const seen = new Set();
  for (const r of players || []) {
    if (r?.bref === bref && Number.isInteger(r.season) && r.season <= year) seen.add(r.season);
  }
  return seen.size;
}

/**
 * The hero's development direction, as skill families: his training focus (shooting/playmaking/defense, through
 * the focus's own attributes), the families of the rules he could study, and the families of the skills he
 * already owns. Empty when he has no direction yet — a directionless hero fits any veteran (see below).
 */
export function directionFamilies(reborn, card) {
  const families = new Set();
  const attrToFamily = {};
  for (const [family, attrs] of Object.entries(FAMILY_ATTRIBUTES)) {
    for (const a of attrs) (attrToFamily[a] = attrToFamily[a] || []).push(family);
  }
  for (const attr of focusAttributes(reborn?.player?.training?.focus || "")) {
    for (const f of attrToFamily[attr] || []) families.add(f);
  }
  for (const rule of studyableRules(reborn?.player?.awakening, card, { shelved: shelfOf(reborn) })) {
    const f = skillFamily(rule.skillId);
    if (f) families.add(f);
  }
  for (const skillId of skillIdsOf(card)) {
    const f = skillFamily(skillId);
    if (f) families.add(f);
  }
  return [...families];
}

/**
 * Whether `candidate` (a teammate's card) can mentor `heroCard`. Card age is NEVER read: a default-age-26
 * veteran with a long real career qualifies, an 18-year-old with 12 real seasons qualifies, a 40-year-old with
 * one season does not. `ctx` carries what the caller derived: { careerSeasons, direction }.
 */
export function mentorQualifies(candidate, heroCard, { careerSeasons: seasons = 0, direction = [] } = {}) {
  if (!candidate || !heroCard || candidate.bref === heroCard.bref) return false;
  if (seasons < MENTOR_MIN_CAREER_SEASONS) return false;
  if (Number(candidate.iq || 0) < MENTOR_MIN_IQ) return false;
  const owned = skillIdsOf(candidate);
  if (!owned.length) return false;
  // Specialty: elite in an attribute of a family he owns a skill in.
  const specialty = Math.max(0, ...owned.flatMap((s) => familyAttrs(skillFamily(s)).map((a) => Number(candidate[a]) || 0)));
  if (specialty < MENTOR_MIN_SPECIALTY) return false;
  // Fit: he owns a skill in a family the hero is developing. No direction yet = any veteran fits. A skill
  // outside the epiphany families (e.g. lockdown) carries no direction signal, so it never counts against fit.
  if (direction.length) {
    const fit = owned.some((s) => {
      const f = skillFamily(s);
      return f === null || direction.includes(f);
    });
    if (!fit) return false;
  }
  return true;
}

/**
 * The eligible mentors on this team, best teacher first: most teachable skills, then the league's iq + overall
 * ranking, then bref for a stable order. `mates` are the team's cards for the season, `players` the history rows,
 * `year` the season the mentorship would start in. Each entry: { card, careerSeasons, teachable: [skillId] }.
 */
export function mentorCandidates({ reborn, card, mates = [], players = [], year } = {}) {
  if (!reborn || !card || !Number.isInteger(year)) return [];
  const direction = directionFamilies(reborn, card);
  const list = [];
  for (const mate of mates) {
    if (!mate || mate.bref === card.bref) continue;
    const seasons = careerSeasons(players, mate.bref, year);
    if (!mentorQualifies(mate, card, { careerSeasons: seasons, direction })) continue;
    list.push({ card: mate, careerSeasons: seasons, teachable: teachableSkills(reborn, card, mate) });
  }
  const rank = (c) => Number(c.card.iq || 0) + overall(c.card);
  return list.sort((a, b) => b.teachable.length - a.teachable.length || rank(b) - rank(a) || a.card.bref.localeCompare(b.card.bref));
}

/** The skills the mentor can teach the hero right now: the mentor's signatures ∩ the hero's studyable rules. */
export function teachableSkills(reborn, card, mentorCard) {
  if (!mentorCard) return [];
  const studyable = new Set(studyableRules(reborn?.player?.awakening, card, { shelved: shelfOf(reborn) }).map((r) => r.skillId));
  return skillIdsOf(mentorCard).filter((s) => studyable.has(s));
}

// ------------------------------------------------------------ the run record

/** The mentorship record on a run, or null: an old save without one reads as no mentor. */
export function mentorshipRecord(reborn) {
  const m = reborn?.player?.mentorship;
  if (!m || typeof m !== "object" || typeof m.mentorBref !== "string" || !m.mentorBref) return null;
  return {
    mentorBref: m.mentorBref,
    name: typeof m.name === "string" ? m.name : m.mentorBref,
    ...(typeof m.nameEn === "string" ? { nameEn: m.nameEn } : {}),
    sinceYear: Number.isInteger(m.sinceYear) ? m.sinceYear : null,
    history: Array.isArray(m.history) ? m.history : [],
  };
}

/** The current mentor's bref, or null. */
export function currentMentorBref(reborn) {
  return mentorshipRecord(reborn)?.mentorBref || null;
}

/**
 * The mentor's standing against this season's team: { mentorBref, mentorCard, paused }. Paused when the mentor
 * is no longer on the roster — teaching stops, the record and its history stay (never deleted).
 */
export function mentorStatus(reborn, { mates = [] } = {}) {
  const record = mentorshipRecord(reborn);
  if (!record) return { mentorBref: null, mentorCard: null, paused: false };
  const mentorCard = mates.find((c) => c?.bref === record.mentorBref) || null;
  return { mentorBref: record.mentorBref, mentorCard, paused: !mentorCard };
}

/** The next-season team: a pending transfer's destination, else the team he is on. */
export function nextTeamId(reborn) {
  return reborn?.player?.transfer?.to || reborn?.player?.teamId || null;
}

function withMentorship(reborn, record) {
  const next = structuredClone(reborn);
  next.player = { ...(next.player || {}), mentorship: record };
  return next;
}

/**
 * Pick a mentor. Offseason only (Q4), and only from the eligible candidates for the season ahead — picking
 * replaces the current mentor, whose tenure closes into history. Throws "not-offseason" / "not-eligible".
 * Returns a new reborn state; the input is never mutated.
 */
export function pickMentor(reborn, mentorBref, { offseason = false, card, mates = [], players = [], year } = {}) {
  if (!offseason) throw new Error("mentor can only be picked in the offseason: not-offseason");
  if (!mentorBref || !card || !Number.isInteger(year)) throw new Error("mentor pick needs a mentor, a hero card and a year: not-eligible");
  const found = mentorCandidates({ reborn, card, mates, players, year }).find((c) => c.card.bref === mentorBref);
  if (!found) throw new Error(`mentor is not an eligible candidate: not-eligible (${mentorBref})`);
  const prev = mentorshipRecord(reborn);
  // A tenure only becomes history once it covered a season: a mentor picked and replaced in the same
  // offseason never taught a week, so the swap leaves no entry behind.
  const history = prev && prev.sinceYear < year
    ? [...prev.history, { mentorBref: prev.mentorBref, name: prev.name, ...(prev.nameEn ? { nameEn: prev.nameEn } : {}), fromYear: prev.sinceYear, toYear: year - 1 }]
    : prev?.history || [];
  return withMentorship(reborn, {
    mentorBref,
    name: found.card.name || mentorBref,
    ...(found.card.nameEn ? { nameEn: found.card.nameEn } : {}),
    sinceYear: year,
    history,
  });
}

/**
 * Change mentor. Same offseason-only rule as the pick, and it needs a mentor to change from — a first pick is
 * pickMentor, not a change. Throws "no-mentor" / "not-offseason" / "not-eligible".
 */
export function changeMentor(reborn, mentorBref, opts = {}) {
  if (!currentMentorBref(reborn)) throw new Error("no mentor to change from: no-mentor");
  return pickMentor(reborn, mentorBref, opts);
}

// ------------------------------------------------------------ the mentor study

/** Why a mentor study of `skillId` can't be bought this week (null when it can). */
export function mentorStudyBlocker(reborn, week, card, mentorCard, skillId) {
  if (!Number.isInteger(week) || week < 1) return "no-week";
  if (!mentorshipRecord(reborn)) return "no-mentor";
  if (!mentorCard) return "paused";
  if (fragmentLedger(reborn).studyWeek === week) return "already";
  if (!teachableSkills(reborn, card, mentorCard).includes(skillId)) return "bad-target";
  if (fragmentLedger(reborn).balance < STUDY_COST) return "short";
  return null;
}

/**
 * Spend STUDY_COST on this week's mentor study of `skillId`: the same weekly slot and the same cost as a plain
 * study (Q2/Q7) — the ledger's studyWeek is the slot, so a mentor study and a plain study can never share a
 * week. The studyKind "mentor" is the provenance: a skill that awakens under it is recorded with source
 * "mentor" (skillSettle.js). Returns a new reborn state; throws when blocked.
 */
export function buyMentorStudy(reborn, week, card, mentorCard, skillId) {
  const blocker = mentorStudyBlocker(reborn, week, card, mentorCard, skillId);
  if (blocker) throw new Error(`mentor study unavailable: ${blocker}`);
  const ledger = fragmentLedger(reborn);
  const next = structuredClone(reborn);
  next.player.fragments = { ...ledger, balance: ledger.balance - STUDY_COST, studyWeek: week, studySkill: skillId, studyKind: "mentor" };
  return next;
}

// ------------------------------------------------------------ the shared ledger

/**
 * The mentorship's strength: the teamplay ledger's real shared-activity strength for this mentor (it moves only
 * from real shared games), or the 50 it started at when there is no teamplay record yet (Q6).
 */
export function mentorshipStrength(reborn) {
  const bref = currentMentorBref(reborn);
  if (!bref) return MENTORSHIP_START_STRENGTH;
  const mate = teamplayOf(reborn).mates?.[bref];
  const strength = Number(mate?.strength);
  return Number.isFinite(strength) ? Math.max(0, Math.min(100, Math.round(strength))) : MENTORSHIP_START_STRENGTH;
}

/**
 * Mirror the run's mentorship into the account's relationship ledger (Q8: the same ledger Academy shares).
 * Idempotent: the run is the truth, the account gets a copy with source tag `reborn-mentor`, strength from the
 * real shared-activity counts. A paused mentor stays in the ledger — history is never deleted. Mutates
 * `account`; the caller saves it. Returns the account.
 */
export function mirrorMentorshipToAccount(account, reborn) {
  const record = mentorshipRecord(reborn);
  if (!account || !record) return account;
  const selfId = selfPersonId(reborn);
  if (!personById(account, selfId)) recordPerson(account, { id: selfId, kind: "player", name: "你", nameEn: "You" });
  if (!personById(account, record.mentorBref)) {
    recordPerson(account, { id: record.mentorBref, kind: "player", name: record.name, ...(record.nameEn ? { nameEn: record.nameEn } : {}), bref: record.mentorBref });
  }
  const rel = addRelationship(account, {
    aId: selfId, bId: record.mentorBref, kind: "mentorship", strength: MENTORSHIP_START_STRENGTH,
    season: record.sinceYear, source: MENTORSHIP_SOURCE,
  });
  const gap = mentorshipStrength(reborn) - rel.strength;
  if (gap) adjustRelationship(account, rel.id, gap, `师徒：${record.name}`);
  return account;
}
