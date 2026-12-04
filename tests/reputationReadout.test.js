// Player Reborn reputation #12, S1 first slice (?exp=rep): a pure derived
// readout — role + honours + milestones + rivals — on the player card and
// in a panel. No new field, no settle, no engine change; a rookie with
// nothing yet shows his role only, never fabricated fame.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { experimentOn } from "../js/core/experiments.js";
import { reputationLine, reputationReadout } from "../js/reborn/reputation.js";
import { rebornIdentityHtml, reputationPanelHtml } from "../js/ui/reborn/rebornView.js";
import { createRebornState, buildPlayerCard } from "../js/reborn/identity.js";

const ROWS = JSON.parse(
  readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8"),
).players;

/** One log line; the defaults are a DNP (dressed, no minutes, no line). */
const g = (game, { year = 1997, opp = "LAL", min = 0, pts = 0, reb = 0, ast = 0, stl = 0, blk = 0, started = false, won = false, po = null } = {}) =>
  ({ year, game, gameId: `g${year}-${game}`, started, opp, home: true, min, pts, reb, ast, stl, blk, won, ...(po ? { po } : {}) });

/** A bare run whose log is exactly `entries` (no engine, no bracket). */
const logged = (entries, extra = {}) => ({ seed: "rep-test", player: { teamId: "LAL", coachTrust: 25, seasonYear: 1997, seasonLog: entries }, timeline: { events: [] }, ...extra });

/** A stored honour, as settlePlayoffSeason writes it (only type/year/teamId are read here). */
const honor = (type, year) => ({ id: `${type}:${year}`, type, year, teamId: "LAL", finals: { oppId: "BOS", wins: 4, losses: 2 } });

/** A rival with `meetings` games, `wins` of them won, last met in `lastYear`. */
const rival = (name, nameEn, meetings, wins, lastYear) => ({
  bref: "rival01", name, nameEn, pos: "F", origin: "auto", reason: "repeated",
  since: { year: lastYear, game: 1, gameId: "g1" },
  games: Array.from({ length: meetings }, (_, i) => ({ gameId: `g${i}`, year: lastYear, game: i + 1, won: i < wins })),
});

const memory = (json = "[]") => {
  let value = json;
  return { getItem: () => value, setItem: (_, v) => { value = v; }, removeItem: () => { value = "[]"; } };
};

test("the experiment registers: ?exp=rep turns it on, ?exp=off clears it, an unknown name never does", () => {
  assert.equal(experimentOn("rep", { search: "?exp=rep", storage: memory() }), true);
  assert.equal(experimentOn("rep", { search: "?exp=off", storage: memory('["rep"]') }), false);
  assert.equal(experimentOn("rep", { search: "?exp=typo", storage: memory() }), false);
});

test("a rookie with nothing yet shows his role only, never fabricated fame", () => {
  const reborn = logged([]);
  const r = reputationReadout(reborn);
  assert.equal(r.role, "garbage", "trust 25 is the camp start: garbage time");
  assert.deepEqual(r.championships, []);
  assert.deepEqual(r.finalsLosses, []);
  assert.deepEqual(r.firsts, []);
  assert.deepEqual(r.totals, { games: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0 });
  assert.deepEqual(r.rivals, []);
  assert.equal(reputationLine(reborn, "zh"), "声望：垃圾时间");
  assert.equal(reputationLine(reborn, "en"), "Reputation: Garbage time");
  assert.equal(reputationPanelHtml({ reborn, lang: "zh" }), "", "nothing but a role: no panel, the identity line carries it");
});

test("a champion's honours are in the readout and the line, in both languages", () => {
  const reborn = logged([g(1, { min: 20, pts: 12, started: true, won: true })], { honors: [honor("champion", 2024), honor("champion", 2025)] });
  const r = reputationReadout(reborn);
  assert.deepEqual(r.championships, [{ year: 2024, teamId: "LAL" }, { year: 2025, teamId: "LAL" }]);
  assert.equal(reputationLine(reborn, "zh"), "声望：垃圾时间 · 总冠军 ×2（2024、2025） · 生涯 1 场 12 分");
  assert.equal(reputationLine(reborn, "en"), "Reputation: Garbage time · Champion ×2 (2024, 2025) · 1 career games, 12 pts");
  const panel = reputationPanelHtml({ reborn, lang: "zh" });
  assert.ok(panel.includes("荣誉") && panel.includes("2024 年总冠军") && panel.includes("2025 年总冠军"));
  assert.ok(panel.includes("首次登场") && panel.includes("生涯 1 场 · 12 分"), "the same milestones as the milestones panel");
});

test("a Finals loss is an honour too, and it is not a title", () => {
  const reborn = logged([g(1, { min: 20, pts: 8 })], { honors: [honor("finalist", 2024)] });
  const r = reputationReadout(reborn);
  assert.deepEqual(r.championships, []);
  assert.deepEqual(r.finalsLosses, [{ year: 2024, teamId: "LAL" }]);
  assert.equal(reputationLine(reborn, "zh"), "声望：垃圾时间 · 总决赛落败 ×1 · 生涯 1 场 8 分");
  assert.ok(reputationPanelHtml({ reborn, lang: "en" }).includes("2024 Finals loss"));
  assert.ok(!reputationLine(reborn, "zh").includes("总冠军"), "a loss is never written as a title");
});

