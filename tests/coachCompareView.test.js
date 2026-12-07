// B213: the coach comparison. Style side by side, from the same facts as the card; never a score, a ranking or a pick.
import test from "node:test";
import assert from "node:assert/strict";
import { COACHES } from "../js/data/coaches.js";
import { MAX_COMPARED, compareCloseHtml, compareFacts, coachCompareHtml, compareHintHtml, compareToggleHtml, levelOf, toggleCompared } from "../js/ui/coachCompareView.js";
import { coachMarketCardHtml } from "../js/ui/careerMarketCards.js";

const by = (id) => COACHES.find((c) => c.id === id);
const THIBS = by("thibs-2011-chi"), DANTONI = by("dantonio-2018-hou"), POP = by("pop-2003-sas");
const trio = () => [{ coach: THIBS, tag: "现任" }, { coach: DANTONI }, { coach: POP }];
const CJK = /[\u3400-\u9fff]/;

test("a dial is a lean only when it is 15 or more from 50 (the card's threshold), and bad numbers read as no lean", () => {
  assert.deepEqual([64, 65, 36, 35, 50, 0, 100].map(levelOf), ["mid", "high", "mid", "low", "mid", "low", "high"]);
  for (const bad of [NaN, undefined, null, "x"]) assert.equal(levelOf(bad), "mid");
});

test("the facts line up real coaches column by column, six traits, in the order given", () => {
  const f = compareFacts(trio());
  assert.deepEqual(f.columns.map((c) => c.id), ["thibs-2011-chi", "dantonio-2018-hou", "pop-2003-sas"]);
  assert.equal(f.columns[0].tag, "现任");
  assert.deepEqual(f.rows.map((r) => r.key), ["coreLoad", "depth", "tempoLean", "defenseAggression", "fatigueTolerance", "rookieTrust"]);
  for (const r of f.rows) assert.equal(r.cells.length, 3);
  const cell = (key, i) => f.rows.find((r) => r.key === key).cells[i];
  assert.equal(cell("tempoLean", 0).level, "low", "Thibodeau grinds");
  assert.equal(cell("tempoLean", 1).level, "high", "D'Antoni runs");
  assert.equal(cell("depth", 2).level, "high", "Popovich goes deep");
  assert.equal(cell("depth", 0).level, "low");
});

test("`differs` is true exactly where the columns do not all read the same", () => {
  const same = compareFacts([{ coach: POP }, { coach: POP }]);
  assert.ok(same.rows.every((r) => !r.differs), "the same man twice differs nowhere");
  const f = compareFacts(trio());
  assert.ok(f.rows.some((r) => r.differs));
  for (const r of f.rows) assert.equal(r.differs, new Set(r.cells.map((c) => c.level)).size > 1);
});

test("a lean carries the tag of where it comes from; 'about like everyone' carries none", () => {
  for (const r of compareFacts(trio()).rows) {
    for (const c of r.cells) {
      if (c.level === "mid") assert.equal(c.source, null);
      else assert.ok(["measured", "measured+style", "inferred", "designed", "tactics"].includes(c.source), `${r.key}: ${c.source}`);
    }
  }
  const html = coachCompareHtml(trio(), "zh");
  assert.match(html, /<i>历史实测\+设计<\/i>/);
  assert.match(html, /<i>由专属战术推出<\/i>/);
  assert.match(html, /<i>推断<\/i>/);
});

test("it is style, never strength: no score, no ranking, no 'better', no column picked for you", () => {
  for (const lang of ["zh", "en"]) {
    const html = coachCompareHtml(trio(), lang);
    assert.doesNotMatch(html, /更强|更好|最好|推荐|评分|排名|最优|胜率|\bbest\b|\bbetter\b|\bscore\b|\brank|\brating\b|winner|recommend/i, lang);
    assert.doesNotMatch(html, /data-(best|winner|pick|score|rank)/i);
    assert.match(html, lang === "zh" ? /只比较风格，不比较强弱/ : /Style only, not strength/);
    assert.equal((html.match(/data-level="(high|low|mid)"/g) || []).length, 18, "only the three plain levels, 6 rows x 3 columns");
  }
});

