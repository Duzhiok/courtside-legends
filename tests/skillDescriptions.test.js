// B200 first slice: skill-tree description audit — wording pins only.
// Text only: this test pins desc/descEn strings, never numbers, gates, prices or rules.
// The 14 fixed descs are pinned to their exact new strings; reverting any one
// of them to its old style-only wording must fail this file (mutation check).
import test from "node:test";
import assert from "node:assert/strict";
import { SKILL_TREE } from "../js/data/skillTree.js";
import { SKILL_PACKS } from "../js/data/skills.js";

const CJK = /[㐀-鿿豈-﫿]/;

/** The 14 descs rewritten by the B200 first slice: exact new strings. */
const FIXED = {
  teardrop: {
    desc: "禁区前沿抛投：持球攻筐时随机触发，抛投命中更高、空位更大（纳什/保罗式）",
    descEn: "Floater at the edge of the paint: random proc on a paint attack, floaters fall more often with more room (Nash/Paul style)",
  },
  coast_to_coast: {
    desc: "运球长驱直入暴扣/上篮：持球攻筐时随机触发，终结命中更高；依赖速度，老了会失去（字母哥式）",
    descEn: "Dribbles coast to coast for dunks/layups: random proc on a paint attack, finishes fall more often; needs speed and fades with age (Giannis style)",
  },
  crossover: {
    desc: "交叉步过人造投：持球进攻时随机触发，晃开防守造出空位再出手，三区都可能终结（艾弗森式）",
    descEn: "Crossover dribbles to create a shot: random proc on an on-ball attack, shakes the defender for room before shooting, can finish from any zone (Iverson style)",
  },
  midrange_assassin: {
    desc: "半场中距离冷血命中：中距离出手时随机触发，命中更高、空位更大（伦纳德式）",
    descEn: "Cold-blooded mid-range shooting from half court: random proc on a mid-range shot, makes fall more often with more room (Leonard style)",
  },
  stepback: {
    desc: "后撤步拉开空间再出手：持球进攻时随机触发，后撤三分或中投命中更高（哈登/东契奇式）",
    descEn: "Step-back to make room before shooting: random proc on an on-ball attack, step-back threes or mid-range shots fall more often (Harden/Doncic style)",
  },
  bank_45: {
    desc: "45度打板：中距离出手时随机触发，打板命中更高（邓肯招牌）",
    descEn: "45-degree bank shot: random proc on a mid-range shot, bank shots fall more often (Duncan's signature)",
  },
  skyhook: {
    desc: "天勾出手：中距离出手时随机触发，勾手命中更高（贾巴尔招牌）",
    descEn: "The skyhook: random proc on a mid-range shot, hook shots fall more often (Kareem's signature)",
  },
  dirk_fade: {
    desc: "金鸡独立后仰：中距离出手时随机触发，后仰命中更高（诺维茨基招牌）",
    descEn: "One-legged fadeaway: random proc on a mid-range shot, fadeaways fall more often (Nowitzki's signature)",
  },
  fadeaway: {
    desc: "后仰跳投：中距离出手时随机触发，后仰命中更高、空位更大（乔丹/科比式）",
    descEn: "Fadeaway jumper: random proc on a mid-range shot, fadeaways fall more often with more room (Jordan/Kobe style)",
  },
  mountain_slam: {
    desc: "内线强吃暴扣砸筐：禁区出手时随机触发，暴扣命中更高（奥尼尔招牌）",
    descEn: "Overpowering dunks that rattle the rim: random proc on a paint shot, power dunks fall more often (Shaq's signature)",
  },
  glove: {
    desc: "贴身抢断：被动提升抢断几率并抬高对位失误率，还能贴住超远射手；依赖速度，老了会失去（佩顿式）",
    descEn: "Sticky on-ball steals: passively raises steal chance and the ball handler's turnover rate, and can stay with deep shooters; needs speed and fades with age (Payton style)",
  },
  board_man: {
    desc: "争抢篮板：每个篮板球随机触发，抢板权重提升；也可主动冲抢进攻板（罗德曼式）",
    descEn: "Fights for boards: random proc on every rebound chance, rebound weight jumps; can also be fired to crash the offensive glass (Rodman style)",
  },
  dame_time: {
    desc: "末节更易触发的超远三分：末节触发几率提升，关键球命中更高（利拉德 Dame Time）",
    descEn: "Ultra-deep threes that proc more often late: trigger chance rises in the fourth quarter, clutch makes fall more often (Lillard's Dame Time)",
  },
  chase_down_block: {
    desc: "从身后追防盖帽：禁区/快攻终结时更易触发，盖帽几率提升；依赖速度，老了会失去（詹姆斯招牌）",
    descEn: "Chase-down blocks from behind: procs more often on paint/fast-break finishes, block chance jumps; needs speed and fades with age (LeBron's signature)",
  },
};

