import test from "node:test";
import assert from "node:assert/strict";
import { beginCareerDraft, createLeagueCareer, makeCareerDraftPick } from "../js/modes/leagueCareer.js";
import { advanceDraftToUserPick, createDraftState } from "../js/engine/leagueDraft.js";
import { consensusView, SCOUTING_RULE } from "../js/engine/draftScouting.js";
import { overall } from "../js/data/players.js";
import {
  careerDraftSeed,
  scoutingBoard,
  scoutingBudget,
  scoutingClass,
  scoutProspect,
} from "../js/modes/careerScouting.js";

function season({ phase = "regular", games = 0, userTeamId = "B", year = 2030 } = {}) {
  const ids = ["A", "B", "C", "D", "E", "F"];
  return {
    phase,
    year,
    userTeamId,
    league: { teamIds: ids },
    teams: Object.fromEntries(ids.map((id) => [id, { id, players: [] }])),
    standings: Object.fromEntries(ids.map((id, index) => {
      const w = Math.floor(games / 2) + (index % 2);
      return [id, { w: Math.min(w, games), l: games - Math.min(w, games), pf: 0, pa: 0 }];
    })),
    freeAgents: [],
  };
}

function career(overrides = {}, seasonOptions = {}) {
  return createLeagueCareer({
    kind: "franchise",
    role: "GM",
    careerId: "scout-career",
    season: season(seasonOptions),
    ...overrides,
  });
}

test("the class scouted during the season is exactly the class the draft draws, and the draft is stamped", () => {
  const before = career({}, { phase: "done", games: 82 });
  const preview = scoutingClass(before);
  assert.equal(preview.live, false);
  assert.equal(preview.seed, careerDraftSeed(before));
  const started = beginCareerDraft(before);
  const draft = started.management.draft;
  assert.equal(draft.scouting, SCOUTING_RULE);
  const drawn = [...draft.selections.map((s) => s.prospectId), ...draft.prospects.map((p) => p.prospectId)].sort();
  assert.deepEqual(drawn, preview.prospects.map((p) => p.prospectId).sort());

  const live = scoutingClass(started);
  assert.equal(live.live, true);
  assert.deepEqual(live.prospects.map((p) => p.prospectId), draft.prospects.map((p) => p.prospectId));
});

test("points come only from games played; spending is derived; the save holds only levels", () => {
  const early = career({}, { games: 0 });
  assert.deepEqual(scoutingBudget(early), { earned: 2, spent: 0, available: 2 });
  const late = career({}, { games: 40 });
  assert.equal(scoutingBudget(late).earned, 7);

  const id = scoutingClass(late).prospects[0].prospectId;
  let next = scoutProspect(late, id);
  next = scoutProspect(next, id);
  assert.deepEqual(next.management.scouting, { year: 2030, levels: { [id]: 2 }, workouts: {}, interviews: {} });
  assert.deepEqual(scoutingBudget(next), { earned: 7, spent: 3, available: 4 });
  const other = scoutingClass(late).prospects[1].prospectId;
  next = scoutProspect(scoutProspect(next, other), other);
  assert.equal(scoutingBudget(next).available, 1);
  const frozen = structuredClone(next);
  assert.throws(() => scoutProspect(next, id), /not enough/, "level 3 costs 3, only 1 left");
  assert.deepEqual(next, frozen, "a refused scout changes nothing");
  assert.equal(late.management.scouting, undefined, "the input career is never mutated");
});

test("refusals: fully scouted, unknown prospect, finished draft, no permission", () => {
  const rich = career({}, { games: 82 });
  const id = scoutingClass(rich).prospects[0].prospectId;
  let next = rich;
  for (let i = 0; i < 3; i++) next = scoutProspect(next, id);
  assert.throws(() => scoutProspect(next, id), /fully scouted/);
  assert.throws(() => scoutProspect(rich, "generated-1900-0"), /not in the class/);

  const player = career({ role: "PLAYER" }, { games: 82 });
  assert.throws(() => scoutProspect(player, id), /draft|permission/i);
  assert.equal(scoutingBoard(player).canScout, false);
  const coach = career({ role: "COACH" }, { games: 82 });
  assert.equal(scoutingBoard(coach).canScout, true, "the coach suggests picks, so he may scout");
});

test("last season's levels do not count this year, and damaged levels cannot mint points", () => {
  const stale = career({}, { games: 0 });
  stale.management.scouting = { year: 2029, levels: { whoever: 3 } };
  assert.deepEqual(scoutingBudget(stale), { earned: 2, spent: 0, available: 2 });
  const damaged = career({}, { games: 0 });
  damaged.management.scouting = { year: 2030, levels: { a: -9, b: "lots", c: 99 } };
  assert.equal(scoutingBudget(damaged).available, 0, "B322: overspent blocks at zero, never negative");
});

test("scouting carries into the draft board, and the board sorts by the front office's bands, never the truth", () => {
  let gm = career({}, { phase: "done", games: 82 });
  const board0 = scoutingBoard(gm);
  const target = board0.rows.at(-1).prospect.prospectId;
  for (let i = 0; i < 3; i++) gm = scoutProspect(gm, target);
  const board = scoutingBoard(gm);
  const row = board.rows.find((r) => r.prospect.prospectId === target);
  assert.equal(row.report.level, 3);
  assert.equal(row.nextCost, null);
  for (let i = 1; i < board.rows.length; i++) {
    assert.ok(board.rows[i - 1].report.potential.max >= board.rows[i].report.potential.max);
  }
  const started = beginCareerDraft(gm);
  assert.deepEqual(started.management.scouting, gm.management.scouting, "the draft keeps the season's scouting");
});

test("CPU picks: a scouted draft drafts on the public consensus; an unstamped draft keeps the legacy score", () => {
  const base = season({ phase: "done", games: 82, userTeamId: "Z" });
  const seed = "cpu-check";
  const firstPick = (scouting) => {
    const draft = advanceDraftToUserPick(createDraftState({ season: base, seed, rounds: 1, ...(scouting ? { scouting } : {}) }), base);
    return { draft, first: draft.selections[0] };
  };
  const legacy = firstPick(null);
  const legacyPool = createDraftState({ season: base, seed, rounds: 1 }).prospects;
  const legacyBest = Math.max(...legacyPool.map((p) => overall(p.player) * 10 + p.potential * 2));
  const legacyFirst = legacyPool.find((p) => p.prospectId === legacy.first.prospectId);
  assert.equal(overall(legacyFirst.player) * 10 + legacyFirst.potential * 2, legacyBest);
  assert.equal(legacy.draft.scouting, undefined);

  const scouted = firstPick(SCOUTING_RULE);
  const scoutedPool = createDraftState({ season: base, seed, rounds: 1, scouting: SCOUTING_RULE }).prospects;
  const score = (p) => { const v = consensusView(p, { seed }); return v.current * 10 + v.potential * 2; };
  const scoutedFirst = scoutedPool.find((p) => p.prospectId === scouted.first.prospectId);
  assert.equal(score(scoutedFirst), Math.max(...scoutedPool.map(score)));
});

test("a draft opened before B271 (no stamp) shows nothing to scout and still drafts", () => {
  const started = beginCareerDraft(career({}, { phase: "done", games: 82 }));
  delete started.management.draft.scouting;
  assert.equal(scoutingClass(started), null);
  const picked = makeCareerDraftPick(started, started.management.draft.prospects[0].prospectId);
  assert.ok(picked.management.draft.selections.length > started.management.draft.selections.length);
});