test("both languages are whole: English has no Chinese left, Chinese is the real thing", () => {
  const en = coachCompareHtml(trio().map((e) => ({ ...e, tag: e.tag ? "Current" : "" })), "en");
  assert.doesNotMatch(en.replace(/<th[^>]*data-compare-col[^>]*>.*?<\/th>/g, ""), CJK, "no Chinese outside the coach-name headers");
  assert.match(en, /Where they differ:/);
  const zh = coachCompareHtml(trio(), "zh");
  assert.match(zh, /不同之处：/);
  assert.match(zh, /<small>现任<\/small>/);
});

test("the summary names exactly the rows that differ, or says they are alike", () => {
  const f = compareFacts(trio());
  const html = coachCompareHtml(trio(), "zh");
  const said = html.match(/data-compare-summary>不同之处：([^<]*)</)[1].split("、");
  assert.equal(said.length, f.rows.filter((r) => r.differs).length);
  assert.match(coachCompareHtml([{ coach: POP }, { coach: POP }], "zh"), /用人风格几乎一样/);
});

test("fewer than two coaches is nothing to compare; a missing coach is skipped, not a crash", () => {
  assert.equal(coachCompareHtml([], "zh"), "");
  assert.equal(coachCompareHtml([{ coach: POP }], "zh"), "");
  assert.equal(coachCompareHtml([{ coach: POP }, null, { coach: undefined }], "zh"), "");
  assert.equal(coachCompareHtml(null), "");
  assert.ok(coachCompareHtml([{ coach: POP }, null, { coach: THIBS }], "zh").includes("data-coach-compare"));
});

test("a coach with no profile reads 'about like everyone' on every row, and the history row shows a dash for him", () => {
  const nobody = { id: "no-such-coach", name: "无名教练", nameEn: "Nobody" };
  const f = compareFacts([{ coach: nobody }, { coach: THIBS }]);
  assert.ok(f.rows.every((r) => r.cells[0].level === "mid" && r.cells[0].source === null));
  const html = coachCompareHtml([{ coach: nobody }, { coach: THIBS }], "zh");
  assert.match(html, /data-trait="history"/);
  assert.match(html, /<td data-label="无名教练">—<\/td>/);
  assert.doesNotMatch(coachCompareHtml([{ coach: nobody }, { coach: { ...nobody, id: "other" } }], "zh"), /data-trait="history"/, "no measured data anywhere: no history row");
});

test("a coach name is escaped, never markup", () => {
  const evil = { id: "evil", name: "<img src=x onerror=alert(1)>", nameEn: "<b>x</b>" };
  for (const lang of ["zh", "en"]) {
    const html = coachCompareHtml([{ coach: evil, tag: "<i>t</i>" }, { coach: POP }], lang);
    assert.doesNotMatch(html, /<img|<b>x|<i>t<\/i>/);
    assert.match(html, /&lt;/);
  }
});

test("the table is accessible: column and row headers, a labelled region", () => {
  const html = coachCompareHtml(trio(), "en");
  assert.equal((html.match(/<th scope="col"/g) || []).length, 3);
  assert.equal((html.match(/<th scope="row"/g) || []).length, 7, "six traits + the measured-history row (all three have history)");
  assert.match(html, /aria-label="Coach style comparison"/);
});