test("tree has 39 nodes and every node has a non-empty desc + descEn", () => {
  assert.equal(SKILL_TREE.length, 39, "skill tree node count");
  for (const node of SKILL_TREE) {
    const pack = SKILL_PACKS[node.id];
    assert.ok(pack, `${node.id} exists in SKILL_PACKS`);
    assert.equal(typeof pack.desc, "string", `${node.id} desc is a string`);
    assert.ok(pack.desc.trim().length > 0, `${node.id} desc is non-empty`);
    assert.equal(typeof pack.descEn, "string", `${node.id} descEn is a string`);
    assert.ok(pack.descEn.trim().length > 0, `${node.id} descEn is non-empty`);
  }
});

test("descEn has no CJK characters anywhere in the tree", () => {
  for (const node of SKILL_TREE) {
    assert.doesNotMatch(SKILL_PACKS[node.id].descEn, CJK, `${node.id} descEn must not contain Chinese`);
  }
});

test("the 14 B200-fixed descs match their exact new wording (zh + en)", () => {
  assert.equal(Object.keys(FIXED).length, 14, "fixed-desc count");
  for (const [id, fixed] of Object.entries(FIXED)) {
    assert.equal(SKILL_PACKS[id].desc, fixed.desc, `${id} desc`);
    assert.equal(SKILL_PACKS[id].descEn, fixed.descEn, `${id} descEn`);
  }
});

test("every fixed desc names its mechanism instead of only a player style", () => {
  for (const id of Object.keys(FIXED)) {
    const desc = SKILL_PACKS[id].desc;
    const namesMechanism =
      desc.includes("随机触发") || desc.includes("被动") || desc.includes("更易触发");
    assert.ok(namesMechanism, `${id} desc must name its trigger/mechanism, got: ${desc}`);
  }
});

test("teardrop (the B200 trigger example) now names its mechanism", () => {
  const pack = SKILL_PACKS.teardrop;
  assert.ok(!pack.desc.includes("纳什/保罗类"), "teardrop must not lead with a style label");
  assert.ok(pack.desc.includes("禁区前沿抛投"), "teardrop keeps the shot");
  assert.ok(pack.desc.includes("随机触发"), "teardrop names the random proc");
  assert.ok(pack.desc.includes("命中"), "teardrop names the make effect");
  assert.ok(!pack.descEn.includes("Nash/Paul style:"), "teardrop descEn must not lead with a style label");
});

test("midrange_assassin no longer carries the garbled 'defer' token", () => {
  assert.ok(!SKILL_PACKS.midrange_assassin.desc.includes("defer"), "desc must not contain 'defer'");
  assert.ok(!SKILL_PACKS.midrange_assassin.descEn.includes("defer"), "descEn must not contain 'defer'");
  assert.ok(SKILL_PACKS.midrange_assassin.desc.includes("伦纳德式"), "style reference kept as a parenthetical");
});
