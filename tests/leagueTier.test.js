// My Team league strength: a tier only decides which player-seasons the CPU clubs are drawn from. Same engine, fixed for the season, never adapted to the roster.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { PLAYERS, overall, seasonToCard } = await import("../js/data/players.js");
const { buildCareerSpanIndex } = await import("../js/data/careerArc.js");
const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
PLAYERS.push(...ROWS.map(seasonToCard));

const { LEAGUE_TIERS, TIER_ORDER, normalizeTier, tierPool } = await import("../js/engine/leagueTier.js");
const { readTierPref, writeTierPref, TIER_PREF_KEY, FIRST_CHOICE } = await import("../js/myteam/leagueTierPref.js");
const { createSeason } = await import("../js/engine/season.js");
const { autoFillTeam } = await import("../js/engine/draft.js");
const { buildMyTeamSeason } = await import("../js/myteam/mySeason.js");
const { leagueTierPickerHtml, tierName } = await import("../js/ui/leagueTierPicker.js");

const { hashSeed, seededStream } = await import("../js/core/seededRandom.js");
// createSeason draws the CPU clubs with Math.random (not with `seed`): pin it so the same call is the same league.
const mkSeason = (userTeam, extra = {}) => {
  const real = Math.random;
  Math.random = seededStream(hashSeed("league-tier-test"));
  try { return createSeason({ userTeamId: "LAS", userTeamName: "U", userTeam, mode: "modern", year: 2024, seed: 5, ...extra }); } finally { Math.random = real; }
};
const strength = (team) => team.players.map((p) => overall(p)).sort((a, b) => b - a).slice(0, 8).reduce((s, v) => s + v, 0) / 8;
const medianCpu = (st) => {
  const v = Object.keys(st.teams).filter((id) => id !== st.userTeamId).map((id) => strength(st.teams[id])).sort((a, b) => a - b);
  return v[Math.floor(v.length / 2)];
};
const user = autoFillTeam("U", 12, {});
const userTeam = { players: user.players, coach: user.coach };

test("tiers: three, ordered easiest to hardest by a shrinking pool; legends is the pool the league always used; junk is the legacy league", () => {
  assert.deepEqual([...TIER_ORDER], ["development", "professional", "legends"]);
  assert.ok(LEAGUE_TIERS.development.pool > LEAGUE_TIERS.professional.pool && LEAGUE_TIERS.professional.pool > LEAGUE_TIERS.legends.pool);
  assert.equal(LEAGUE_TIERS.legends.pool, 80);
  for (const junk of [undefined, null, "", "easy", 3, {}, "__proto__", "toString"]) assert.equal(normalizeTier(junk), null, String(junk));
  assert.equal(tierPool(null), 80);
  assert.equal(tierPool("development"), LEAGUE_TIERS.development.pool);
  assert.equal(tierPool("professional", 123.9), 123, "a measurement override wins, whole players only");
});

test("preference: never chosen is the middle league; round trip; junk and a broken store fall back and never throw", () => {
  const s = createMemoryStorage();
  assert.equal(readTierPref(s), FIRST_CHOICE);
  assert.equal(FIRST_CHOICE, "professional");
  assert.equal(writeTierPref("legends", s), true);
  assert.equal(readTierPref(s), "legends");
  assert.equal(writeTierPref("nope", s), false);
  assert.equal(readTierPref(s), "legends", "a rejected write leaves the choice alone");
  s.setItem(TIER_PREF_KEY, "garbage");
  assert.equal(readTierPref(s), FIRST_CHOICE);
  const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("full"); } };
  assert.equal(readTierPref(broken), FIRST_CHOICE);
  assert.equal(writeTierPref("legends", broken), false);
  assert.equal(readTierPref(null), FIRST_CHOICE);
  assert.equal(writeTierPref("legends", null), false);
});

test("createSeason: an easier tier really is a weaker league (same seed, same user), and the tier is recorded on the season", () => {
  const med = Object.fromEntries(TIER_ORDER.map((t) => [t, medianCpu(mkSeason(userTeam, { leagueTier: t }))]));
  assert.ok(med.development < med.professional - 1 && med.professional < med.legends - 1, JSON.stringify(med));
  for (const t of TIER_ORDER) assert.equal(mkSeason(userTeam, { leagueTier: t }).leagueTier, t);
  assert.equal(JSON.parse(JSON.stringify(mkSeason(userTeam, { leagueTier: "development" }))).leagueTier, "development", "it survives the save round trip");
});

