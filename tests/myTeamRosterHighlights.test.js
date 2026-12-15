// B183 slice 7: My Team roster-card highlights reader (clubhouse season center).
// Rows live on the season-copy cards (slice 2); the lineup editor / collection wall render
// collection cards, which never carry them — so the reader sits where the season roster is.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { installRealCards, realCards } = await import("./helpers/realGame.js");
const { overall } = await import("../js/data/players.js");
const view = await import("../js/ui/myTeamClubhouseView.js");
const { highlightLineHtml } = await import("../js/ui/reborn/highlightView.js");

const STARS = ["curryst01", "jordami01", "jamesle01", "duncati01", "onealsh01", "bryanko01", "johnsma02", "birdla01"];
installRealCards(...STARS);
const peak = (bref) => realCards(bref).sort((a, b) => overall(b) - overall(a))[0];
const acct = (extra = {}) => ({ id: "acc-t", playerIds: STARS.map((b) => peak(b).id), cardMods: {}, gold: 5, ...extra });

const row = (n, over = {}) => ({
  gameId: `s1:${n}`, opp: "湖人", won: n % 2 === 0, played: true, min: 32,
  type: "scoring_hot", facts: [{ k: "pts", v: 30 + n }, { k: "fg", v: "11/18" }], secondary: [], ...over,
});
const dnp = (n) => row(n, { played: false, min: 0, type: "dnp", facts: [] });
const seasonOf = (players, over = {}) => ({
  myTeam: { ownerAccountId: "acc-t" }, userTeamId: "ME",
  teams: { ME: { players } }, ...over,
});
const roster = () => [
  { id: "c1", name: "库里", nameEn: "Curry", pos: "PG", highlights: [row(1), dnp(2), row(3)] },
  { id: "c2", name: "詹姆斯", nameEn: "James", pos: "SF" }, // old save: no field yet
];

test("roster reader: each season player expandable, rows incl DNP via the shared renderer, zh/en", () => {
  const s = view.clubhouseSummary(acct(), { season: seasonOf(roster()) });
  const zh = view.clubhouseHtml({ summary: s, lang: "zh" });
  assert.match(zh, /data-testid="mtc-roster-highlights"/);
  assert.match(zh, /阵容最近五场/);
  assert.equal((zh.match(/data-testid="mtc-roster-highlight"/g) || []).length, 2, "one expandable entry per roster player");
  assert.equal((zh.match(/data-testid="highlight"/g) || []).length, 3, "three stored rows rendered");
  assert.match(zh, /data-type="dnp" data-played="0"/, "DNP row shown, not skipped");
  assert.match(zh, /没上场/);
  // the exact shared row renderer, not a fork: its output appears verbatim
  assert.ok(zh.includes(highlightLineHtml(s.season.rosterHighlights[0].rows[0], "zh")), "row HTML is highlightLineHtml's own output");
  // facts before the type name
  const line = zh.slice(zh.indexOf('data-testid="highlight"'));
  assert.ok(line.indexOf("31 分") < line.indexOf("得分大火"), "facts first, type name second");

  const en = view.clubhouseHtml({ summary: s, lang: "en" });
  assert.match(en, /Roster's last five games/);
  assert.match(en, /Curry · PG/);
  assert.match(en, /Did not play/);
  assert.doesNotMatch(en.slice(en.indexOf("mtc-roster-highlights")), /阵容最近五场|没上场|得分大火/, "no Chinese chrome in English");
});

test("honest empty state per player with no rows; no season means no panel", () => {
  const s = view.clubhouseSummary(acct(), { season: seasonOf(roster()) });
  assert.match(view.clubhouseHtml({ summary: s, lang: "zh" }), /还没有记录——打完第一场后开始记/);
  assert.match(view.clubhouseHtml({ summary: s, lang: "en" }), /No games recorded yet/);
  const none = view.clubhouseSummary(acct());
  assert.doesNotMatch(view.clubhouseHtml({ summary: none, lang: "zh" }), /mtc-roster-highlights/);
});

test("foreign / guest season shows nothing; corrupt rows read empty without throwing; cap and order as stored", () => {
  const foreign = view.clubhouseSummary(acct(), { season: seasonOf(roster(), { myTeam: { ownerAccountId: "someone-else" } }) });
  assert.equal(foreign.season.rosterHighlights, null);
  assert.doesNotMatch(view.clubhouseHtml({ summary: foreign, lang: "zh" }), /mtc-roster-highlights|得分大火/);
  const guest = view.clubhouseSummary(null, { season: seasonOf(roster()) });
  assert.equal(guest.season.rosterHighlights, null);

  const messy = [
    { id: "c1", name: "甲", nameEn: "A", pos: "PG", highlights: [row(1), { bogus: true }, row(2, { type: "nope" }), "junk", null, row(3), row(4), row(5), row(6), row(7)] },
    { id: "c2", name: "乙", nameEn: "B", pos: "C", highlights: "not-an-array" },
    null, "junk",
  ];
  const s = view.clubhouseSummary(acct(), { season: seasonOf(messy) });
  assert.deepEqual(s.season.rosterHighlights.map((p) => p.id), ["c1", "c2"], "corrupt roster entries dropped");
  assert.deepEqual(s.season.rosterHighlights[0].rows.map((r) => r.gameId), ["s1:3", "s1:4", "s1:5", "s1:6", "s1:7"], "last five, stored order, corrupt rows dropped");
  assert.deepEqual(s.season.rosterHighlights[1].rows, []);
  assert.doesNotThrow(() => view.clubhouseHtml({ summary: s, lang: "zh" }));
});

test("read-only: rendering never mutates the season copy or its rows", () => {
  const players = roster();
  const before = JSON.stringify(players);
  const s = view.clubhouseSummary(acct(), { season: seasonOf(players) });
  view.clubhouseHtml({ summary: s, lang: "zh" });
  view.clubhouseHtml({ summary: s, lang: "en" });
  assert.equal(JSON.stringify(players), before);
});
