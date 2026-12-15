import test from "node:test";
import assert from "node:assert/strict";
import { applyMatchResult, buildStagePods, listPodMatches, progressPodAfterMid, progressPodAfterOpeners } from "../js/engine/careerBracket.js";
import { serializeCareer, reviveCareer, jsonClone } from "../js/data/savegame.js";

/**
 * R27: a fresh 32-team 金币晋级赛/自定义预算轮抽 career was serializing to ~7.9MB and
 * blowing the localStorage quota before a single match was played — because every team
 * object is referenced from `career.team`, `alive[]`, every pod's `teams[]`, and every
 * match's a/b/winner/loser, and a naive JSON.stringify duplicates each shared reference
 * into an independent full copy instead of writing it once. These tests pin the fix
 * (dedupe by bracketId, restore shared identity on revive) directly, with no localStorage
 * involved — serializeCareer/reviveCareer are pure data transforms.
 */
function bigRoster(bracketId, count = 12) {
  // Padded to resemble a real season card's rough size (skills, ratings, etc.)
  return Array.from({ length: count }, (_, i) => ({
    id: `${bracketId}-p${i}`,
    name: `Player ${bracketId}-${i}`,
    pos: ["PG", "SG", "SF", "PF", "C"][i % 5],
    skills: ["dime_dropper", "rainmaker", "lockdown"],
    ratings: { scoring: 80, three: 75, mid: 70, paint: 72, pass: 68, defense: 74, speed: 71 },
    note: "x".repeat(200), // stand-in for the extra bulk real cards carry
  }));
}

function freshBracketCareer(teamCount = 32) {
  const teams = Array.from({ length: teamCount }, (_, i) => {
    const bracketId = i === 0 ? "you" : `cpu-${i}`;
    return { bracketId, name: bracketId, isCpu: bracketId !== "you", players: bigRoster(bracketId) };
  });
  const { pods } = buildStagePods(teams);
  // Simulate the CPU-only half of a round progressing the way syncCareerMatchesFromPods
  // does in real play: finish every opener that doesn't involve "you", which creates
  // winnersMatch/revivalMatch (more shared references to the SAME team objects) before
  // the human has even played their own first game. This is what the real ~7.9MB
  // reproduction case looked like, not a pristine round-1-only bracket.
  for (const pod of pods) {
    if (pod.openerA.a.bracketId !== "you" && pod.openerA.b.bracketId !== "you") {
      applyMatchResult(pod.openerA, pod.openerA.a);
    }
    if (pod.openerB && pod.openerB.a.bracketId !== "you" && pod.openerB.b.bracketId !== "you") {
      applyMatchResult(pod.openerB, pod.openerB.a);
    }
    if (pod.openerA.done && pod.openerB?.done) progressPodAfterOpeners(pod);
    if (pod.winnersMatch && pod.winnersMatch.a.bracketId !== "you" && pod.winnersMatch.b.bracketId !== "you") {
      applyMatchResult(pod.winnersMatch, pod.winnersMatch.a);
    }
    if (pod.revivalMatch && pod.revivalMatch.a.bracketId !== "you" && pod.revivalMatch.b.bracketId !== "you") {
      applyMatchResult(pod.revivalMatch, pod.revivalMatch.a);
    }
    if (pod.winnersMatch?.done && pod.revivalMatch?.done) progressPodAfterMid(pod);
  }
  const you = teams[0];
  return {
    kind: "career",
    gold: 300,
    losses: Object.fromEntries(teams.map((t) => [t.bracketId, 0])),
    used: new Set(["some-player-id"]),
    team: you,
    alive: teams,
    pods,
    roundMatches: [],
    series: null,
    skillInventory: [],
  };
}

test("serializeCareer: a fresh 32-team bracket shrinks dramatically vs. a naive deep clone", () => {
  const career = freshBracketCareer(32);
  const naiveSize = JSON.stringify(jsonClone(career)).length;
  const dedupedSize = JSON.stringify(serializeCareer(career)).length;
  assert.ok(naiveSize > 800_000, `fixture should reproduce real-world bloat (got ${naiveSize} bytes)`);
  // The whole point: should not just be "a bit smaller", should be an order of magnitude down.
  assert.ok(
    dedupedSize < naiveSize / 4,
    `deduped (${dedupedSize}) should be well under 1/4 of naive (${naiveSize})`
  );
});

test("serializeCareer: each team's roster appears exactly once in the payload, not once per bracket slot", () => {
  const career = freshBracketCareer(8);
  const serialized = serializeCareer(career);
  assert.equal(Object.keys(serialized.__teamsById).length, 8, "one entry per distinct bracketId");
  // A player id unique to "you" should show up exactly once in the whole serialized blob,
  // even though "you" appears in alive[], pods[].teams[], and multiple match slots.
  const blob = JSON.stringify(serialized);
  const occurrences = blob.split("you-p0").length - 1;
  assert.equal(occurrences, 1, "the human team's player should be written exactly once");
});

