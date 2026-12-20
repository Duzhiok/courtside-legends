import test from "node:test";
import assert from "node:assert/strict";
import { hireAssistant, hireCoach } from "../js/engine/seasonMarket.js";

// B258 finding (4): hireCoach/hireAssistant returned the replaced coach to
// the staff pool without deduping (fireCoach/fireAssistant already dedupe).
// A corrupted/stale save with the same coach in both pool and team kept
// duplicate pool entries forever -- and hiring the pool copy of the coach
// already in post left the sitting coach listed as an applicant.

function staff(id, salary = 50) {
  return { id, name: id, salary, fame: 40 };
}

function fixture() {
  return {
    year: 1994,
    dayIndex: 20,
    phase: "regular",
    userTeamId: "USER",
    teams: {
      USER: {
        name: "我方",
        players: Array.from({ length: 9 }, (_, i) => ({ id: `u${i}`, name: `u${i}`, salary: 50 })),
        coach: staff("oldCoach"),
        assistant: staff("oldAsst"),
      },
    },
    staffMarket: {
      coaches: [staff("newCoach")],
      assistants: [staff("newAsst")],
    },
    freeAgents: [{ id: "fa1", name: "fa1", salary: 50 }],
    tradeLog: [],
  };
}

const countIn = (pool, id) => pool.filter((c) => c.id === id).length;

test("hireCoach dedupes the replaced coach already sitting in the pool", () => {
  const st = fixture();
  st.staffMarket.coaches.push(staff("oldCoach")); // stale copy: in pool AND in post
  const res = hireCoach(st, "newCoach");
  assert.equal(res.ok, true, res.reason);
  assert.equal(st.teams.USER.coach.id, "newCoach");
  assert.equal(countIn(st.staffMarket.coaches, "oldCoach"), 1);
});

test("hireAssistant dedupes the replaced assistant already sitting in the pool", () => {
  const st = fixture();
  st.staffMarket.assistants.push(staff("oldAsst"));
  const res = hireAssistant(st, "newAsst");
  assert.equal(res.ok, true, res.reason);
  assert.equal(st.teams.USER.assistant.id, "newAsst");
  assert.equal(countIn(st.staffMarket.assistants, "oldAsst"), 1);
});

test("hiring the pool copy of the sitting coach leaves him out of the pool", () => {
  const st = fixture();
  st.staffMarket.coaches = [staff("oldCoach"), staff("oldCoach"), staff("newCoach")];
  const res = hireCoach(st, "oldCoach");
  assert.equal(res.ok, true, res.reason);
  assert.equal(st.teams.USER.coach.id, "oldCoach");
  assert.equal(countIn(st.staffMarket.coaches, "oldCoach"), 0);
});

test("a normal hire still returns the replaced coach to the pool front once", () => {
  const st = fixture();
  const res = hireCoach(st, "newCoach");
  assert.equal(res.ok, true, res.reason);
  assert.equal(st.staffMarket.coaches[0].id, "oldCoach");
  assert.equal(countIn(st.staffMarket.coaches, "oldCoach"), 1);
});
