/**
 * Chemistry (#11) S1 slice, behind `?exp=glue`: the mates ledger shapes WHO cooperates and HOW, without raising the
 * decision budget; S3's seam audit is docs (no engine seam in this slice — sim.js is out of bounds for it).
 * Pure rules are pinned per rule; execution and the ledger read the REAL engine. Game results are never asserted
 * (policy): only that the offers tilt within their basketball band, that rejected requests cost nothing, that the
 * counts are real, and that the ledger is settled once and bounded.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GameSim } from "../js/engine/sim.js";
import { seededStream } from "../js/core/seededRandom.js";
import { realTeam } from "./helpers/realGame.js";
import * as T from "../js/reborn/teamplay.js";
import { buildDecisionContext, teamCoach } from "../js/reborn/agency.js";
import { buildOf } from "../js/reborn/tacticalStatus.js";
import { buildSeason, driveGame, playGame } from "../js/reborn/season.js";
import { createRebornState } from "../js/reborn/identity.js";
import { describeGlueFeedback, describeTeamplayFeedback, gluePanelHtml } from "../js/ui/reborn/agencyView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;

function liveSim(seed = 101, { clock = 600 } = {}) {
  const sim = new GameSim({ home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(seed), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true, clock });
  return sim;
}

// --------------------------------------------------------------------------- synthetic floors
// A minimal live floor for the offer rules: cards carry the ratings the rules read (pickScreener weights,
// pass ratings, looks()), nothing else. The hero is a PG; the two bigs / two passers are near-equal on basketball
// and far apart on relationship, so the glue pick is visible.
const card = (id, over = {}) => ({
  id, bref: id, name: id, nameEn: id, pos: "PG", playPos: "PG",
  pass: 50, iq: 50, three: 50, mid: 50, paint: 50, speed: 50, strength: 50, defense: 50, block: 50,
  scoring: 50, handle: 50, threeTend: 30, midTend: 45, paintTend: 50, shotTend: 55, offenseStyle: "balanced",
  skills: [], stats: {},
  ...over,
});
function fakeSim() {
  const hero = card("hero", { pos: "PG", playPos: "PG", pass: 80, iq: 70, three: 70, paint: 60, scoring: 70 });
  const bigA = card("bigA", { pos: "C", playPos: "C", pass: 40, iq: 60, three: 30, paint: 85, strength: 80, scoring: 60 });
  const bigB = card("bigB", { pos: "C", playPos: "C", pass: 40, iq: 60, three: 30, paint: 82, strength: 75, scoring: 58 });
  const wingA = card("wingA", { pos: "SF", playPos: "SF", pass: 85, iq: 60, three: 65, paint: 55, scoring: 60 });
  const wingB = card("wingB", { pos: "SF", playPos: "SF", pass: 82, iq: 60, three: 65, paint: 55, scoring: 60 });
  const opp = ["o1", "o2", "o3", "o4", "o5"].map((id, i) => card(id, { pos: ["PG", "SG", "SF", "PF", "C"][i], playPos: ["PG", "SG", "SF", "PF", "C"][i], defense: 60, block: 60, stats: { pf: 0 } }));
  return {
    sim: { clock: 600, youSide: "home", score: { home: 50, away: 50 }, timeouts: { home: 3, away: 3 }, home: { onCourt: [hero, bigA, bigB, wingA, wingB] }, away: { onCourt: opp } },
    hero, bigA, bigB, wingA, wingB,
  };
}
const glueCtx = (strengths, build = "allround") => ({ strengthByPersonId: strengths, build, decisionId: "t|1", routine: true });

test("1. glue off: the offers are the engine planner's own pick, bit for bit (screen / spot / feed)", () => {
  const { sim, hero, bigA, wingA } = fakeSim();
  assert.equal(T.screenOffer(sim, hero.id).teammateId, bigA.id, "the best screener (strength 80) screens");
  assert.equal(T.spotOffer(sim, hero.id).teammateId, wingA.id, "the best passer (85) is asked");
  const ctx = buildDecisionContext(sim, hero.id, { coach: null, iq: 60, decisionId: "t|1", routine: true });
  assert.equal(ctx.feedOffer?.teammateId, bigA.id, "the biggest mismatch asks for the ball");
  // And an explicit glue:null context is the same again.
  const ctx2 = buildDecisionContext(sim, hero.id, { coach: null, iq: 60, decisionId: "t|1", routine: true, glue: null });
  assert.equal(ctx2.offer?.teammateId, bigA.id);
  assert.equal(ctx2.spotOffer?.teammateId, wingA.id);
  assert.equal(ctx2.feedOffer?.teammateId, bigA.id);
});

test("2. glue on: within the basketball band the warmer mate wins — screen, spot and feed", () => {
  const { sim, hero, bigA, bigB, wingA, wingB } = fakeSim();
  // Screener weights: bigA 80+21+28=129, bigB 75+21+28=124 — 5 apart, inside the 8 band.
  const warmB = glueCtx({ bigA: 20, bigB: 90, wingA: 20, wingB: 90 });
  assert.equal(T.screenOffer(sim, hero.id, warmB).teammateId, bigB.id, "the warmer near-equal screener screens");
  assert.equal(T.screenOffer(sim, hero.id, warmB).afterScreen, "roll", "a non-shooter rolls");
  // Passers: 85 vs 82 — 3 apart, inside the 5 band.
  assert.equal(T.spotOffer(sim, hero.id, warmB).teammateId, wingB.id, "the warmer near-equal passer is asked");
  // Feed margins: bigA ~22, bigB ~18 — inside the 5 band, so the warmer big asks.
  const ctx = buildDecisionContext(sim, hero.id, { coach: null, iq: 60, decisionId: "t|1", routine: true, mateStrength: { bigA: 20, bigB: 90 }, glue: { build: "allround" } });
  assert.equal(ctx.feedOffer?.teammateId, bigB.id, "the warmer qualifying big asks for the ball");
  // Warm the other way and the basketball best wins again.
  const warmA = glueCtx({ bigA: 90, bigB: 20, wingA: 90, wingB: 20 });
  assert.equal(T.screenOffer(sim, hero.id, warmA).teammateId, bigA.id);
  assert.equal(T.spotOffer(sim, hero.id, warmA).teammateId, wingA.id);
});

test("3. the band is a band: a clearly better option is never overridden for a friend", () => {
  const { sim, hero, bigA, bigB } = fakeSim();
  assert.equal(T.glueBand("screen", "allround"), 8);
  // bigB's screener weight is 5 below bigA's (inside the 8 band) — but drop his card strength 20 points and the gap is 25:
  // outside every band, so the basketball best screens whatever the ledger says.
  bigB.strength = 55;
  const warmB = glueCtx({ bigA: 20, bigB: 90 });
  assert.equal(T.screenOffer(sim, hero.id, warmB).teammateId, bigA.id, "25 weight points is not a reasonable option");
  assert.equal(T.screenOffer(sim, hero.id).teammateId, bigA.id, "and the planner agrees");
});

test("4. Builds cooperate differently: the preferred kind's band is wider", () => {
  assert.ok(T.glueBand("screen", "scorer") > T.glueBand("screen", "organizer"), "a scorer is screened for more readily");
  assert.ok(T.glueBand("spot", "shooter") > T.glueBand("spot", "defender"), "a shooter is found more readily");
  assert.ok(T.glueBand("feed", "organizer") > T.glueBand("feed", "shooter"), "an organizer is asked for the ball more readily");
  assert.equal(T.glueBand("screen", "allround"), T.GLUE_BANDS.screen.base);
  assert.ok(Object.keys(T.GLUE_BANDS).every((k) => T.glueBand(k, "no-such-build") === T.GLUE_BANDS[k].base), "an unknown Build falls back to the base band");
});

test("5. a cold teammate's initiated offer is sometimes withheld, never a warm one's — and never in a clutch window", () => {
  const shown = (strength, kind = "screen") => {
    let n = 0;
    for (let i = 0; i < 200; i++) if (T.glueOfferShown({ decisionId: `g|r${i}`, kind, strength })) n += 1;
    return n / 200;
  };
  assert.equal(shown(90), 1, "warm: always shown");
  assert.equal(shown(50), 1, "neutral: always shown");
  const cold = shown(0);
  assert.ok(cold > 0.7 && cold < 1, `cold (strength 0): shown ${cold}, withheld sometimes but usually shown`);
  const cool = shown(30);
  assert.ok(cool > cold && cool <= 1, "less cold, less withheld");
  assert.equal(T.glueOfferShown({ decisionId: "x", kind: "screen", strength: 0 }), T.glueOfferShown({ decisionId: "x", kind: "screen", strength: 0 }), "the same decision always gets the same answer");
  // A clutch window never withholds: the cold best screener (card strength 80, ledger 0) still offers, every time.
  // (The ledger strength and the card's screener weight are different facts: the cold mate is still the best screener here.)
  const { sim, hero, bigB } = fakeSim();
  bigB.strength = 55; // 25 weight points behind bigA: outside the band, so bigA screens
  const coldBest = { strengthByPersonId: { bigA: 0, bigB: 90 }, build: "allround", decisionId: "t|1", routine: true };
  let withheld = 0;
  for (let i = 0; i < 100; i++) if (!T.screenOffer(sim, hero.id, { ...coldBest, decisionId: `g|r${i}` })) withheld += 1;
  assert.ok(withheld > 0, `a cold screener's everyday offer is sometimes withheld (${withheld}/100)`);
  let clutchShown = 0;
  for (let i = 0; i < 100; i++) if (T.screenOffer(sim, hero.id, { ...coldBest, decisionId: `g|r${i}`, routine: false })) clutchShown += 1;
  assert.equal(clutchShown, 100, "in a clutch window the same cold screener always offers");
});

test("6. stages, shared history and cooperation style are shown; old saves read their missing counts as 0", () => {
  assert.equal(T.glueStage(50).id, "familiar");
  assert.equal(T.glueStage(0).id, "cold");
  assert.equal(T.glueStage(90).id, "telepathic");
  assert.equal(T.glueStage(74).id, "insync");
  assert.deepEqual(T.glueCountsOf({ name: "甲", strength: 51.5, lastGame: "g1" }), { sharedTeam: 0, sharedCourt: 0, coop: 0 }, "an old-save entry invents no history");
  assert.deepEqual(T.glueCountsOf({ sharedTeam: 12, sharedCourt: 10, coop: 7 }), { sharedTeam: 12, sharedCourt: 10, coop: 7 });
  assert.equal(T.glueStyleOf({ kinds: {} }), null);
  assert.equal(T.glueStyleOf({ kinds: { screen: 5, spot: 2 } }).id, "screen");
  assert.equal(T.glueStyleOf({ kinds: { feed: 3, screen: 3 } }).id, "screen", "a tie reads as the first kind, not a new one");
});

test("7. the shared game: real counts, one assist link is a small credit, once per game, and the input is never mutated", () => {
  const teamplay = { mates: {} };
  const info = (id) => ({ personId: id, name: id, nameEn: id, pos: "C" });
  const first = T.recordSharedGame(teamplay, "g1", {
    teamId: "CHI", roster: [info("a"), info("b")], court: [info("a")],
    passLinks: { a: { ...info("a"), count: 2 } },
    items: [{ personId: "a", kind: "screen", delta: 0.5 }],
    settled: [{ personId: "a", delta: 0.5 }],
  });
  assert.equal(first.teamplay.mates.a.sharedCourt, 1);
  assert.equal(first.teamplay.mates.a.sharedTeam, 1);
  assert.equal(first.teamplay.mates.a.coop, 3, "one settled cooperation + two assist links");
  assert.equal(first.teamplay.mates.a.kinds.screen, 1);
  assert.equal(first.teamplay.mates.a.strength, 50 + T.GLUE_PASS_CREDIT, "the pass credit, inside the ±3 cap");
  assert.equal(first.teamplay.mates.b, undefined, "a roster mate who never shared the court has no entry yet");
  assert.deepEqual(teamplay, { mates: {} }, "the input ledger is untouched");
  const again = T.recordSharedGame(first.teamplay, "g1", {
    teamId: "CHI", roster: [info("a")], court: [info("a")], passLinks: { a: { ...info("a"), count: 1 } }, items: [], settled: [],
  });
  assert.deepEqual(again.teamplay, first.teamplay, "the same game never counts twice");
  assert.equal(again.moved.length, 0);
  // Headroom: a mate who already moved +3 this game gets no pass credit on top.
  const capped = T.recordSharedGame({ mates: { a: { name: "a", strength: 53, lastGame: "g2", sharedTeam: 1, sharedCourt: 1, coop: 1, kinds: {}, lastTeam: "CHI" } } }, "g2", {
    teamId: "CHI", roster: [info("a")], court: [info("a")], passLinks: { a: { ...info("a"), count: 1 } }, items: [], settled: [{ personId: "a", delta: 3 }],
  });
  assert.equal(capped.teamplay.mates.a.strength, 53, "the ±3/game cap holds across both sources");
  assert.equal(capped.teamplay.mates.a.coop, 2, "the count is still real, only the credit is capped");
});

test("8. apart, rapport fades slowly toward 50 and history stays; on the roster it never fades", () => {
  const info = (id) => ({ personId: id, name: id, nameEn: id, pos: "C" });
  const base = { mates: {
    old: { name: "old", strength: 70, lastGame: "g9", sharedTeam: 10, sharedCourt: 9, coop: 12, kinds: { screen: 8 }, lastTeam: "CHI" },
    cold: { name: "cold", strength: 30, lastGame: "g9", sharedTeam: 4, sharedCourt: 4, coop: 1, kinds: {}, lastTeam: "CHI" },
    here: { name: "here", strength: 70, lastGame: "g9", sharedTeam: 10, sharedCourt: 9, coop: 12, kinds: {}, lastTeam: "LAL" },
  } };
  const out = T.recordSharedGame(base, "g10", { teamId: "LAL", roster: [info("here")], court: [info("here")], passLinks: {}, items: [], settled: [] });
  assert.equal(out.teamplay.mates.old.strength, 70 - T.GLUE_DECAY_PER_GAME, "an old teammate fades");
  assert.equal(out.teamplay.mates.cold.strength, 30 + T.GLUE_DECAY_PER_GAME, "a cold one fades back toward neutral too");
  assert.equal(out.teamplay.mates.old.sharedTeam, 10, "history is kept forever");
  assert.equal(out.teamplay.mates.old.coop, 12);
  assert.equal(out.teamplay.mates.here.strength, 70, "on the roster: no fade");
  assert.ok(out.moved.some((m) => m.personId === "old" && m.reason === "apart"));
  // Ten more games apart: still fading, still above 60, history intact.
  let cur = out.teamplay;
  for (let g = 11; g <= 20; g++) cur = T.recordSharedGame(cur, `g${g}`, { teamId: "LAL", roster: [info("here")], court: [info("here")], passLinks: {}, items: [], settled: [] }).teamplay;
  assert.ok(cur.mates.old.strength > 60 && cur.mates.old.strength < 70, `slow fade: ${cur.mates.old.strength}`);
  assert.equal(cur.mates.old.sharedTeam, 10);
});

test("9. reunion: a returning teammate's positive evidence counts half again; mistakes still cost the normal amount", () => {
  const item = (delta) => ({ id: `i${delta}${Math.random()}`, personId: "t1", name: "甲", nameEn: "A", pos: "C", delta });
  const run = { teamplay: { mates: { t1: { name: "甲", strength: 50, lastGame: null } } } };
  const back = T.recordTeammateEvidence(run, "g1", [item(0.5)], { reunion: new Set(["t1"]) });
  assert.equal(back.teamplay.mates.t1.strength, 50.8, "0.5 x 1.5 = 0.75, rounded to one decimal");
  assert.equal(back.moved[0].reunion, true);
  const bad = T.recordTeammateEvidence(run, "g1", [item(-0.5)], { reunion: new Set(["t1"]) });
  assert.equal(bad.teamplay.mates.t1.strength, 49.5, "a mistake is not discounted by a reunion");
  const capped = T.recordTeammateEvidence(run, "g1", [item(1), item(1), item(1), item(1)], { reunion: new Set(["t1"]) });
  assert.equal(capped.teamplay.mates.t1.strength, 53, "the ±3/game cap still binds a reunion");
  const plain = T.recordTeammateEvidence(run, "g1", [item(0.5)]);
  assert.equal(plain.teamplay.mates.t1.strength, 50.5, "no reunion, no boost");
});

test("10. a rejection never costs relationship; only a real mistake on an executed play does (glue-gated)", () => {
  // A rejected item carries no delta, so the settle ignores it entirely.
  const rejected = T.recordTeammateEvidence({}, "g1", [{ id: "r", personId: "t1", name: "甲", nameEn: "A", pos: "C" }]);
  assert.deepEqual(rejected.teamplay.mates, {}, "no delta, no entry");
  assert.equal(rejected.moved.length, 0);
  // Turnover on an executed spot/feed: −0.5 with glue, 0 without.
  const offer = { teammateId: "pg", personId: "pg", name: "控卫", nameEn: "PG", pos: "PG" };
  const spotTo = (glue) => T.settleSpot({ decisionId: "g|r1", offer, run: { points: 0, shot: false, made: false, myPoints: 0, passer: null, turnover: true }, glue });
  assert.equal(spotTo(true).delta, -0.5);
  assert.equal(spotTo(true).reason, "turnover");
  assert.equal(spotTo(false).delta, 0, "off, the old zero stands");
  const feedTo = (glue) => T.settleFeed({ decisionId: "g|r1", offer, run: { points: 0, shot: false, made: false, turnover: true }, glue });
  assert.equal(feedTo(true).delta, -0.5);
  assert.equal(feedTo(false).delta, 0);
  // A fed spot still pays the same as before.
  assert.equal(T.settleSpot({ decisionId: "g|r1", offer, run: { points: 3, shot: true, made: true, myPoints: 3, passer: { id: "sf", personId: "sf", name: "前锋", nameEn: "SF", pos: "SF" } } }).delta, 0.5);
});

test("11. in a real Reborn game a rejection moves nothing for that mate, and the report says so without a penalty", async () => {
  // One screenAlt ask per game, then "pass" for the rest: the refused mate can have no other team decision that game,
  // so the only way he moves at all is the small pass-link credit — never down, never from the refusal.
  let reborn = createRebornState("glue-reject-1", ROWS);
  reborn.player.coachTrust = 80; // a starter plays, so decisions exist; autonomy stays at its low start, so requests are refused often
  const season = buildSeason(reborn, ROWS);
  let found = null;
  for (let i = 0; i < 12 && !found; i++) {
    let askedOnce = false;
    const hook = ({ context }) => {
      if (!context) return null;
      if (!askedOnce && context.options.includes("screenAlt")) { askedOnce = true; return { choiceId: "screenAlt" }; }
      return { choiceId: "pass" };
    };
    const before = reborn;
    const out = await playGame(reborn, season, ROWS, { onTakeover: hook, participation: { getMode: () => "full" }, glue: true });
    const rejected = (out.report.teamplay?.items || []).find((x) => x.rejected);
    if (rejected?.personId) {
      const beforeStrength = before.teamplay?.mates?.[rejected.personId]?.strength ?? 50;
      const afterStrength = out.reborn.teamplay.mates[rejected.personId]?.strength ?? 50;
      const movedEntry = (out.report.teamplay?.moved || []).find((m) => m.personId === rejected.personId);
      found = { out, rejected, beforeStrength, afterStrength, movedEntry };
    }
    reborn = out.reborn;
  }
  assert.ok(found, "a refusal came up within 12 games");
  const { out, rejected, beforeStrength, afterStrength, movedEntry } = found;
  assert.ok(afterStrength >= beforeStrength, `the refused mate never goes down (${beforeStrength} -> ${afterStrength})`);
  assert.ok(!movedEntry || movedEntry.delta === T.GLUE_PASS_CREDIT, "if he moved at all, it is only the pass-link credit");
  assert.ok(describeTeamplayFeedback(out.report.teamplay, "zh").some((l) => l.includes("没有接你的要求")), "the refusal is reported, not punished");
});

// --------------------------------------------------------------------------- the six cases, on real games

test("12. new teammate: a fresh mate starts at 50 with no invented history, and a shared game starts it for real", async () => {
  let reborn = createRebornState("glue-new-1", ROWS);
  reborn.player.coachTrust = 80; // a starter plays real minutes, so the shared court is real
  const season = buildSeason(reborn, ROWS);
  const out = await playGame(reborn, season, ROWS, { participation: { getMode: () => "auto" }, glue: true });
  assert.ok(out.report.glue, "a glue game carries its glue report");
  const mates = Object.values(out.reborn.teamplay.mates);
  assert.ok(mates.length > 0, "shared court tonight created entries");
  const stageFor = (s) => (s >= 90 ? "telepathic" : s >= 75 ? "trusted" : s >= 60 ? "insync" : s >= 50 ? "familiar" : s >= 35 ? "cool" : "cold");
  for (const m of mates) {
    assert.ok(m.strength >= 0 && m.strength <= 100);
    assert.ok(m.sharedCourt >= 1, "every entry shared the court for real");
    assert.ok(m.sharedTeam >= 1);
    assert.equal(T.glueStage(m.strength).id, stageFor(m.strength), "the stage reads off the strength");
  }
  assert.ok(!("glue" in (await playGame(reborn, season, ROWS, { participation: { getMode: () => "auto" } })).report), "off, no glue report at all");
});

test("13. long-term partner: seasons of real cooperation climb the stages, bounded — never a flat jump", () => {
  // A heavy-cooperation season, at the pure-function level: a link in 3 of 5 games, a scored decision every 4th game.
  // Pass credit (+0.2) and decisions (+0.5) together put one heavy season at 50 -> 70: in sync, not maxed.
  let teamplay = { mates: {} };
  const info = { personId: "p1", name: "老搭档", nameEn: "Partner", pos: "C" };
  for (let g = 1; g <= 82; g++) {
    const link = [1, 2, 3].includes(g % 5);
    const settled = g % 4 === 0 ? [{ personId: "p1", delta: 0.5 }] : [];
    const afterDecisions = T.recordTeammateEvidence({ teamplay }, `g${g}`, settled.map((s) => ({ ...s, id: `g${g}`, name: "老搭档", nameEn: "Partner", pos: "C" })));
    teamplay = T.recordSharedGame(afterDecisions.teamplay, `g${g}`, {
      teamId: "CHI", roster: [info], court: [info],
      passLinks: link ? { p1: { ...info, count: 1 } } : {},
      items: settled.map((s) => ({ ...s, kind: "screen" })),
      settled: afterDecisions.moved,
    }).teamplay;
  }
  const m = teamplay.mates.p1;
  assert.ok(m.strength > 60 && m.strength < 75, `one heavy season: 50 -> ${m.strength} (in sync, not trusted)`);
  assert.equal(T.glueStage(m.strength).id, "insync");
  assert.equal(m.sharedCourt, 82);
  assert.equal(m.sharedTeam, 82);
  assert.ok(m.coop > 50, "cooperation is counted, not invented");
});

test("14. poor relationship: a cold mate is never picked over a near-equal warm one, and his offers thin out", () => {
  const { sim, hero } = fakeSim();
  const cold = glueCtx({ bigA: 5, bigB: 90, wingA: 5, wingB: 90 });
  assert.equal(T.screenOffer(sim, hero.id, cold).teammateId, "bigB", "the warm mate screens");
  assert.equal(T.spotOffer(sim, hero.id, cold).teammateId, "wingB", "the warm mate is asked");
  const ctx = buildDecisionContext(sim, hero.id, { coach: null, iq: 60, decisionId: "t|1", routine: true, mateStrength: { bigA: 5, bigB: 90 }, glue: { build: "allround" } });
  assert.equal(ctx.feedOffer?.teammateId, "bigB", "the warm big asks");
  // And the cold mate's initiated offer is withheld for some decisions (never all of them).
  let withheld = 0;
  for (let i = 0; i < 100; i++) if (!T.glueOfferShown({ decisionId: `g|r${i}`, kind: "screen", strength: 5 })) withheld += 1;
  assert.ok(withheld > 0 && withheld < 30, `strength 5: withheld ${withheld}/100`);
});

test("15. team change and reunion, on real games: the old mate keeps his history and fades; a new mate starts clean", async () => {
  let reborn = createRebornState("glue-move-1", ROWS);
  reborn.player.coachTrust = 80;
  const season = buildSeason(reborn, ROWS);
  // One glue game on the first team, to seed a real mate — then lift him to 70 so the fade is visible, not noise.
  const first = await playGame(reborn, season, ROWS, { participation: { getMode: () => "auto" }, glue: true });
  reborn = first.reborn;
  const mates = Object.entries(reborn.teamplay.mates);
  assert.ok(mates.length > 0, "the first game seeded mates");
  const [oldId, oldMate] = mates.sort((a, b) => b[1].strength - a[1].strength)[0];
  reborn.teamplay.mates[oldId] = { ...oldMate, strength: 70 };
  // The hero changes teams: the old mate is off the roster now, so he fades — but his counts stay.
  const moved = { ...reborn, player: { ...reborn.player, teamId: "LAL" } };
  const season2 = buildSeason(moved, ROWS);
  season2.index = 1; // this is the run's second game: the game id must not collide with game 1's (the settle guards are per game id)
  const second = await playGame(moved, season2, ROWS, { participation: { getMode: () => "auto" }, glue: true });
  const after = second.reborn.teamplay.mates[oldId];
  assert.ok(after, "history is kept forever across a team change");
  assert.equal(after.sharedCourt, oldMate.sharedCourt, "counts do not fade");
  assert.equal(after.sharedTeam, oldMate.sharedTeam);
  assert.equal(after.strength, 69.9, "apart, rapport fades one slow step a game");
  assert.ok((second.report.glue?.decayed || []).some((d) => d.personId === oldId), "the report names the fading mate");
  // A new mate on the new team starts at 50 with no invented history.
  const fresh = Object.entries(second.reborn.teamplay.mates)
    .filter(([id, m]) => !Object.hasOwn(reborn.teamplay.mates, id) && m.sharedTeam === 1 && m.sharedCourt === 1)
    .map(([, m]) => m);
  assert.ok(fresh.length > 0, "new teammates start from tonight");
  assert.ok(fresh.every((m) => m.strength >= 50 && m.strength < 54), "a new mate is at the start (at most one game's honest earnings), not gifted a bond");
});

test("16. auto mode builds bonds through real shared games — no popup is ever answered", async () => {
  let reborn = createRebornState("glue-auto-1", ROWS);
  reborn.player.coachTrust = 80; // a starter plays real minutes, so the shared court is real
  const season = buildSeason(reborn, ROWS);
  let sharedCourt = 0;
  let coop = 0;
  let maxStrength = 50;
  for (let g = 0; g < 5; g++) {
    const out = await playGame(reborn, season, ROWS, { participation: { getMode: () => "auto" }, glue: true });
    reborn = out.reborn;
    assert.ok(out.report.glue, "every auto game carries its glue report");
    const mates = Object.values(reborn.teamplay.mates);
    sharedCourt = mates.reduce((t, m) => t + (m.sharedCourt || 0), 0);
    coop = mates.reduce((t, m) => t + (m.coop || 0), 0);
    maxStrength = Math.max(...mates.map((m) => m.strength));
  }
  assert.ok(sharedCourt >= 5, `five auto games shared the court ${sharedCourt} mate-games`);
  assert.ok(coop >= 1, `real cooperation happened (${coop} counted) without answering anything`);
  assert.ok(maxStrength > 50, `a bond actually grew in auto mode (max ${maxStrength})`);
});

test("17. a big game settles successful cooperation at the clutch rate", async () => {
  let reborn = createRebornState("glue-big-1", ROWS);
  reborn.player.coachTrust = 80;
  const base = { ...buildSeason(reborn, ROWS), league: false };
  const hook = ({ context }) => (context ? { choiceId: context.options.includes("screen") ? "screen" : "pass" } : null);
  let scored = 0;
  let sawBig = false;
  for (let i = 0; i < 8 && scored === 0; i++) {
    const game = { homeId: reborn.player.teamId, awayId: "BOS", po: { round: 1, series: "s1", n: 1 } };
    const out = await playGame(reborn, { ...base, index: i }, ROWS, { onTakeover: hook, participation: { getMode: () => "full" }, glue: true, game });
    reborn = out.reborn;
    assert.equal(out.report.glue?.bigGame, true, "a playoff game is a big game");
    sawBig = true;
    for (const item of out.report.teamplay?.items || []) {
      if (item.kind === "screen" && (item.points || 0) > 0) {
        scored += 1;
        assert.equal(item.delta, 1.0, "a scored screen in a big game settles at the clutch rate");
        assert.equal(item.reason, "highLeverageScored");
      }
    }
  }
  assert.ok(sawBig && scored > 0, "a scored screen came up in a playoff game within 8 tries");
});

test("18. default path: glue off is the game as it was — same report, same determinism", async () => {
  const hook = ({ context }) => (context ? { choiceId: context.options.includes("screen") ? "screen" : "pass" } : null);
  const run = async (opts) => {
    let reborn = createRebornState("glue-default-1", ROWS);
    const season = buildSeason(reborn, ROWS);
    const out = await playGame(reborn, season, ROWS, { onTakeover: hook, participation: { getMode: () => "full" }, ...opts });
    return out;
  };
  const a = await run({});
  const b = await run({ glue: false });
  assert.deepEqual(b.report, a.report, "glue:false is the default call");
  assert.ok(!("glue" in a.report), "off, no glue block");
  const c = await run({});
  assert.deepEqual(c.report.teamplay, a.report.teamplay, "the default game replays identically");
});

test("19. the view: the glue panel shows stages and history, never a weight; the feedback names tonight's reasons", () => {
  const reborn = { teamplay: { mates: {
    a: { name: "甲", nameEn: "A", pos: "C", strength: 78, lastGame: "g1", sharedTeam: 40, sharedCourt: 38, coop: 22, kinds: { screen: 15, spot: 3 } },
    b: { name: "乙", nameEn: "B", pos: "PG", strength: 45, lastGame: "g1", sharedTeam: 3, sharedCourt: 2, coop: 0, kinds: {} },
  } } };
  const html = gluePanelHtml({ reborn, lang: "zh" });
  assert.match(html, /老搭档/);
  assert.match(html, /同队 40 场/);
  assert.match(html, /同场 38 场/);
  assert.match(html, /合作 22 次/);
  assert.match(html, /挡拆搭档/);
  assert.doesNotMatch(html, /78|45/, "no internal weight is shown");
  const lines = describeGlueFeedback({
    bigGame: true,
    links: [{ personId: "a", name: "甲", nameEn: "A", count: 2 }],
    reunion: [{ personId: "a", name: "甲", nameEn: "A" }],
    decayed: [{ personId: "b", name: "乙", nameEn: "B" }],
  }, "zh");
  assert.match(lines.join(" "), /大场面/);
  assert.match(lines.join(" "), /直接连线了 2 次/);
  assert.match(lines.join(" "), /久别重逢/);
  assert.match(lines.join(" "), /慢慢淡去/);
  assert.deepEqual(describeGlueFeedback(null, "zh"), []);
  const moved = describeTeamplayFeedback({ items: [], moved: [{ personId: "a", name: "甲", nameEn: "A", delta: 0.2, reason: "passLink" }] }, "zh");
  assert.match(moved[0], /默契 \+0\.2（直接连线）/);
});

test("20. the glue tilt never changes what the gate asks: same decision, same options, only the teammate named", () => {
  const { sim, hero } = fakeSim();
  const off = buildDecisionContext(sim, hero.id, { coach: null, iq: 60, decisionId: "t|1", routine: true });
  const on = buildDecisionContext(sim, hero.id, { coach: null, iq: 60, decisionId: "t|1", routine: true, mateStrength: { bigA: 20, bigB: 90, wingA: 20, wingB: 90 }, glue: { build: "allround" } });
  assert.deepEqual([...on.options].sort(), [...off.options].sort(), "the option set is the same");
  assert.notEqual(on.offer?.teammateId, off.offer?.teammateId, "only the teammate named changes");
});

test("21. collecting the links changes nothing: the same seeded game plays identically with the collector on and off", async () => {
  // The collector reads the box score around each step; it draws no RNG and writes no sim state. Two fresh sims
  // from the same seed must finish with the same score and the same line for every man on the floor — and the
  // collecting run must still have found real links (a full game has dozens of assists).
  const run = async (collectPasses) => {
    const sim = liveSim(101);
    const me = sim.home.onCourt[0];
    const { passLinks } = await driveGame(sim, me.id, { collectPasses });
    const lines = [...sim.home.roster, ...sim.away.roster].map((p) => [p.id, { ...(p.stats || {}) }]);
    return { score: { ...sim.score }, lines, passLinks };
  };
  const off = await run(false);
  const on = await run(true);
  assert.deepEqual(on.score, off.score, "same final score");
  assert.deepEqual(on.lines, off.lines, "same line for every man");
  assert.equal(off.passLinks.length, 0, "off collects nothing");
  assert.ok(on.passLinks.length > 10, `the collector found real links (${on.passLinks.length})`);
  assert.ok(on.passLinks.every((l) => l.passerId && l.receiverId && l.passerId !== l.receiverId), "every link is one man to another");
});
