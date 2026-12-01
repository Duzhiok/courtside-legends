/**
 * The custom player's face on the report / coach / opportunity / training / recovery panels (ui/reborn/avatarChip.js).
 * A minimal fake DOM: only what the helper touches.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { CHIP_TARGETS, createAvatarChips } from "../js/ui/reborn/avatarChip.js";

function fakeDocument() {
  const make = (tag) => ({
    tag, className: "", children: [], attrs: {}, isConnected: true, alt: "", src: "",
    setAttribute(k, v) { this.attrs[k] = v; },
    append(child) { this.children.push(child); },
    prepend(child) { this.children.unshift(child); },
  });
  const doc = { createElement: make };
  const section = (cls) => Object.assign(make("section"), { cls, ownerDocument: doc });
  const rootWith = (classes) => {
    const sections = classes.map(section);
    return { ownerDocument: doc, sections, querySelectorAll: (selector) => sections.filter((s) => `.${s.cls}` === selector) };
  };
  return { rootWith };
}

const LOOK = { skin: "warm" };
const tick = () => new Promise((resolve) => setImmediate(resolve));

test("every target panel that is on the page gets one chip, the others none", async () => {
  const { rootWith } = fakeDocument();
  const root = rootWith(["reborn-report", "reborn-ask", "reborn-identity"]);
  const chips = createAvatarChips({ capture: async () => "data:image/jpeg;base64,AAA" });
  assert.equal(chips.decorate(root, LOOK), 2, "report and ask are targets, identity is not");
  await tick();
  for (const section of root.sections.filter((s) => ["reborn-report", "reborn-ask"].includes(s.cls))) {
    const chip = section.children[0];
    assert.equal(chip.className, "reborn-chip");
    assert.equal(chip.attrs["aria-hidden"], "true", "decoration, not content");
    assert.equal(chip.children[0].src, "data:image/jpeg;base64,AAA");
    assert.equal(chip.children[0].alt, "");
  }
  assert.equal(root.sections.find((s) => s.cls === "reborn-identity").children.length, 0);
});

test("the portrait is drawn once per look, however often the screen re-renders", async () => {
  const { rootWith } = fakeDocument();
  let drawn = 0;
  const chips = createAvatarChips({ capture: async () => { drawn += 1; return "data:image/jpeg;base64,BBB"; } });
  const first = rootWith(["reborn-report"]);
  chips.decorate(first, LOOK);
  chips.decorate(rootWith(["reborn-report"]), LOOK);   // before the first draw finished
  await tick();
  const again = rootWith(["reborn-report", "reborn-training"]);
  chips.decorate(again, LOOK);
  assert.equal(again.sections[0].children[0].children.length, 1, "known portrait: filled synchronously, no flicker");
  assert.equal(drawn, 1);
  chips.decorate(rootWith(["reborn-report"]), { skin: "dark" });
  await tick();
  assert.equal(drawn, 2, "another look is another portrait");
});

test("no look, no panel, or a failed draw: nothing is added and nothing throws", async () => {
  const { rootWith } = fakeDocument();
  const chips = createAvatarChips({ capture: async () => null });
  const root = rootWith(["reborn-report"]);
  assert.equal(chips.decorate(root, null), 0, "historical and ordinary fictional heroes have no look");
  assert.equal(chips.decorate(rootWith(["reborn-identity"]), LOOK), 0);
  assert.equal(chips.decorate(root, LOOK), 1);
  await tick();
  assert.equal(root.sections[0].children[0].children.length, 0, "a failed draw leaves an empty chip, not a broken image");
  const throwing = createAvatarChips({ capture: async () => { throw new Error("no canvas"); } });
  throwing.decorate(rootWith(["reborn-report"]), LOOK);
  await tick();
  const gone = rootWith(["reborn-report"]);
  const late = createAvatarChips({ capture: async () => "data:image/jpeg;base64,CCC" });
  late.decorate(gone, LOOK);
  gone.sections[0].children[0].isConnected = false;   // the screen re-rendered before the portrait was ready
  await tick();
  assert.equal(gone.sections[0].children[0].children.length, 0, "a chip that left the page is not touched");
});

test("the targets are the panels the Reborn screen really renders", () => {
  assert.deepEqual([...CHIP_TARGETS], [".reborn-report", ".reborn-ask", ".reborn-opportunity", ".reborn-training", ".reborn-recovery"]);
});
