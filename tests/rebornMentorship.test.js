/**
 * #7 师徒 / 传奇传承, first playable slice (?exp=mentor): eligibility without card age, one mentor at a time,
 * change only in the offseason, the teachable intersection, the shared weekly study slot and cost, the
 * departure pause with history kept, the `reborn-mentor` ledger tag, and old saves reading as no mentor.
 *
 * The rule is the point (owner ruling 2026-12-02, Q3): card age is never read — 99% of cards carry the default
 * age 26, so the league's age >= 27 bar finds nobody. A mentor qualifies on real career length (history season
 * records), specialty ability + IQ, skills already owned, and fit with the hero's development direction.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { studyableRules, recordGame } from "../js/career/player/signatureAwakening.js";
import { addRelationship, relationshipsOf } from "../js/career/careerRelationships.js";
import { rosterCards } from "../js/reborn/rosters.js";
import { buildPlayerCard } from "../js/reborn/identity.js";
import { fragmentLedger } from "../js/reborn/fragments.js";
import { activeStudy, buyStudy } from "../js/reborn/study.js";
import {
  MENTOR_MIN_CAREER_SEASONS, MENTORSHIP_SOURCE, MENTORSHIP_START_STRENGTH,
  buyMentorStudy, careerSeasons, changeMentor, currentMentorBref, directionFamilies,
  mentorCandidates, mentorQualifies, mentorStatus, mentorStudyBlocker, mentorshipRecord,
  mentorshipStrength, mirrorMentorshipToAccount, pickMentor, teachableSkills,
} from "../js/reborn/mentorship.js";
import { mentorshipHtml, mentorStudyProps } from "../js/ui/reborn/mentorshipView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;

// A young PG hero with the gates open: pass 85, steal/defense/rebound 80, no skills yet.
const heroCard = (over = {}) => ({
  bref: "hero01", name: "Hero", nameEn: "Hero", pos: "PG", age: 22,
  scoring: 80, three: 80, mid: 80, paint: 80, defense: 80, rebound: 80, pass: 85, iq: 80,
  steal: 80, block: 80, strength: 80, speed: 80, stamina: 80, handle: 80, offDribble: 80, clutch: 80,
  skills: [], ...over,
});
const reborn = (over = {}) => ({
  identity: { bref: "hero01" },
  player: {
    teamId: "UTA", seasonYear: 1997, awakening: {},
    training: { focus: "playmaking", week: 1 }, fragments: { balance: 10 }, ...over,
  },
});
// A veteran teammate: 13 real seasons, iq 88, elite in his own families, owns teachable signatures.
const veteran = (over = {}) => ({
  bref: "stockjo01", name: "John Stockton", nameEn: "John Stockton", pos: "PG", age: 26,
  iq: 88, pass: 95, steal: 85, defense: 80, scoring: 70, three: 70, mid: 70, paint: 60,
  rebound: 50, block: 40, strength: 60, speed: 80, stamina: 80,
  skills: ["dime_dropper", "thief", "lockdown"], ...over,
});
// History rows: the veteran played 1985-1997, the hero only 1997.
const rowsFor = (bref, from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ bref, season: from + i, team: "UTA" }));
const ROWS_SYN = [...rowsFor("stockjo01", 1985, 1997), ...rowsFor("malonka01", 1986, 1997), { bref: "hero01", season: 1997 }];
const hero = heroCard();
const base = reborn();
const direction = directionFamilies(base, hero);

// ---------------------------------------------------------- eligibility (Q3)

test("eligibility never reads card age: a default-age-26 veteran with a long real career qualifies", () => {
  const vet = veteran({ age: 26 }); // the default age 99% of cards carry
  assert.equal(mentorQualifies(vet, hero, { careerSeasons: 13, direction }), true);
});

test("eligibility never reads card age: an 18-year-old with 12 real seasons qualifies, a 99-year-old rookie does not", () => {
  assert.equal(mentorQualifies(veteran({ age: 18 }), hero, { careerSeasons: 12, direction }), true);
  assert.equal(mentorQualifies(veteran({ age: 99 }), hero, { careerSeasons: 1, direction }), false);
});

test("eligibility: a young high-IQ player without the career record does not qualify", () => {
  const young = veteran({ bref: "young01", name: "Young Star", iq: 95, age: 22 });
  assert.equal(mentorQualifies(young, hero, { careerSeasons: 1, direction }), false);
  assert.equal(mentorQualifies(young, hero, { careerSeasons: MENTOR_MIN_CAREER_SEASONS - 1, direction }), false);
});

test("eligibility: low IQ, no skills, no specialty, no direction fit, and the hero himself all fail", () => {
  assert.equal(mentorQualifies(veteran({ iq: 71 }), hero, { careerSeasons: 13, direction }), false);
  assert.equal(mentorQualifies(veteran({ skills: [] }), hero, { careerSeasons: 13, direction }), false);
  // Specialty: a finisher mentor whose paint/strength are both below the 78 bar fails, even with iq 80 —
  // and the hero's own paint_finisher puts finisher in his direction, so fit is not the reason.
  const finisherHero = heroCard({ skills: ["paint_finisher"] });
  const finisherDir = directionFamilies(base, finisherHero);
  assert.ok(finisherDir.includes("finisher"));
  assert.equal(mentorQualifies(veteran({ skills: ["paint_finisher"], paint: 70, strength: 70 }), finisherHero, { careerSeasons: 13, direction: finisherDir }), false);
  assert.equal(mentorQualifies(veteran({ skills: ["paint_finisher"], paint: 85, strength: 70 }), finisherHero, { careerSeasons: 13, direction: finisherDir }), true);
  // Fit: owns only a scorer skill while the hero develops playmaker / rim / rebounder / thief / shooter
  // (AS8 put splash_spot in the awakening rules, so shooter is in the direction now — a shooter-only
  // mentor fits; a scorer-only one still does not). Mid 90 clears the specialty bar, so fit is the reason.
  assert.equal(mentorQualifies(veteran({ skills: ["cold_mid"], mid: 90, scoring: 90 }), hero, { careerSeasons: 13, direction }), false);
  assert.equal(mentorQualifies(hero, hero, { careerSeasons: 13, direction }), false);
});

test("careerSeasons counts distinct history seasons up to the year, from the real roster data", () => {
  assert.equal(careerSeasons(ROWS, "stockjo01", 1997), 13);
  assert.equal(careerSeasons(ROWS, "malonka01", 1997), 12);
  assert.equal(careerSeasons(ROWS, "stockjo01", 1990), 6); // later seasons do not count yet
  assert.equal(careerSeasons(ROWS, "nobody01", 1997), 0);
  // Duplicate rows for one season count once.
  assert.equal(careerSeasons([...ROWS_SYN, { bref: "stockjo01", season: 1990 }], "stockjo01", 1997), 13);
});

// ---------------------------------------------------------- candidates (real data)

test("mentorCandidates on the real 1997 UTA roster: Stockton and Malone qualify for every teammate", () => {
  const mates = rosterCards(ROWS, "UTA", 1997);
  const hornacek = buildPlayerCard({ kind: "historical", bref: "hornaje01" }, ROWS, { season: 1997 });
  const hornacekRun = reborn({ teamId: "UTA" });
  hornacekRun.identity = { bref: "hornaje01" };
  const found = mentorCandidates({ reborn: hornacekRun, card: hornacek, mates, players: ROWS, year: 1997 });
  const brefs = found.map((c) => c.card.bref);
  assert.ok(brefs.includes("stockjo01"), `Stockton should be a candidate, got ${brefs}`);
  assert.ok(brefs.includes("malonka01"), `Malone should be a candidate, got ${brefs}`);
  assert.ok(!brefs.includes("hornaje01"), "the hero himself is never his own mentor");
  const stockton = found.find((c) => c.card.bref === "stockjo01");
  assert.equal(stockton.careerSeasons, 13);
  assert.deepEqual(stockton.teachable, ["dime_dropper", "thief"]);
});

// ---------------------------------------------------------- pick / change (Q4)

const opts = (year = 1998) => ({ offseason: true, card: hero, mates: [veteran()], players: ROWS_SYN, year });

test("pickMentor only in the offseason, and one mentor at a time", () => {
  assert.throws(() => pickMentor(base, "stockjo01", { ...opts(), offseason: false }), /not-offseason/);
  assert.throws(() => pickMentor(base, "nobody01", opts()), /not-eligible/);
  const picked = pickMentor(base, "stockjo01", opts());
  assert.equal(currentMentorBref(picked), "stockjo01");
  assert.equal(mentorshipRecord(picked).sinceYear, 1998);
  assert.deepEqual(mentorshipRecord(picked).history, []);
  assert.equal(currentMentorBref(base), null, "the input is never mutated");
});

test("changeMentor needs a mentor to change from, and closes the old tenure into history", () => {
  assert.throws(() => changeMentor(base, "stockjo01", opts()), /no-mentor/);
  const malone = veteran({ bref: "malonka01", name: "Karl Malone", nameEn: "Karl Malone", iq: 80, pass: 70, paint: 95, rebound: 90, skills: ["paint_finisher", "glass_cleaner"] });
  const picked = pickMentor(base, "stockjo01", opts(1998));
  const changed = changeMentor(picked, "malonka01", { offseason: true, card: hero, mates: [veteran(), malone], players: ROWS_SYN, year: 1999 });
  assert.equal(currentMentorBref(changed), "malonka01");
  assert.equal(mentorshipRecord(changed).sinceYear, 1999);
  assert.deepEqual(mentorshipRecord(changed).history, [
    { mentorBref: "stockjo01", name: "John Stockton", nameEn: "John Stockton", fromYear: 1998, toYear: 1998 },
  ]);
  assert.throws(() => changeMentor(picked, "malonka01", { offseason: false, card: hero, mates: [malone], players: ROWS_SYN, year: 1999 }), /not-offseason/);
});

test("a pick replaced in the same offseason leaves no history entry: the tenure never covered a season", () => {
  const malone = veteran({ bref: "malonka01", name: "Karl Malone", nameEn: "Karl Malone", iq: 80, pass: 70, paint: 95, rebound: 90, skills: ["glass_cleaner"] });
  const picked = pickMentor(base, "stockjo01", opts(1998));
  const swapped = changeMentor(picked, "malonka01", { offseason: true, card: hero, mates: [veteran(), malone], players: ROWS_SYN, year: 1998 });
  assert.equal(currentMentorBref(swapped), "malonka01");
  assert.deepEqual(mentorshipRecord(swapped).history, []);
});

// ---------------------------------------------------------- teachable (Q2/Q7)

test("teachableSkills is exactly the mentor's signatures ∩ the hero's studyableRules", () => {
  const studyable = new Set(studyableRules(base.player.awakening, hero).map((r) => r.skillId));
  const mentor = veteran({ skills: ["dime_dropper", "clutch_killer", "rainmaker", "not_a_skill"] });
  const expected = mentor.skills.filter((s) => studyable.has(s));
  assert.deepEqual(teachableSkills(base, hero, mentor), expected);
  assert.ok(expected.includes("dime_dropper"));
  assert.ok(!expected.includes("clutch_killer"), "a season-window rule is never studyable, so never teachable");
  assert.deepEqual(teachableSkills(base, hero, null), []);
  // A skill the hero already owns is not studyable, so not teachable either.
  const owning = heroCard({ skills: ["dime_dropper"] });
  assert.ok(!teachableSkills(base, owning, mentor).includes("dime_dropper"));
});

// ---------------------------------------------------------- the mentor study

test("a mentor study occupies the weekly study slot and costs the normal 2 fragments", () => {
  const picked = pickMentor(base, "stockjo01", opts());
  const studied = buyMentorStudy(picked, 3, hero, veteran(), "dime_dropper");
  assert.equal(fragmentLedger(studied).balance, 8);
  assert.equal(fragmentLedger(studied).studyWeek, 3);
  assert.equal(fragmentLedger(studied).studySkill, "dime_dropper");
  assert.equal(fragmentLedger(studied).studyKind, "mentor");
  assert.deepEqual(activeStudy(studied, 3), { skillId: "dime_dropper", kind: "mentor" });
  // The same week is spent for every kind of study, either way round.
  assert.throws(() => buyStudy(studied, 3, hero, "thief"), /already/);
  const plainFirst = buyStudy(picked, 3, hero, "thief");
  assert.throws(() => buyMentorStudy(plainFirst, 3, hero, veteran(), "dime_dropper"), /already/);
  // A new week frees the slot again.
  const nextWeek = buyMentorStudy(studied, 4, hero, veteran(), "thief");
  assert.equal(fragmentLedger(nextWeek).balance, 6);
});

test("mentor study blockers: no mentor, paused, bad target, short of fragments", () => {
  const picked = pickMentor(base, "stockjo01", opts());
  assert.equal(mentorStudyBlocker(base, 3, hero, veteran(), "dime_dropper"), "no-mentor");
  assert.equal(mentorStudyBlocker(picked, 3, hero, null, "dime_dropper"), "paused");
  assert.equal(mentorStudyBlocker(picked, 3, hero, veteran(), "clutch_killer"), "bad-target");
  const broke = reborn({ fragments: { balance: 1 } });
  const brokePicked = pickMentor(broke, "stockjo01", opts());
  assert.equal(mentorStudyBlocker(brokePicked, 3, hero, veteran(), "dime_dropper"), "short");
  assert.throws(() => buyMentorStudy(base, 3, hero, veteran(), "dime_dropper"), /no-mentor/);
});

// ---------------------------------------------------------- departure (owner ruling)

test("mentor departure pauses teaching and keeps the history", () => {
  const picked = pickMentor(base, "stockjo01", opts());
  const gone = mentorStatus(picked, { mates: [] });
  assert.equal(gone.paused, true);
  assert.equal(gone.mentorCard, null);
  assert.equal(mentorStudyBlocker(picked, 3, hero, gone.mentorCard, "dime_dropper"), "paused");
  assert.equal(currentMentorBref(picked), "stockjo01", "the record stays");
  assert.deepEqual(mentorshipRecord(picked).history, []);
  const stayed = mentorStatus(picked, { mates: [veteran()] });
  assert.equal(stayed.paused, false);
  assert.equal(stayed.mentorCard.bref, "stockjo01");
});

// ---------------------------------------------------------- ledger (Q6/Q8)

test("the ledger record carries source tag reborn-mentor, starts at 50, and mirrors idempotently", () => {
  const picked = pickMentor(base, "stockjo01", opts());
  const account = {};
  mirrorMentorshipToAccount(account, picked);
  const rels = relationshipsOf(account).filter((r) => r.kind === "mentorship");
  assert.equal(rels.length, 1);
  assert.equal(rels[0].source, MENTORSHIP_SOURCE);
  assert.equal(rels[0].strength, MENTORSHIP_START_STRENGTH);
  mirrorMentorshipToAccount(account, picked);
  assert.equal(relationshipsOf(account).filter((r) => r.kind === "mentorship").length, 1, "second mirror changes nothing");
  // A mentorship the panel entered by hand, without a source, gets tagged when the run mirrors it in.
  const manual = {};
  addRelationship(manual, { aId: "hero01", bId: "stockjo01", kind: "mentorship", strength: 50 });
  assert.equal(relationshipsOf(manual)[0].source, undefined);
  mirrorMentorshipToAccount(manual, picked);
  assert.equal(relationshipsOf(manual)[0].source, MENTORSHIP_SOURCE);
});

test("mentorship strength moves only from the teamplay ledger's real shared-activity counts", () => {
  const picked = pickMentor(base, "stockjo01", opts());
  assert.equal(mentorshipStrength(picked), 50, "no teamplay record yet: stays at the start strength");
  const played = structuredClone(picked);
  played.teamplay = { mates: { stockjo01: { strength: 63, sharedCourt: 41 } } };
  assert.equal(mentorshipStrength(played), 63);
  const account = {};
  mirrorMentorshipToAccount(account, played);
  assert.equal(relationshipsOf(account).find((r) => r.kind === "mentorship").strength, 63);
});

// ---------------------------------------------------------- old saves, provenance

test("old saves with no mentorship record read as no mentor", () => {
  assert.equal(mentorshipRecord({}), null);
  assert.equal(mentorshipRecord({ player: {} }), null);
  assert.equal(currentMentorBref({ player: { mentorship: { mentorBref: "" } } }), null);
  assert.equal(fragmentLedger({ player: { fragments: { balance: 5 } } }).studyKind, null);
  assert.equal(fragmentLedger({ player: { fragments: { balance: 5, studyKind: "mentor" } } }).studyKind, "mentor");
  assert.equal(mentorStatus({ player: {} }, { mates: [veteran()] }).mentorBref, null);
});

test("a skill that awakens under a mentor study records provenance mentor, not awakened", () => {
  // AS9: dime_dropper awakens on chances created (createdAtt), not assists —
// a report without the counter counts for nothing, so the fixture carries it.
  const ev = (game) => ({ game, season: 1997, min: 30, ast: 12, createdAtt: 12, tov: 1, pts: 10, reb: 3, stl: 0, blk: 0 });
  let state = {};
  let out = recordGame(state, { evidence: ev(1), card: hero, study: "dime_dropper", studyKind: "mentor" });
  out = recordGame(out.state, { evidence: ev(2), card: hero, study: "dime_dropper", studyKind: "mentor" });
  assert.equal(out.awakened.length, 1);
  assert.equal(out.awakened[0].skillId, "dime_dropper");
  assert.equal(out.awakened[0].source, "mentor");
  let plain = {};
  let plainOut = recordGame(plain, { evidence: ev(1), card: hero, study: "dime_dropper" });
  plainOut = recordGame(plainOut.state, { evidence: ev(2), card: hero, study: "dime_dropper" });
  assert.equal(plainOut.awakened[0].source, "awakened", "a plain learn study keeps the old provenance");
});

// ---------------------------------------------------------- the card

test("the offseason card lists candidates and the mentor-study props feed the study panel", () => {
  // Year 1996: the card offers mentors for the 1997 season, where Stockton (iq 88) and Malone (iq 72) both qualify.
  const html = mentorshipHtml({ reborn: base, year: 1996, rows: ROWS, card: hero, lang: "en" });
  assert.ok(html.includes('data-testid="mentorship"'));
  assert.ok(html.includes('data-mentor-pick="stockjo01"'), "Stockton is offered as a mentor");
  assert.ok(html.includes('data-mentor-pick="malonka01"'), "Malone is offered as a mentor");
  const picked = pickMentor(base, "stockjo01", opts());
  const props = mentorStudyProps({ reborn: picked, rows: ROWS_SYN, year: 1997, card: hero });
  assert.equal(props.paused, false, "the mentor is on this season's roster in the synthetic rows");
  assert.deepEqual(props.teachable, ["dime_dropper", "thief", "lockdown"]);
  const gone = mentorStudyProps({ reborn: picked, rows: [], year: 1997, card: hero });
  assert.equal(gone.paused, true, "no roster rows: the mentor has left the team");
  assert.equal(mentorStudyProps({ reborn: base, rows: ROWS_SYN, year: 1997, card: hero }), null, "no mentor: no props");
});