test("reviveCareer round-trips a bracket career with no data loss", () => {
  const career = freshBracketCareer(8);
  const revived = reviveCareer(serializeCareer(career));
  assert.equal(revived.team.bracketId, "you");
  assert.equal(revived.team.players.length, 12);
  assert.equal(revived.alive.length, 8);
  assert.equal(revived.pods.length, career.pods.length);
  assert.ok(revived.used instanceof Set);
  assert.ok(revived.used.has("some-player-id"));
  assert.equal(revived.gold, 300);
});

test("reviveCareer restores (not just preserves) shared object identity for the human team", () => {
  const career = freshBracketCareer(8);
  const revived = reviveCareer(serializeCareer(career));
  const youInAlive = revived.alive.find((t) => t.bracketId === "you");
  assert.equal(revived.team, youInAlive, "c.team and its alive[] slot must be the literal same object");
  // Also check "you" wherever they show up in the pods (either opener match, either side).
  const findYouMatch = (pod) =>
    [pod.openerA, pod.openerB].find((m) => m?.a?.bracketId === "you" || m?.b?.bracketId === "you");
  const youMatch = revived.pods.map(findYouMatch).find(Boolean);
  assert.ok(youMatch, "fixture should have 'you' in one of the opener matches");
  const youInMatch = youMatch.a?.bracketId === "you" ? youMatch.a : youMatch.b;
  assert.equal(youInMatch, revived.team, "the match-slot reference must be the same object as c.team");
});

test("reviveCareer: mutating c.team.players is visible through every other reference to the same team", () => {
  const career = freshBracketCareer(8);
  const revived = reviveCareer(serializeCareer(career));
  revived.team.players.push({ id: "new-signing", name: "New Signing", pos: "C" });
  const youInAlive = revived.alive.find((t) => t.bracketId === "you");
  assert.equal(youInAlive.players.length, 13, "shared reference means the signing shows up everywhere 'you' appears");
});

test("serializeCareer/reviveCareer: missing optional fields (no pods, no series) don't crash", () => {
  const minimal = { kind: "duel", gold: 0, teamA: { bracketId: "a", players: [] }, teamB: { bracketId: "b", players: [] } };
  const revived = reviveCareer(serializeCareer(minimal));
  assert.equal(revived.kind, "duel");
  assert.deepEqual(revived.alive, []);
  assert.deepEqual(revived.pods, []);
  // Fields this function doesn't know about (duel's teamA/teamB) pass through untouched.
  assert.equal(revived.teamA.bracketId, "a");
  assert.equal(revived.teamB.bracketId, "b");
});

test("serializeCareer/reviveCareer: null/undefined career is a safe no-op", () => {
  assert.equal(serializeCareer(null), null);
  assert.equal(reviveCareer(null), null);
});

// B237: the gold-challenge slot wrote `career.field` (all 32 teams) in full next to the side table that already holds them.
test("serializeCareer: `field` is stored once, not a second full copy next to __teamsById", () => {
  const career = { ...freshBracketCareer(32) };
  career.field = career.alive; // the real run: the same team objects
  const withField = serializeCareer(career);
  const without = serializeCareer({ ...career, field: undefined });
  assert.ok(withField.field.every((t) => t && t.__teamRef), "every field entry is a stub");
  assert.ok(JSON.stringify(withField).length - JSON.stringify(without).length < 2_000, "a stubbed field costs a few hundred bytes, not a roster copy each");
  assert.equal(Object.keys(withField.__teamsById).length, 32);
});

test("reviveCareer: field comes back as the same objects as alive (sharing restored); old full-copy saves still load", () => {
  const career = { ...freshBracketCareer(8) };
  career.field = career.alive;
  const revived = reviveCareer(JSON.parse(JSON.stringify(serializeCareer(career))));
  assert.equal(revived.field.length, 8);
  revived.field.forEach((t, i) => assert.equal(t, revived.alive[i], "same object, so a roster change shows in both"));
  // a payload written before this change holds full team copies in `field`
  const old = JSON.parse(JSON.stringify(serializeCareer({ ...career, field: undefined })));
  old.field = JSON.parse(JSON.stringify(career.alive));
  const legacy = reviveCareer(old);
  assert.equal(legacy.field.length, 8);
  assert.equal(legacy.field[0].players.length, career.alive[0].players.length, "full copies pass through untouched");
});