test("createSeason: no tier is the old league byte for byte (= legends), and a tier is ignored for historical seasons", () => {
  const legacy = mkSeason(userTeam), legends = mkSeason(userTeam, { leagueTier: "legends" });
  assert.equal(legacy.leagueTier, undefined, "an old-style season carries no tier field");
  const ids = (st) => Object.keys(st.teams).sort().map((id) => `${id}:${st.teams[id].players.map((p) => p.id).join(",")}`).join("|");
  assert.equal(ids(legacy), ids(legends));
  const hist = mkSeason(userTeam, { mode: "historical", year: 1996, leagueTier: "development" });
  assert.equal(hist.leagueTier, undefined);
});

test("no adaptive difficulty: the CPU league's strength does not follow the user's roster", () => {
  const stars = ["curryst01", "jordami01", "jamesle01", "duncati01", "onealsh01", "bryanko01", "johnsma02", "birdla01"]
    .map((b) => PLAYERS.filter((p) => p.bref === b).sort((x, y) => overall(y) - overall(x))[0]);
  const weak = [...PLAYERS].sort((a, b) => overall(a) - overall(b)).filter((p, i, all) => all.findIndex((q) => q.bref === p.bref) === i).slice(0, 12);
  const strong = [...stars, ...user.players.slice(0, 4)];
  for (const t of TIER_ORDER) {
    const a = medianCpu(mkSeason({ players: weak, coach: user.coach }, { leagueTier: t })), b = medianCpu(mkSeason({ players: strong, coach: user.coach }, { leagueTier: t }));
    assert.ok(Math.abs(a - b) < 2, `${t}: league median ${a.toFixed(1)} vs ${b.toFixed(1)} for a weak and a stacked user roster`);
  }
});

const seeded = (fn) => { const real = Math.random; Math.random = seededStream(hashSeed("league-tier-test")); try { return fn(); } finally { Math.random = real; } };
const acct = () => ({ id: "acc-a", name: "Zed", playerIds: ["curryst01", "jordami01", "jamesle01", "duncati01", "onealsh01", "bryanko01", "johnsma02", "birdla01", "olajuha01", "garneke01"].map((b) => PLAYERS.filter((p) => p.bref === b).sort((x, y) => overall(y) - overall(x))[0].id), cardMods: {}, gold: 5, tacticId: "pace_space" });

test("buildMyTeamSeason: the chosen tier goes into the league and the season's rules; none chosen records null", () => {
  for (const t of TIER_ORDER) {
    const r = seeded(() => buildMyTeamSeason(acct(), { variant: "quick", seed: 7, leagueTier: t }));
    assert.equal(r.ok, true);
    assert.equal(r.season.leagueTier, t);
    assert.equal(r.season.myTeam.rules.leagueTier, t);
  }
  const none = seeded(() => buildMyTeamSeason(acct(), { variant: "quick", seed: 7 }));
  assert.equal(none.season.myTeam.rules.leagueTier, null);
  assert.equal(none.season.leagueTier, undefined);
  const dev = medianCpu(seeded(() => buildMyTeamSeason(acct(), { variant: "quick", seed: 7, leagueTier: "development" })).season);
  const leg = medianCpu(seeded(() => buildMyTeamSeason(acct(), { variant: "quick", seed: 7, leagueTier: "legends" })).season);
  assert.ok(dev < leg - 5, `development ${dev.toFixed(1)} vs legends ${leg.toFixed(1)}`);
});

test("picker: three radios in both languages, exactly the chosen one is on, and it states that the league does not scale with the team", () => {
  for (const lang of ["zh", "en"]) {
    const html = leagueTierPickerHtml(lang, "legends");
    assert.equal((html.match(/role="radio"/g) || []).length, 3);
    assert.equal((html.match(/aria-checked="true"/g) || []).length, 1);
    assert.match(html, /data-tier="legends"[^>]*>/);
    assert.ok(html.indexOf('aria-checked="true"') < html.indexOf('data-tier="legends"'), "the checked radio is the legends one");
    for (const t of TIER_ORDER) assert.ok(html.includes(tierName(t, lang)), `${lang} ${t}`);
  }
  assert.match(leagueTierPickerHtml("zh", "development"), /成长联盟/);
  assert.match(leagueTierPickerHtml("zh", "development"), /不会自动变强/);
  assert.match(leagueTierPickerHtml("en", "development"), /Development League/);
  assert.match(leagueTierPickerHtml("en", "development"), /do not get stronger/);
  assert.equal((leagueTierPickerHtml("zh", "bogus").match(/aria-checked="true"/g) || []).length, 0, "an unknown value checks nothing instead of lying");
  assert.equal(tierName("bogus", "zh"), "");
});
