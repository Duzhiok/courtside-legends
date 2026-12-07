/**
 * B232: the lab's "Copy record" (js/reborn/playtestRecord.js + the button in js/ui/reborn/labView.js).
 * The record is what a human playtester pastes to the developers, so what matters is: it says what the save says (checked against a REAL played run, not a hand-built
 * one), it never carries the account, a token or the save, it says what the game does not keep, and an old save does not break it.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RECORD_FORMAT, playtestRecord, recordedErrors, watchErrors } from "../js/reborn/playtestRecord.js";
import { labCopyClick, labCopyMessage, labHtml } from "../js/ui/reborn/labView.js";
import { REBORN_TEAM_IDS, buildPlayerCard, createRebornState } from "../js/reborn/identity.js";
import { buildSeason, playGame } from "../js/reborn/season.js";
import { fragmentLedger } from "../js/reborn/fragments.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const NOW = new Date("2026-12-07T10:00:00.000Z");
const COUNTS = { games: 12, "exp.surge.games": 5, "exp.askills.games": 3, "h.asks": 9, "a.asks": 3, "h.ignored": 2, "h.offered.crash": 6, "a.offered.crash": 4, "h.taken.crash": 2, "a.taken.crash": 3, "h.offered.newmove": 1 };
const section = (text, title) => text.split(/\n## /).find((s) => s.startsWith(title)) || "";

/** A real run: a few games on the engine's own deterministic stream, so the record can be checked against the save it was made from. */
async function playedRun(seed, n = 6) {
  let reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = 80;
  const teamId = reborn.player.teamId;
  const opps = REBORN_TEAM_IDS.filter((t) => t !== teamId);
  const games = Array.from({ length: n }, (_, i) => ({ homeId: i % 2 === 0 ? teamId : opps[i % opps.length], awayId: i % 2 === 0 ? opps[i % opps.length] : teamId, day: i + 1, played: false }));
  const season = buildSeason(reborn, ROWS, { games });
  for (let i = 0; i < n; i++) { const out = await playGame(reborn, season, ROWS, { participation: "auto" }); if (!out) break; reborn = out.reborn; }
  const card = buildPlayerCard(reborn.identity, ROWS, { season: season.year });
  return { reborn, card, season };
}