test("serializeCareer: a field team that has left alive[] (eliminated) is still saved and revived", () => {
  const career = { ...freshBracketCareer(8) };
  career.field = [...career.alive];
  const gone = career.alive[3];
  career.alive = career.alive.filter((t) => t !== gone);
  career.pods = []; career.roundMatches = []; // nothing else points at the eliminated team
  const revived = reviveCareer(JSON.parse(JSON.stringify(serializeCareer(career))));
  const back = revived.field.find((t) => t?.bracketId === gone.bracketId);
  assert.ok(back && back.players.length === gone.players.length, "the eliminated team is not lost");
});

// B237 slice 2: `roundMatches` is the same match objects the pods hold, but used to be written a second time in full.
function withRoundMatches(teamCount = 32) {
  const career = freshBracketCareer(teamCount);
  career.field = career.alive;
  for (const m of listPodMatches(career.pods)) {
    m.startersA = career.alive.find((t) => t.bracketId === m.a.bracketId).players.slice(0, 5); // the ten full records a real match carries
    m.startersB = career.alive.find((t) => t.bracketId === m.b.bracketId).players.slice(0, 5);
  }
  career.roundMatches = listPodMatches(career.pods); // exactly what app.js does
  return career;
}
const roundtrip = (c) => reviveCareer(JSON.parse(JSON.stringify(serializeCareer(c))));

test("serializeCareer: roundMatches that ARE the pods' matches are saved as pointers, not a second full copy", () => {
  const career = withRoundMatches(32);
  const saved = serializeCareer(career);
  assert.equal(saved.roundMatches.length, career.roundMatches.length);
  assert.ok(saved.roundMatches.every((m) => Array.isArray(m.__podRef)), "every entry is a pointer");
  const pointerFree = serializeCareer({ ...career, roundMatches: career.roundMatches.map((m) => ({ ...m })) }); // same data, but copies
  const saving = JSON.stringify(pointerFree).length - JSON.stringify(saved).length;
  assert.ok(saving > JSON.stringify(saved.pods).length * 0.8, `the duplicate is gone (saved ${saving} chars; pods are ${JSON.stringify(saved.pods).length})`);
});

test("reviveCareer: pointers resolve to the very match objects the pods hold (and a result set on one shows on the other)", () => {
  const career = withRoundMatches(8);
  const back = roundtrip(career);
  assert.equal(back.roundMatches.length, career.roundMatches.length);
  const podMatches = listPodMatches(back.pods);
  back.roundMatches.forEach((m, i) => assert.equal(m, podMatches[i], `entry ${i} is the pod's own object`));
  assert.equal(back.roundMatches[0].startersA.length, 5, "the content is intact, not just the identity");
  back.roundMatches[0].done = true;
  assert.equal(back.pods[0].openerA.done, true);
  // and saving the revived career again still dedupes (the identity survived the reload), so the slot does not creep back up
  assert.ok(serializeCareer(back).roundMatches.every((m) => Array.isArray(m.__podRef)));
  const again = roundtrip(back);
  const againPods = listPodMatches(again.pods);
  assert.ok(again.roundMatches.every((m, i) => m === againPods[i]));
});

test("serializeCareer: copies, a foreign entry or no pods keep the old full write (nothing is lost or mis-pointed)", () => {
  const career = withRoundMatches(8);
  const copies = serializeCareer({ ...career, roundMatches: career.roundMatches.map((m) => ({ ...m })) });
  assert.ok(copies.roundMatches.every((m) => !("__podRef" in m)), "copies are not identity matches -> full write");
  const foreign = { ...career.roundMatches[0], a: career.alive[1], b: career.alive[2] };
  const mixed = serializeCareer({ ...career, roundMatches: [...career.roundMatches, foreign] });
  assert.ok(mixed.roundMatches.every((m) => !("__podRef" in m)), "one unknown entry makes the whole list fall back");
  assert.equal(roundtrip({ ...career, roundMatches: [...career.roundMatches, foreign] }).roundMatches.length, career.roundMatches.length + 1);
  const flat = serializeCareer({ ...career, pods: [], roundMatches: [career.roundMatches[0]] });
  assert.ok(!("__podRef" in flat.roundMatches[0]), "legacy flat roundMatches (no pods) is written in full");
  assert.equal(roundtrip({ ...career, pods: [], roundMatches: [career.roundMatches[0]] }).roundMatches[0].a.bracketId, career.roundMatches[0].a.bracketId);
});

test("reviveCareer: a save written before this change (full matches, even a null) loads exactly as it did; a dead pointer is dropped", () => {
  const career = withRoundMatches(8);
  const old = JSON.parse(JSON.stringify(serializeCareer({ ...career, roundMatches: career.roundMatches.map((m) => ({ ...m })) })));
  old.roundMatches.push(null);
  const back = reviveCareer(old);
  assert.equal(back.roundMatches.length, career.roundMatches.length + 1);
  assert.equal(back.roundMatches.at(-1), null, "the null entry is kept like before");
  assert.equal(back.roundMatches[0].a.bracketId, career.roundMatches[0].a.bracketId);
  const dead = JSON.parse(JSON.stringify(serializeCareer(career)));
  dead.roundMatches.push({ __podRef: [999, "openerA"] });
  assert.equal(reviveCareer(dead).roundMatches.length, career.roundMatches.length, "a pointer to nothing is dropped, no crash");
});

