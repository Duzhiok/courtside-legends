import test from "node:test";
import assert from "node:assert/strict";
import { signFreeAgent } from "../js/engine/seasonMarket.js";

// B258 finding (5): signFreeAgent never checked whether the player was
// already on a roster. The FA pool build excludes every roster id, so a
// normal save cannot overlap -- but a corrupted/stale persisted FA list
// that overlaps a roster signed a duplicate card (same id twice on the
// user team, or a CPU player cloned onto the user team).

function player(id, salary = 50) {
  return { id, name: id, season: 1994, ovr2k: 70, ratingSource: "anchor", salary, age: 24 };
}

function fixture() {
  return {
    year: 1994,
    dayIndex: 20,
    phase: "regular",
    userTeamId: "USER",
    teams: {
      USER: { name: "我方", players: Array.from({ length: 9 }, (_, i) => player(`u${i}`)) },
      CPU: { name: "对方", players: Array.from({ length: 9 }, (_, i) => player(`c${i}`)) },
    },
    staffMarket: {
      coaches: [{ id: "coach1", name: "coach1", salary: 50, fame: 40 }],
      assistants: [{ id: "asst1", name: "asst1", salary: 50, fame: 40 }],
    },
    freeAgents: [player("fa1")],
    tradeLog: [],
  };
}

const countOn = (st, teamId, id) => st.teams[teamId].players.filter((p) => p.id === id).length;

test("signing a stale FA entry already on the user roster is refused, nothing moves", () => {
  const st = fixture();
  st.freeAgents.push(player("u0")); // stale overlap with own roster
  const res = signFreeAgent(st, "u0");
  assert.equal(res.ok, false);
  assert.match(res.reason, /已在/);
  assert.equal(countOn(st, "USER", "u0"), 1);
  assert.equal(st.teams.USER.players.length, 9);
  assert.equal(st.tradeLog.length, 0);
});

test("signing a stale FA entry already on a CPU roster is refused, no clone", () => {
  const st = fixture();
  st.freeAgents.push(player("c0")); // stale overlap with a CPU roster
  const res = signFreeAgent(st, "c0", "en");
  assert.equal(res.ok, false);
  assert.match(res.reason, /already/);
  assert.equal(countOn(st, "USER", "c0"), 0);
  assert.equal(countOn(st, "CPU", "c0"), 1);
  assert.equal(st.tradeLog.length, 0);
});

test("duplicate FA entries: first sign succeeds, second sign of same id refused", () => {
  const st = fixture();
  st.freeAgents.push(player("fa1")); // same id twice in the FA list
  const first = signFreeAgent(st, "fa1");
  assert.equal(first.ok, true, first.reason);
  const second = signFreeAgent(st, "fa1");
  assert.equal(second.ok, false);
  assert.equal(countOn(st, "USER", "fa1"), 1);
  assert.equal(st.tradeLog.filter((e) => e.type === "sign").length, 1);
});

test("normal free-agent signing still works", () => {
  const st = fixture();
  const res = signFreeAgent(st, "fa1");
  assert.equal(res.ok, true, res.reason);
  assert.equal(countOn(st, "USER", "fa1"), 1);
  assert.equal(st.freeAgents.some((p) => p.id === "fa1"), false);
});