test("toggling: add, remove, the oldest drops at the limit, unknown and stale ids are ignored, the input is not changed", () => {
  const avail = ["a", "b", "c", "d"];
  assert.deepEqual(toggleCompared([], "a", avail), ["a"]);
  assert.deepEqual(toggleCompared(["a", "b"], "a", avail), ["b"]);
  assert.equal(MAX_COMPARED, 3);
  assert.deepEqual(toggleCompared(["a", "b", "c"], "d", avail), ["b", "c", "d"]);
  assert.deepEqual(toggleCompared(["a"], "zzz", avail), ["a"], "an id not on the shelf is not added");
  assert.deepEqual(toggleCompared(["a", "gone"], "b", avail), ["a", "b"], "a coach who left the shelf is forgotten");
  assert.deepEqual(toggleCompared(undefined, "a", avail), ["a"]);
  const input = ["a", "b"];
  toggleCompared(input, "c", avail);
  assert.deepEqual(input, ["a", "b"]);
});

test("the toggle button states its state to a screen reader, and escapes the id", () => {
  assert.match(compareToggleHtml("pop", false, "zh"), /aria-pressed="false"><span class="ct-on">✓ 已加入对比<\/span><span class="ct-off">加入对比<\/span>/);
  assert.match(compareToggleHtml("pop", true, "zh"), /aria-pressed="true"><span class="ct-on">✓ 已加入对比<\/span><span class="ct-off">加入对比<\/span>/);
  assert.match(compareToggleHtml("pop", true, "en"), /ct-on">✓ In comparison<\/span><span class="ct-off">Compare</);
  // the same two labels in both states (what is shown is CSS's job): that is what keeps the width constant
  const labels = (h) => [...h.matchAll(/<span class="ct-(?:on|off)">([^<]*)</g)].map((m) => m[1]).join("|");
  assert.equal(labels(compareToggleHtml("pop", true, "en")), labels(compareToggleHtml("pop", false, "en")));
  assert.doesNotMatch(compareToggleHtml('"><script>', false), /<script>/);
  assert.match(compareHintHtml("en"), /Pick one more coach/);
});

test("the coach card shows the toggle only when asked to (the other callers are unchanged)", () => {
  const offer = { ...POP, hireCost: 300 };
  const plain = coachMarketCardHtml(offer, 1000, null);
  assert.doesNotMatch(plain, /data-compare-coach/);
  const withIt = coachMarketCardHtml(offer, 1000, null, { compare: { on: true, lang: "zh" } });
  assert.match(withIt, /data-compare-coach="pop-2003-sas"[^>]*aria-pressed="true"/);
  const flat = (h) => h.replace(/\s+/g, " ").trim();
  assert.equal(flat(withIt.replace(/<button[^>]*data-compare-coach[\s\S]*?<\/button>/, "")), flat(plain), "the toggle is the only difference");
});

test("every cell carries its coach's label (the phone layout prints it), the current coach's marked, and the label is escaped", () => {
  const html = coachCompareHtml(trio(), "zh");
  const cells = html.match(/<td [^>]*>/g) || [];
  assert.equal(cells.length, 7 * 3, "7 rows (6 traits + history) x 3 coaches");
  assert.ok(cells.every((c) => /data-label="[^"]+"/.test(c)));
  assert.equal((html.match(/data-label="[^"]*（现任）"/g) || []).length, 7, "the coach you have, in every row, marked in brackets");
  assert.ok(!/data-label="现任 · /.test(html), "no ' · ' separator: the dot is already inside Chinese names");
  assert.match(coachCompareHtml(trio().map((e) => ({ ...e, tag: e.tag ? "Current" : "" })), "en"), /data-label="[^"]* \(Current\)"/);
  assert.match(html, /<small>现任<\/small> /, "a space between the tag and the name in the column head, so a screen reader does not run them together");
  const evil = coachCompareHtml([{ coach: { id: "e", name: '"><script>x</script>' } }, { coach: POP }], "zh");
  assert.doesNotMatch(evil, /<script>/);
  assert.match(evil, /data-label="&quot;&gt;&lt;script&gt;/);
});

test("the table can be closed", () => {
  assert.match(coachCompareHtml(trio(), "zh"), /data-compare-close[^>]*>关闭对比</);
  assert.match(coachCompareHtml(trio(), "en"), /data-compare-close[^>]*>Close comparison</);
  assert.match(compareCloseHtml("zh"), /type="button"/);
});
