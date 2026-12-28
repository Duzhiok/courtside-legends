/** GM4-S1 (B278): the pure contract rules: stamping, who is up, and the answer a man gives when his deal runs out. */
import test from "node:test";
import assert from "node:assert/strict";
import { CONTRACT_TUNING, contractStance, renewedContract } from "../js/career/contracts.js";
import { CONTRACT_RULE, contractYears, isExpiring, newContract, stampContracts, termYears } from "../js/engine/contractTerms.js";
import { playerNeeds } from "../js/engine/playerNeeds.js";
import { card, career, withFocus, withLeagueMinutes } from "./helpers/lockerRoomFixture.js";

const ROOM = (c) => c.season.teams.T3.players;
const promise = (bref, kind, status, madeGame = 10, madeYear = 2030) => ({ id: `${bref}@${madeGame}`, bref, kind, status, madeGame, madeYear });
function stance(c, player, promises = []) {
  return contractStance({ season: c.season, player, roster: ROOM(c), promises });
}
/** A club 10-30 after 40 games with a title-minded star (p0, 33, a winner): the man who walks off a losing club. */
const losingClub = () => career({ games: 40, left: 42, wins: 10, titleStar: true });
const star = (c) => ROOM(c)[0];

test("a man's years left are the same every time and come from his age band", () => {
  const young = { bref: "kid", age: 21 };
  const old = { bref: "vet", age: 36 };
  assert.equal(contractYears(young, "s"), contractYears(young, "s"));
  const seen = (c) => new Set(Array.from({ length: 60 }, (_, i) => contractYears({ ...c, bref: `${c.bref}${i}` }, "s")));
  assert.deepEqual([...seen(young)].sort(), [2, 3, 4]);
  assert.deepEqual([...seen(old)].sort(), [1, 2]);
  assert.notEqual(
    Array.from({ length: 40 }, (_, i) => contractYears({ bref: `m${i}`, age: 27 }, "a")).join(),
    Array.from({ length: 40 }, (_, i) => contractYears({ bref: `m${i}`, age: 27 }, "b")).join(),
    "another career draws different years",
  );
});

test("stamping gives every man a deal, in place, keeping a drafted rookie's own", () => {
  const c = career();
  const rookie = newContract({ year: 2029, years: 4, salary: 55 });
  ROOM(c)[3].contract = { ...rookie, kind: "rookie-scale" };
  const season = c.season;
  const back = stampContracts(season, "career-1", () => 100);
  assert.equal(back, season, "stamped in place: the career and the app share one season object");
  assert.equal(season.contractRule, CONTRACT_RULE);
  for (const team of Object.values(season.teams)) {
    for (const player of team.players) {
      assert.ok(player.contract, player.bref);
      assert.ok(player.contract.yearsRemaining >= 1 && player.contract.yearsRemaining <= 4);
    }
  }
  const plain = ROOM(c)[0].contract;
  assert.deepEqual({ kind: plain.kind, signedYear: plain.signedYear, salary: plain.salary }, { kind: "standard", signedYear: 2029, salary: 100 });
  assert.equal(ROOM(c)[3].contract.kind, "rookie-scale");
  const before = JSON.stringify(season);
  stampContracts(season, "another-seed", () => 1);
  assert.equal(JSON.stringify(season), before, "stamping twice changes nothing");
});

test("who is up: the last year of a deal, and never a man signed this very year", () => {
  assert.equal(isExpiring({ contract: { yearsRemaining: 1, signedYear: 2029 } }, 2030), true);
  assert.equal(isExpiring({ contract: { yearsRemaining: 2, signedYear: 2029 } }, 2030), false);
  assert.equal(isExpiring({ contract: { yearsRemaining: 1, signedYear: 2030 } }, 2030), false, "his first step is skipped, so he is not up yet");
  assert.equal(isExpiring({ contract: { yearsRemaining: 0, signedYear: 2026 } }, 2030), false, "an old zero-year husk is not a decision");
  assert.equal(isExpiring({}, 2030), false);
});

/** A card at `age` whose focus does NOT include `need` (so the age band alone decides, never a lucky jitter). */
function withoutFocus(need, age) {
  for (let i = 0; i < 400; i += 1) {
    const candidate = { ...card(`y${i}`, 70), age };
    if (!playerNeeds(candidate, { overall: 70 }).focus.includes(need)) return candidate;
  }
  throw new Error(`every card stands out for ${need}`);
}

