// Regression: `import { getLang }` was once pasted inside gachaView.js's opening JSDoc
// block, so getLang was undefined and drawRevealHtml threw a ReferenceError on every
// card reveal -- the whole suite stayed green because nothing rendered a reveal.
import test from "node:test";
import assert from "node:assert/strict";
import { drawRevealHtml } from "../js/ui/gachaView.js";

const view = {
  esc: (s) => String(s ?? ""),
  photoImg: () => "<img>",
  rarityClass: () => "r",
  skillChipsHtml: () => "",
  hiddenBadgesHtml: () => "",
};

test("drawRevealHtml renders a player reveal without throwing", () => {
  const result = {
    kind: "player",
    outcome: "new",
    ovr: 88,
    rarity: "全明星",
    banner: { name: "常驻池" },
    player: { id: "x-2020", name: "Test Player", season: 2020, pos: "SG", skills: [] },
  };
  let html;
  assert.doesNotThrow(() => { html = drawRevealHtml(result, view); });
  assert.match(html, /Test Player/);
  assert.match(html, /新卡入账/);
});

test("drawRevealHtml shows the seven sub-attributes (dashes when nothing to derive from)", () => {
  const result = {
    kind: "player",
    outcome: "new",
    ovr: 88,
    rarity: "全明星",
    banner: { name: "常驻池" },
    player: { id: "x-2020", name: "Test Player", season: 2020, pos: "SG", skills: [] },
  };
  const html = drawRevealHtml(result, view);
  assert.ok(html.includes('class="rot-attrs sub-attrs"'));
  assert.match(html, /控球<\/b>—/);
});

// B198 BIO-3 second slice: gacha discovery entry into the player detail page.
test("drawRevealHtml adds a detail button on a player reveal, none on a coach reveal", () => {
  const playerResult = {
    kind: "player",
    outcome: "newVersion",
    ovr: 88,
    souls: 2,
    rarity: "全明星",
    banner: { name: "常驻池" },
    player: { id: "x-2020", name: "Test Player", season: 2020, pos: "SG", skills: [] },
  };
  const html = drawRevealHtml(playerResult, view);
  assert.match(html, /data-draw-detail="x-2020"/);
  assert.match(html, /data-draw-ovr="88"/);
  assert.match(html, /查看详情/);

  const coachResult = {
    kind: "coach",
    rarity: "名帅",
    coach: { name: "Test Coach", style: "跑轰", note: "" },
    duplicate: false,
  };
  assert.doesNotMatch(drawRevealHtml(coachResult, view), /data-draw-detail/);
});

test("drawRevealHtml marks first pull only when outcome is new", () => {
  const base = {
    kind: "player",
    ovr: 88,
    rarity: "全明星",
    banner: { name: "常驻池" },
    player: { id: "x-2020", name: "Test Player", season: 2020, pos: "SG", skills: [] },
  };
  assert.match(drawRevealHtml({ ...base, outcome: "new" }, view), /首次抽到/);
  assert.doesNotMatch(drawRevealHtml({ ...base, outcome: "newVersion", souls: 1 }, view), /首次抽到/);
  assert.doesNotMatch(drawRevealHtml({ ...base, outcome: "starUp", stars: 2 }, view), /首次抽到/);
  assert.doesNotMatch(drawRevealHtml({ ...base, outcome: "soulConvert", souls: 3 }, view), /首次抽到/);
});
