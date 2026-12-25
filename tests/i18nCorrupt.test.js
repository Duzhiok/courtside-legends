import test from "node:test";
import assert from "node:assert/strict";
import { setLang, translateStatic, skillNameL, teamNameL } from "../js/i18n.js";

// B347: corrupt stored names / static strings must fall back to the existing
// pass-through shape, never to inherited Object.prototype members, a coerced
// lookup, or a TypeError. Valid inputs stay byte-identical (anchor test).

test("B347 anchor: valid team/skill/static translation is unchanged", () => {
  setLang("en");
  try {
    assert.equal(teamNameL("山猫", "en"), "Bobcats");
    assert.equal(teamNameL("联盟队3", "en"), "League Team 3");
    assert.equal(teamNameL("时空队 B", "en"), "Time Team B");
    assert.equal(teamNameL("我自己的队名", "en"), "我自己的队名");
    assert.equal(teamNameL("山猫", "zh"), "山猫");
    assert.equal(skillNameL("死亡缠绕", "en"), "Death Wrap");
    assert.equal(translateStatic("中投"), "MID");
  } finally {
    setLang("zh");
  }
  assert.equal(translateStatic("中投"), "中投");
});

test("B347: prototype-key team names pass through, never inherited members", () => {
  for (const name of ["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf"]) {
    assert.equal(teamNameL(name, "en"), name, `${name} must not resolve through Object.prototype`);
  }
});

test("B347: non-string team names return as-is instead of throwing or coercing", () => {
  assert.equal(teamNameL(123, "en"), 123);
  assert.equal(teamNameL(true, "en"), true);
  assert.equal(teamNameL(null, "en"), null);
  assert.equal(teamNameL(undefined, "en"), undefined);
  const obj = {};
  assert.equal(teamNameL(obj, "en"), obj);
  const arr = ["山猫"];
  assert.equal(teamNameL(arr, "en"), arr, "array must not coerce to its joined key and translate");
});

test("B347: non-string static/skill inputs return as-is in en mode", () => {
  setLang("en");
  try {
    assert.equal(translateStatic(123), 123);
    assert.equal(translateStatic(true), true);
    const obj = {};
    assert.equal(translateStatic(obj), obj);
    const arr = ["中投"];
    assert.equal(translateStatic(arr), arr);
    assert.equal(skillNameL("constructor", "en"), "constructor");
    assert.equal(skillNameL(123, "en"), 123);
    const skillArr = ["死亡缠绕"];
    assert.equal(skillNameL(skillArr, "en"), skillArr);
  } finally {
    setLang("zh");
  }
});
