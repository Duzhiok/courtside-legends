import test from "node:test";
import assert from "node:assert/strict";
import { needsLineHtml } from "../js/ui/needsLine.js";

test("the character line flags itself as the game's inference and keeps each label whole, in both languages", () => {
  assert.equal(
    needsLineHtml(["development", "financial"], "zh"),
    "性格倾向（游戏推断）: <span class=\"nowrap\">渴望成长</span> · <span class=\"nowrap\">金钱导向</span>",
  );
  assert.equal(
    needsLineHtml(["development", "financial"], "en"),
    "Character (game inference): <span class=\"nowrap\">Wants to grow</span> · <span class=\"nowrap\">Money-minded</span>",
  );
});

test("one label has no separator, and no language leaks into the other", () => {
  const text = (html) => html.replace(/<[^>]*>/g, "");
  assert.equal(needsLineHtml(["loyalty"], "en"), "Character (game inference): <span class=\"nowrap\">Loyal</span>");
  assert.doesNotMatch(text(needsLineHtml(["loyalty", "mentorship"], "en")), /[\u4e00-\u9fff（）]/);
  assert.doesNotMatch(text(needsLineHtml(["loyalty", "mentorship"], "zh")), /[A-Za-z]/);
});
