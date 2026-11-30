import { test } from "node:test";
import assert from "node:assert/strict";
import { shortName } from "../js/engine/court.js";

test("shortName: plates read the surname, never a suffix or a dangling hyphen", () => {
  assert.equal(shortName("LeBron James"), "James");
  assert.equal(shortName("Jaren Jackson Jr."), "Jackso");
  assert.equal(shortName("Gary Payton II"), "Payton");
  assert.equal(shortName("Kareem Abdul-Jabbar"), "Abdul");
  assert.equal(shortName("勒布朗·詹姆斯"), "詹姆斯");
  assert.equal(shortName("Jr."), "Jr."); // a lone token is kept
  assert.equal(shortName(""), "");
});