test("milestones present: firsts and career totals feed the readout", () => {
  const entries = [];
  for (let i = 1; i <= 12; i++) entries.push(g(i, { min: 20, pts: 9, started: i > 1, won: i === 3 }));
  const r = reputationReadout(logged(entries));
  assert.ok(r.firsts.some((m) => m.id === "first-appearance"), "the firsts ride along");
  assert.ok(r.firsts.some((m) => m.id === "first-start"));
  assert.equal(r.totals.games, 12);
  assert.equal(r.totals.pts, 108);
  assert.equal(reputationLine(logged(entries), "zh"), "声望：垃圾时间 · 生涯 12 场 108 分");
  const panel = reputationPanelHtml({ reborn: logged(entries), lang: "en" });
  assert.ok(panel.includes("First appearance") && panel.includes("12 career games · 108 points"));
});

test("an active rival is in the readout with his head-to-head; a dormant one is not", () => {
  const active = rival("勒布朗·詹姆斯", "LeBron James", 5, 3, 1997);
  const dormant = rival("迈克尔·乔丹", "Michael Jordan", 4, 4, 1993); // last met 4 seasons ago
  const reborn = logged([g(1, { min: 20, pts: 10 })], { rivalries: { version: 1, watch: {}, rivals: [active, dormant] } });
  const r = reputationReadout(reborn);
  assert.equal(r.rivals.length, 1, "the dormant rival holds no slot in the readout");
  assert.deepEqual(r.rivals[0], { name: "勒布朗·詹姆斯", nameEn: "LeBron James", meetings: 5, wins: 3, losses: 2 });
  assert.equal(reputationLine(reborn, "zh"), "声望：垃圾时间 · 生涯 1 场 10 分 · 宿敌勒布朗·詹姆斯（3胜2负）");
  assert.equal(reputationLine(reborn, "en"), "Reputation: Garbage time · 1 career games, 10 pts · rival LeBron James (3-2)");
  const panel = reputationPanelHtml({ reborn, lang: "zh" });
  assert.ok(panel.includes("宿敌") && panel.includes("勒布朗·詹姆斯——5 次交手 3胜2负"));
  assert.ok(!panel.includes("迈克尔·乔丹"), "the dormant rival is not in the panel either");
});

test("old saves missing fields do not crash: no trust, no log, no honours, no rivals, no player at all", () => {
  for (const reborn of [{}, { player: {} }, { player: { coachTrust: 80 } }, null, undefined]) {
    const r = reputationReadout(reborn);
    assert.equal(r.role, reborn?.player?.coachTrust === 80 ? "starter" : "garbage", "missing trust reads as the camp start");
    assert.deepEqual(r.championships, []);
    assert.deepEqual(r.rivals, []);
    assert.equal(typeof reputationLine(reborn, "zh"), "string");
    assert.equal(reputationPanelHtml({ reborn, lang: "zh" }), "");
  }
  // A malformed ledger reads as empty, never a crash.
  assert.deepEqual(reputationReadout(logged([], { rivalries: "not-a-ledger" })).rivals, []);
  assert.deepEqual(reputationReadout(logged([], { honors: "not-a-list" })).championships, []);
});

test("the readout is pure: it never writes to the run", () => {
  const reborn = logged(
    [g(1, { min: 20, pts: 12, started: true, won: true })],
    { honors: [honor("champion", 2024)], rivalries: { version: 1, watch: {}, rivals: [rival("勒布朗·詹姆斯", "LeBron James", 2, 1, 1997)] } },
  );
  const before = structuredClone(reborn);
  reputationReadout(reborn);
  reputationLine(reborn, "zh");
  reputationPanelHtml({ reborn, lang: "zh" });
  assert.deepEqual(reborn, before, "read-only: the run is exactly as it was");
});

test("default-path fingerprint: flag off is bit-for-bit the old render; flag on adds only the readout and its hint", () => {
  const reborn = createRebornState("rep-fp-1", ROWS);
  const card = buildPlayerCard(reborn.identity, ROWS);
  const off = rebornIdentityHtml({ reborn, card, lang: "zh" });
  assert.ok(!off.includes('data-testid="reputation"'), "off: no readout line");
  assert.ok(!off.includes('data-testid="exp-rep"'), "off: no hint line");
  const on = rebornIdentityHtml({ reborn, card, lang: "zh", experiments: { rep: true } });
  assert.ok(on.includes('data-testid="reputation"'), "on: the readout line is there");
  assert.ok(on.includes("声望：垃圾时间"), "on: the rookie's role-only line");
  assert.ok(on.includes('data-testid="exp-rep"'), "on: the hint line is there");
  const strip = (html) => html
    .replace(/<p class="reborn-reputation" data-testid="reputation">.*?<\/p>/, "")
    .replace(/<p class="reborn-hint" data-testid="exp-rep">.*?<\/p>/, "");
  assert.equal(strip(on), off, "on minus the two added lines is bit-for-bit the off render");
  const en = rebornIdentityHtml({ reborn, card, lang: "en", experiments: { rep: true } });
  assert.ok(en.includes("Reputation: Garbage time") && en.includes("Experiment on: Reputation"));
});
