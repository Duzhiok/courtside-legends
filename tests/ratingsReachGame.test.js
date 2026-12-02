/**
 * Every path that moves a card's ratings must move what the ENGINE reads with them (data/prospectCard.js followRatings): the zone percentages and the
 * sub-attributes. Found by the Reborn growth audit (scripts/measure/stale-derived.mjs): +15 rebound changed nothing in a game, +15 shooting a fifth of
 * what it should. This pins the OTHER paths: My Team stars / growth / camps, Career offseason growth and plans, ageing without history, in-season
 * Career growth (applyRatingChanges), and the skill that boosts physical ratings. Reborn's own path is tests/rebornFollowRatings.test.js.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyCardMods } from "../js/data/account.js";
import { GROWTH_PATHS } from "../js/data/growthPaths.js";
import { applyRatingChanges } from "../js/data/prospectCard.js";
import { SKILL_PACKS, applySkillAttributeBoosts } from "../js/data/skills.js";
import { advancePlayerOneYear, developLeagueRosters, invalidateDevelopLadder } from "../js/engine/develop.js";
import { installRealCards, realCards } from "./helpers/realGame.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const row = ROWS.find((r) => r.season === 2001 && ROWS.some((x) => x.bref === r.bref && x.season === 2002) && Number(r.mpg) >= 24);
const [now, next] = realCards(row.bref).filter((c) => [2001, 2002].includes(Number(c.season)));
installRealCards(row.bref);
invalidateDevelopLadder();

test("My Team: stars reach the percentages and sub-attributes the engine reads", () => {
  const starred = applyCardMods(now, { merges: 5 });
  assert.equal(starred.three, now.three + 5);
  assert.ok(starred.threeFg > now.threeFg && starred.paintFg > now.paintFg, "a five-star card shoots better, not only rates better");
  assert.ok(starred.offReb >= now.offReb && starred.defReb > now.defReb, "and rebounds better");
});

test("My Team: a training camp bonus and a growth path reach the engine too", () => {
  const camp = applyCardMods(now, { training: { attrs: { rebound: 5, three: 5 } } });
  assert.ok(camp.defReb > now.defReb && camp.threeFg > now.threeFg, "training camp");
  const path = Object.keys(GROWTH_PATHS)[0];
  const grown = applyCardMods(now, { growth: { path, levels: 4 } });
  const touched = GROWTH_PATHS[path].attrs.find((a) => grown[a] > now[a]);
  assert.ok(touched, "the path raised a rating");
  assert.notDeepEqual([grown.threeFg, grown.midFg, grown.paintFg, grown.defReb, grown.perimDef, grown.handle], [now.threeFg, now.midFg, now.paintFg, now.defReb, now.perimDef, now.handle], "and something the engine reads moved with it");
});

test("Career offseason: carried growth and a development plan reach the engine on top of the real next card", () => {
  const season = { year: 2001, userTeamId: "USER", teams: { USER: { players: [{ ...now, morale: 50, intangibles: {} }] } }, playerSeason: {} };
  developLeagueRosters(season, { rng: () => 0.5, growth: { [row.bref]: { year: 2001, xp: 0, levels: 3, deltas: { rebound: 4, three: 4 } } }, developmentPlans: {} });
  const evolved = season.teams.USER.players[0];
  assert.equal(evolved.season, 2002, "he moved on to his next real card");
  assert.ok(evolved.rebound > next.rebound && evolved.three > next.three, "the carried growth is on the ratings");
  assert.ok(evolved.defReb > next.defReb && evolved.threeFg > next.threeFg, "and on what the engine reads");
});

test("Career: a player with no later real card ages in the percentages as well as the ratings", () => {
  const old = { ...now, bref: "nobody-in-the-ladder", age: 34, season: 2001, skills: [] };
  const aged = advancePlayerOneYear(old, { rng: () => 0.5 });
  assert.ok(aged.speed < old.speed, "his legs went");
  assert.ok(aged.perimDef < old.perimDef, "and the perimeter defence the engine reads went with them");
});

test("Career in-season growth: applyRatingChanges moves ratings and what the engine reads", () => {
  const card = { ...now };
  applyRatingChanges(card, { rebound: now.rebound + 3, three: now.three + 3 });
  assert.equal(card.rebound, now.rebound + 3);
  assert.ok(card.defReb > now.defReb && card.threeFg > now.threeFg);
  assert.equal(applyRatingChanges({ ...now }, {}).threeFg, now.threeFg, "no change, no effect");
});

test("the skill that boosts physical ratings reaches rebounding and speed-driven defence", () => {
  const [id] = Object.entries(SKILL_PACKS).find(([, pack]) => pack.attributeBoost) || [];
  assert.ok(id, "there is a skill with an attribute boost");
  const boosted = applySkillAttributeBoosts({ ...now, skills: [id] });
  assert.ok(boosted.rebound > now.rebound);
  assert.ok(boosted.defReb > now.defReb && boosted.offReb > now.offReb, "+10% rebound now reaches the boards");
  assert.equal(applySkillAttributeBoosts(boosted).defReb, boosted.defReb, "calling twice does not stack");
});