test("the length of the deal he asks for follows his age, and a man who values stability asks one more year", () => {
  assert.equal(termYears(withoutFocus("stability", 22)), 4);
  assert.equal(termYears(withoutFocus("stability", 28)), 3);
  assert.equal(termYears(withoutFocus("stability", 31)), 2);
  assert.equal(termYears(withoutFocus("stability", 37)), 1, "a man near the end is not asked for a longer deal");
  const steady = withFocus("stability", { extra: { age: 31, personality: { calm: 100 } } });
  assert.equal(termYears(steady), 3);
  const steadyOld = withFocus("stability", { extra: { age: 38, personality: { calm: 100 } } });
  assert.equal(termYears(steadyOld), 1, "even a man who wants stability is not given a year past the end");
});

test("early in the season nobody is judged, whatever the record", () => {
  const c = career({ games: 12, left: 70, wins: 1, titleStar: true });
  const answer = stance(c, star(c));
  assert.equal(answer.early, true);
  assert.equal(answer.stays, true);
  assert.deepEqual(answer.reasons, []);
});

test("a title-minded man leaves a club that finishes losing, and says why with the real record", () => {
  const c = losingClub();
  const answer = stance(c, star(c));
  assert.equal(answer.stays, false);
  assert.deepEqual(answer.reasons, [{ code: "losing", w: 10, l: 30 }]);
  assert.equal(answer.markup, 1, "a man who leaves has no price");
});

test("the same man stays when the club wins", () => {
  const c = career({ games: 40, left: 42, wins: 24, titleStar: true });
  assert.equal(stance(c, star(c)).stays, true);
  assert.equal(CONTRACT_TUNING.losingPct, 0.45);
  const edge = career({ games: 40, left: 42, wins: 17, titleStar: true }); // 17-23 is .425: under the line
  assert.equal(stance(edge, star(edge)).stays, false);
  const line = career({ games: 40, left: 42, wins: 18, titleStar: true }); // 18-22 is exactly .450: not under it
  assert.equal(stance(line, star(line)).stays, true);
});

test("a kept reinforcement promise this season answers every title-minded man; a broken one does not, and costs trust on top", () => {
  const c = losingClub();
  assert.equal(stance(c, star(c), [promise("someone-else", "reinforce", "fulfilled")]).stays, true, "the club delivered its plan, whoever asked");
  const broken = stance(c, star(c), [promise(star(c).bref, "reinforce", "broken")]);
  assert.equal(broken.stays, false);
  assert.deepEqual(broken.reasons.map((r) => r.code), ["broken", "losing"]);
  assert.equal(stance(c, star(c), [promise("someone-else", "reinforce", "fulfilled", 10, 2029)]).stays, false, "last year's kept promise does not count");
});

test("a promise broken to him walks him out even on a winning club, unless a later one was kept", () => {
  const c = career({ games: 40, left: 42, wins: 30 });
  const man = ROOM(c)[2];
  const lost = promise(man.bref, "minutes", "broken", 10);
  const out = stance(c, man, [lost]);
  assert.equal(out.stays, false);
  assert.deepEqual(out.reasons, [{ code: "broken", kind: "minutes" }]);
  assert.equal(stance(c, man, [lost, promise(man.bref, "minutes", "fulfilled", 20)]).stays, true, "made good by a later kept promise");
  assert.equal(stance(c, man, [promise(man.bref, "minutes", "fulfilled", 5), lost]).stays, false, "a kept promise from BEFORE the broken one repairs nothing");
  assert.equal(stance(c, man, [promise(man.bref, "minutes", "broken", 10, 2029)]).stays, true, "last season's broken promise is not this season's");
  assert.equal(stance(c, ROOM(c)[3], [lost]).stays, true, "a promise broken to someone else is his own business");
});

test("a young man who wants to grow leaves when he is not playing, and stays when he plays or was kept his promise", () => {
  const kidCard = withFocus("development", { not: ["championship"], base: 50, extra: { age: 20 } });
  const mk = (mpg) => {
    const c = withLeagueMinutes(career({ games: 40, left: 42, wins: 24, minutes: { 9: mpg } }));
    ROOM(c)[9] = { ...kidCard, id: ROOM(c)[9].id, bref: ROOM(c)[9].bref, name: ROOM(c)[9].name };
    return c;
  };
  const buried = mk(2);
  const kid = ROOM(buried)[9];
  const gone = stance(buried, kid);
  assert.equal(gone.stays, false);
  assert.equal(gone.reasons[0].code, "benched");
  assert.ok(gone.reasons[0].actual < gone.reasons[0].wanted);
  assert.equal(stance(buried, kid, [promise(kid.bref, "minutes", "fulfilled")]).stays, true);
  const playing = mk(14);
  assert.equal(stance(playing, ROOM(playing)[9]).stays, true);
});