test("1. the record says what a REAL played run says: games, record, fragments, minutes, trust, the hero", async () => {
  const { reborn, card } = await playedRun("rec-real-1");
  const text = playtestRecord({ reborn, card, experiments: ["surge", "askills"], participation: "auto", autoDefense: true, page: { styles: "reborn.css?v=1", lang: "en", viewport: "390x844" }, now: NOW });
  const log = reborn.player.seasonLog;
  assert.ok(log.length >= 3, "the premise: games were really played");
  assert.match(text, new RegExp(`name: ${reborn.identity.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  assert.match(text, /experiments on: askills, surge/, "sorted, comma separated");
  assert.match(text, /participation: auto/);
  assert.match(text, /also defend on his own: on/);
  assert.match(text, new RegExp(`games in the log \\(all seasons / this season / played this season\\): ${log.length} /`));
  assert.match(text, new RegExp(`trust / role: ${reborn.player.coachTrust} / `));
  const wins = log.filter((e) => e.won).length;
  assert.match(section(text, "progress"), new RegExp(`record this season: ${wins}-${log.length - wins}`));
  assert.match(section(text, "fragments"), new RegExp(`balance: ${fragmentLedger(reborn).balance}\\b`));
  const earned = fragmentLedger(reborn).history.reduce((s, h) => s + h.earned, 0);
  assert.match(section(text, "fragments"), new RegExp(`earned in the last ${fragmentLedger(reborn).history.length} paid games: ${earned}\\b`));
  assert.match(text, /build \(as the game classifies him\): (scorer|organizer|shooter|defender|rebounder|allround)/);
});

test("2. what the games asked: every option row (not just the top 14), the experiment games, asks and ignores", () => {
  const text = playtestRecord({ reborn: { playtest: { version: 1, counts: COUNTS } }, now: NOW });
  const asked = section(text, "what the games asked");
  assert.match(asked, /games per experiment: .*surge 5/);
  assert.match(asked, /askills 3/);
  assert.match(asked, /asks \(human \/ automatic\): 9 \/ 3/);
  assert.match(asked, /ignored \(human \/ automatic\): 2 \/ 0/);
  assert.match(asked, /crash: offered 10, taken 5 \(50%\)/);
  assert.match(asked, /newmove: offered 1, taken 0 \(0%\)/, "an option nobody named is booked under its id, not dropped");
  const many = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`h.offered.o${i}`, i + 1]));
  const all = playtestRecord({ reborn: { playtest: { version: 1, counts: many } }, now: NOW });
  assert.equal((section(all, "what the games asked").match(/ offered \d+, taken/g) || []).length, 25, "the lab table cuts at 14, the record must not");
});

test("3. it never carries the account, a token or the save", async () => {
  const { reborn, card } = await playedRun("rec-real-2", 3);
  reborn.account = { id: "acc-SECRET", token: "tok-SECRET-123" };
  reborn.cloud = { accessToken: "jwt-SECRET-456", refreshToken: "ref-SECRET" };
  reborn.player.password = "pw-SECRET";
  const text = playtestRecord({ reborn, card, experiments: [], participation: "key", now: NOW });
  assert.ok(!/SECRET/i.test(text), "no secret value leaks");
  assert.ok(!/accessToken|refreshToken|password|cls_root|cls_accounts|localStorage/i.test(text), "no key names of secrets or of the save either");
  assert.ok(!text.includes('{"'), "no JSON dump of the save");
  assert.ok(text.length < 6000, `a record a person can paste (${text.length} chars)`);
});

test("4. what the game does not keep is said, not invented", () => {
  const text = playtestRecord({ reborn: {}, now: NOW });
  assert.match(text, /the game has no build number/);
  assert.match(text, /lifetime earned and spent are not stored/);
  assert.match(text, /also defend on his own: n\/a \(not in Automatic mode\)/);
  assert.match(text, new RegExp(`format ${RECORD_FORMAT}`));
});

test("5. an old save (no player, no ledger, no playtest books, no log) still produces a record, with n/a and none instead of 0 or a crash", () => {
  for (const reborn of [undefined, null, {}, { player: {} }, { player: { seasonLog: null, fragments: 5, loadout: 7 } }]) {
    const text = playtestRecord({ reborn, now: NOW });
    assert.match(text, /== Courtside Legends playtest record/);
    assert.match(section(text, "fragments"), /balance: 0/);
    assert.match(section(text, "skills"), /awakened: none/);
    assert.match(text, /nothing booked yet/);
    assert.match(section(text, "progress"), /minutes per game, last 0 played: n\/a/, "no games is unknown, not zero minutes");
  }
});

test("6. deterministic: the same inputs give the same text, and the time is the one passed in", async () => {
  const { reborn, card } = await playedRun("rec-real-3", 3);
  const a = playtestRecord({ reborn, card, now: NOW });
  const b = playtestRecord({ reborn, card, now: NOW });
  assert.equal(a, b);
  assert.match(a, /when: 2026-12-07T10:00:00.000Z/);
  const before = JSON.stringify(reborn);
  playtestRecord({ reborn, card, now: NOW });
  assert.equal(JSON.stringify(reborn), before, "reading the save does not touch it");
});

test("7. errors: only this page load, the last 10, each cut to 200 characters, installed once", () => {
  const handlers = {};
  const win = { addEventListener: (type, fn) => { (handlers[type] ||= []).push(fn); } };
  watchErrors(win);
  watchErrors(win); // twice: still one listener each
  assert.equal(handlers.error.length, 1);
  assert.equal(handlers.unhandledrejection.length, 1);
  for (let i = 0; i < 14; i++) handlers.error[0]({ message: `boom ${i}` });
  handlers.unhandledrejection[0]({ reason: new Error("x".repeat(500)) });
  const errs = recordedErrors();
  assert.equal(errs.length, 10, "bounded");
  assert.equal(errs.at(-1).length, 200, "cut short");
  assert.equal(errs[0], "boom 5", "the oldest fall off, the newest stay");
  const text = playtestRecord({ reborn: {}, errors: errs, now: NOW });
  assert.match(section(text, "errors on this page load"), /boom 13/);
  assert.match(section(playtestRecord({ reborn: {}, now: NOW }), "errors on this page load"), /none/);
});

test("8. the button: in the panel, in both languages, no Chinese in the English one, and the click helper", () => {
  const en = labHtml({ reborn: {}, lang: "en" });
  const zh = labHtml({ reborn: {}, lang: "zh" });
  assert.match(en, /data-lab-copy>Copy record</);
  assert.match(zh, /data-lab-copy>复制记录</);
  assert.match(en, /data-testid="lab-copy-status" role="status" aria-live="polite"/, "the result is announced, not only shown");
  const copyPart = en.slice(en.indexOf("reborn-lab-copy"), en.indexOf("<h4>"));
  assert.ok(!/[\u3400-\u9fff\uff00-\uffef]/.test(copyPart), "English panel text has no Chinese or full-width characters");
  const hit = { target: { closest: (sel) => (sel === "[data-lab-copy]" ? {} : null) } };
  assert.equal(labCopyClick(hit), true);
  assert.equal(labCopyClick({ target: { closest: () => null } }), false);
  assert.equal(labCopyClick(null), false);
  assert.match(labCopyMessage(true, "en"), /Copied/);
  assert.match(labCopyMessage(false, "en"), /Copy failed/);
  assert.match(labCopyMessage(false, "zh"), /复制失败/);
});

test("9. the fragment lines come from the ledger's own numbers: a game can pay two, and the reasons are counted one by one", () => {
  const reborn = { player: { fragments: { balance: 7, history: [{ gameId: "a", earned: 2, reasons: ["standout", "rivalry-win"] }, { gameId: "b", earned: 2, reasons: ["standout", "duel-win"] }, { gameId: "c", earned: 1, reasons: ["standout"] }] } } };
  const text = section(playtestRecord({ reborn, now: NOW }), "fragments");
  assert.match(text, /balance: 7\b/);
  assert.match(text, /earned in the last 3 paid games: 5\b/, "2 + 2 + 1, not the number of games");
  assert.match(text, /reasons in those games: standout 3, rivalry-win 1, duel-win 1/);
});

