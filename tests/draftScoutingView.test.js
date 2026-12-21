import test from "node:test";
import assert from "node:assert/strict";
import { createLeagueCareer, beginCareerDraft } from "../js/modes/leagueCareer.js";
import { scoutingBoard, scoutProspect } from "../js/modes/careerScouting.js";
import { renderDraftBoard } from "../js/ui/leagueManagementView.js";

function season({ phase = "regular", games = 0, userTeamId = "B", teams = 6 } = {}) {
  const ids = Array.from({ length: teams }, (_, i) => String.fromCharCode(65 + i));
  return {
    phase,
    year: 2030,
    userTeamId,
    league: { teamIds: ids },
    teams: Object.fromEntries(ids.map((id) => [id, { id, name: `Team ${id}`, players: [] }])),
    standings: Object.fromEntries(ids.map((id) => [id, { w: Math.ceil(games / 2), l: Math.floor(games / 2), pf: 0, pa: 0 }])),
    freeAgents: [],
  };
}

const career = (role = "GM", options = {}) =>
  createLeagueCareer({ kind: "franchise", role, careerId: "view-scout", season: season(options) });

function container() {
  return { innerHTML: "", onclick: null, onchange: null, querySelector: () => null, querySelectorAll: () => [] };
}

function click(box, action, data = {}) {
  const button = { dataset: { action, ...data }, disabled: false };
  return box.onclick({ target: { closest: (selector) => (selector === "[data-action]" ? button : null) } });
}

test("in season: the coming class is on the board with scout buttons and the points line, and nothing can be drafted", () => {
  const box = container();
  let scouted = null;
  const gm = career("GM", { games: 16 });
  renderDraftBoard(box, { career: gm, lang: "en" }, { scoutProspect: (id) => { scouted = id; } });
  assert.match(box.innerHTML, /Next draft: 2030\./);
  assert.match(box.innerHTML, /Scouting points: <strong>4<\/strong> left \(4 this season, \+1 every 2 weeks of games\)/);
  assert.match(box.innerHTML, /data-action="scout"/);
  assert.doesNotMatch(box.innerHTML, /data-action="pick"/);
  assert.doesNotMatch(box.innerHTML, /<button[^>]*>(?:(?!<\/button>)[\s\S])*<button/, "no button inside a button");
  const first = scoutingBoard(gm).rows[0].prospect.prospectId;
  click(box, "scout", { prospectId: first });
  assert.equal(scouted, first);
});

test("the Chinese board reads in Chinese", () => {
  const box = container();
  renderDraftBoard(box, { career: career("GM", { games: 16 }), lang: "zh" }, {});
  assert.match(box.innerHTML, /球探点数：剩余 <strong>4<\/strong>/);
  assert.match(box.innerHTML, /派球探 · 1 点/);
  assert.match(box.innerHTML, /公开评估/);
  assert.doesNotMatch(box.innerHTML, /Scouting points|Public board/);
});

test("on the clock: Draft and Scout buttons on every card; a level-3 prospect says so; unaffordable scouting is disabled", () => {
  const gm = career("GM", { phase: "done", games: 82, userTeamId: "A" });
  let started = beginCareerDraft(gm);
  assert.equal(started.management.draft.order[started.management.draft.currentPick], "A", "fixture: the user picks first");
  const target = started.management.draft.prospects[0].prospectId;
  for (let i = 0; i < 3; i++) started = scoutProspect(started, target);
  const box = container();
  let picked = null;
  renderDraftBoard(box, { career: started, lang: "en" }, { pickProspect: (id) => { picked = id; } });
  assert.match(box.innerHTML, /data-action="pick"/);
  assert.match(box.innerHTML, /Fully scouted/);
  assert.match(box.innerHTML, /Full file/);
  click(box, "pick", { prospectId: target });
  assert.equal(picked, target);

  // Spend down until nothing is affordable: every scout button is disabled.
  for (;;) {
    const board = scoutingBoard(started);
    const row = board.rows.find((r) => r.nextCost !== null && r.nextCost <= board.budget.available);
    if (!row) break;
    started = scoutProspect(started, row.prospect.prospectId);
  }
  const broke = container();
  renderDraftBoard(broke, { career: started, lang: "en" }, {});
  const scoutButtons = broke.innerHTML.match(/<button[^>]*data-action="scout"[^>]*>/g) || [];
  assert.ok(scoutButtons.length > 0);
  for (const button of scoutButtons) assert.match(button, /disabled/);
});

test("a player-role career sees the public board only", () => {
  const box = container();
  renderDraftBoard(box, { career: career("PLAYER", { games: 82 }), lang: "en" }, {});
  assert.match(box.innerHTML, /Your role takes no part in the draft/);
  for (const button of box.innerHTML.match(/<button[^>]*data-action="scout"[^>]*>/g) || []) assert.match(button, /disabled/);
});

test("the long board folds after 24 cards, keeps every card in the DOM, and a repaint keeps the fold open", () => {
    const gm = career("GM", { games: 16, teams: 30 });
  const total = scoutingBoard(gm).rows.length;
  const box = container();
  renderDraftBoard(box, { career: gm, lang: "en" }, {});
  assert.ok(total > 24, "fixture: a class longer than the visible rows");
  assert.match(box.innerHTML, new RegExp(`Show the other ${total - 24} prospects`));
  assert.equal((box.innerHTML.match(/draft-scout-card/g) || []).length, total);
  assert.doesNotMatch(box.innerHTML, /<details[^>]* open/);

  box.querySelector = (selector) => (selector === ".draft-scout-more" ? { open: true } : null);
  renderDraftBoard(box, { career: gm, lang: "en" }, {});
  assert.match(box.innerHTML, /<details[^>]* open/);
});