test("B401: the contract reads the role gap against his league, not the fixed lines: the same 12 minutes walks a man out of a fast league and keeps him in a slow one", () => {
  const grower = withFocus("development", { not: ["championship"], base: 66, extra: { age: 24 } });
  const mk = (pace) => {
    const c = withLeagueMinutes(career({ games: 40, left: 42, wins: 24, minutes: { 6: 12 } }), { pace });
    // His character is seeded by his own id, so he keeps it and the minutes row of the man he replaces moves to him.
    const row = `T3:${ROOM(c)[6].id}`;
    c.season.playerSeason[`T3:${grower.id}`] = c.season.playerSeason[row];
    delete c.season.playerSeason[row];
    ROOM(c)[6] = grower;
    return c;
  };
  const fast = mk([30, 30, 30, 30, 30, 22, 24, 24, 5, 5]);
  const out = stance(fast, ROOM(fast)[6]);
  assert.equal(out.stays, false);
  assert.deepEqual(out.reasons.map((r) => r.code), ["benched"]);
  assert.deepEqual([out.reasons[0].actual, out.reasons[0].wanted], [12, 24], "the reason carries what men at his rank get, so the panel can say it");
  const slow = mk([30, 30, 30, 30, 30, 22, 16, 16, 5, 5]);
  assert.equal(stance(slow, ROOM(slow)[6]).stays, true);
  assert.equal(stance(fast, ROOM(fast)[6], [promise(ROOM(fast)[6].bref, "minutes", "fulfilled")]).stays, true, "a kept minutes promise still answers it");
});

test("a veteran on the bench does not walk over minutes: only a man whose own character is about growing does", () => {
  const c = career({ games: 40, left: 42, wins: 24, minutes: { 6: 2 } });
  const bench = ROOM(c)[6];
  assert.equal(playerNeeds(bench, { overall: 66 }).focus.includes("development"), false);
  assert.equal(stance(c, bench).stays, true);
});

test("what he costs: a money-minded man asks more, a loyal one less, a man who walks has no price", () => {
  const c = career({ games: 40, left: 42, wins: 24 });
  const money = withFocus("financial", { not: ["championship", "development", "loyalty"], extra: { personality: { ego: 100, team: 0 } } });
  const loyal = withFocus("loyalty", { not: ["championship", "development", "financial"], extra: { age: 34, personality: { calm: 100, team: 100 } } });
  const m = stance(c, money);
  assert.deepEqual([m.stays, m.markup, m.tags], [true, CONTRACT_TUNING.financialMarkup, ["financial"]]);
  const l = stance(c, loyal);
  assert.deepEqual([l.stays, l.markup, l.tags], [true, CONTRACT_TUNING.loyalDiscount, ["loyal"]]);
  const lost = promise(money.bref, "minutes", "broken", 10);
  const gone = stance(c, money, [lost]);
  assert.deepEqual([gone.stays, gone.markup, gone.tags], [false, 1, []]);
});

test("the new deal: a man who stays signs for his asking length at his price, a man who walks gets none, and the CPU always renews into real years", () => {
  const man = { bref: "m", age: 27, salary: 200 };
  const stays = { stays: true, markup: 1.15, years: 3 };
  assert.deepEqual(renewedContract(man, { year: 2030, seed: 1, stance: stays }), { kind: "standard", signedYear: 2030, salary: 230, years: 3, yearsRemaining: 3 });
  assert.equal(renewedContract(man, { year: 2030, seed: 1, stance: { stays: false, markup: 1, years: 3 } }), null);
  const cpu = renewedContract(man, { year: 2030, seed: 1 });
  assert.equal(cpu.salary, 200);
  assert.ok([1, 2, 3, 4].includes(cpu.yearsRemaining) && cpu.yearsRemaining === cpu.years);
  assert.deepEqual(cpu, renewedContract(man, { year: 2030, seed: 1 }), "the same every time");
});