// B237 slice 3: startersA/B are display-only (scout panel reads name/pos/playPos/season), so the
// serialized copy keeps only those fields instead of ten full player records per pod match.
function richStarter(name, pos, season) {
  return { id: `id-${name}`, name, pos, playPos: pos, season, ovr: 91, ratings: { scoring: 90 }, skills: ["rainmaker"], note: "x".repeat(200) };
}
function withRichStarters() {
  const career = withRoundMatches(8);
  const m = career.pods[0].openerA;
  m.startersA = [richStarter("Alpha", "PG", 1996), richStarter("Beta", "C", 2001)];
  m.startersB = [richStarter("Gamma", "SF", 2016)];
  career.bracketLog = [{ label: "stage", matches: [{ kind: "opener", done: true, startersA: [richStarter("Delta", "SG", 1988)], startersB: null }] }];
  return career;
}

test("serializeCareer: pod starters are slimmed to the display fields (name/pos/playPos/season), order kept", () => {
  const career = withRichStarters();
  const saved = JSON.parse(JSON.stringify(serializeCareer(career)));
  assert.deepEqual(saved.pods[0].openerA.startersA, [
    { name: "Alpha", pos: "PG", playPos: "PG", season: 1996 },
    { name: "Beta", pos: "C", playPos: "C", season: 2001 },
  ]);
  assert.deepEqual(saved.pods[0].openerA.startersB, [{ name: "Gamma", pos: "SF", playPos: "SF", season: 2016 }]);
  assert.deepEqual(saved.bracketLog[0].matches[0].startersA, [{ name: "Delta", pos: "SG", playPos: "SG", season: 1988 }]);
  assert.equal(saved.bracketLog[0].matches[0].startersB, null);
  // the flat roundMatches fallback (copies, not pod identity) is slimmed too
  const flat = JSON.parse(JSON.stringify(serializeCareer({ ...career, roundMatches: career.roundMatches.map((x) => ({ ...x })) })));
  assert.ok(flat.roundMatches.every((x) => [...(x.startersA || []), ...(x.startersB || [])].every((p) => !("ratings" in p) && !("note" in p) && !("id" in p))));
});

test("serializeCareer: slimming starters does not mutate the live career", () => {
  const career = withRichStarters();
  const liveA = career.pods[0].openerA.startersA;
  serializeCareer(career);
  assert.equal(career.pods[0].openerA.startersA, liveA, "same array object");
  assert.equal(liveA[0].ratings.scoring, 90, "full record still on the live match");
  assert.equal(career.bracketLog[0].matches[0].startersA[0].ovr, 91);
});

test("reviveCareer: an old save with full starter records loads unchanged; re-saving slims instead of re-inflating", () => {
  const career = withRichStarters();
  const old = JSON.parse(JSON.stringify(serializeCareer(career)));
  old.pods[0].openerA.startersA = JSON.parse(JSON.stringify(career.pods[0].openerA.startersA)); // pre-slice-3 payload
  const back = reviveCareer(old);
  assert.equal(back.pods[0].openerA.startersA[0].ratings.scoring, 90, "full records pass through untouched");
  const resaved = JSON.parse(JSON.stringify(serializeCareer(back)));
  assert.deepEqual(resaved.pods[0].openerA.startersA, [
    { name: "Alpha", pos: "PG", playPos: "PG", season: 1996 },
    { name: "Beta", pos: "C", playPos: "C", season: 2001 },
  ]);
  // save -> load -> save is stable: the second save is byte-identical in the starters, no creep back up
  const again = JSON.parse(JSON.stringify(serializeCareer(reviveCareer(resaved))));
  assert.deepEqual(again.pods[0].openerA.startersA, resaved.pods[0].openerA.startersA);
  assert.equal(JSON.stringify(again).length, JSON.stringify(resaved).length);
});

test("serializeCareer/reviveCareer: null and missing starters stay null and missing", () => {
  const career = withRichStarters();
  career.pods[0].openerA.startersA = null;
  delete career.pods[0].openerA.startersB;
  const saved = JSON.parse(JSON.stringify(serializeCareer(career)));
  assert.equal(saved.pods[0].openerA.startersA, null);
  assert.ok(!("startersB" in saved.pods[0].openerA), "missing stays missing");
  const back = reviveCareer(saved);
  assert.equal(back.pods[0].openerA.startersA, null);
  assert.ok(!("startersB" in back.pods[0].openerA));
});
