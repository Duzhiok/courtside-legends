/**
 * Home screen's four spaces (ADR-008 N-1; names approved in its Q2), derived from the mode catalog (M1 / ADR-001).
 *
 * NBA 2K / FIFA Ultimate Team pattern: a persistent-collection home base (MyTeam), a long-season
 * management mode (MyLeague/Career Mode), and a low-stakes anything-goes bucket (Kick Off/Squad
 * Battles). Which mode sits in which tab is NOT declared here: js/data/modeCatalog.js is the
 * single source of truth, and each mode's `homeTab` field decides its panel. This file only owns
 * tab chrome (labels, the default tab) and the DOM glue; the visible hint under each tab lives in index.html. Modes without a `homeTab`
 * (legend / duel / familyDuel) are entered from the custom hub, never from a home panel, so
 * categoryForMode() correctly returns null for them — the old hardcoded table used to claim a
 * different set than the catalog (it listed `sandbox` before the catalog knew it).
 */

import { allModes } from "../data/modeCatalog.js";

const TAB_META = [
  // ADR-008 N-1: the player's own space (avatar, collection, honours, home). Holds no modes (no catalog homeTab points here).
  // Not "我的世界": that is Minecraft's Chinese name, which is why Q2 picked 我的篮球人生.
  { id: "world", label: "我的篮球人生" },
  // The ids stay players / career / custom: QA scripts and the lastMode restore path key on them. Only the names changed.
  { id: "players", label: "我的球队" },
  { id: "career", label: "传奇生涯" },
  { id: "custom", label: "自由球场" },
];

// B434: frozen so no caller can rewrite the catalog-derived membership
// (categoryForMode must never resolve a mode the catalog did not place).
export const HOME_CATEGORIES = Object.freeze(TAB_META.map((tab) => Object.freeze({
  ...tab,
  modes: Object.freeze(allModes()
    .filter((mode) => mode.homeTab === tab.id)
    .map((mode) => mode.id)),
})));

export const DEFAULT_HOME_CATEGORY = "world";

export function categoryForMode(mode) {
  const found = HOME_CATEGORIES.find((cat) => cat.modes.includes(mode));
  return found ? found.id : null;
}

export function allKnownModes() {
  return HOME_CATEGORIES.flatMap((cat) => cat.modes);
}

/**
 * Wire the tab bar: click a tab, show its panel, hide the rest. Pure DOM glue, no state leaks.
 * `onActivate(id)` lets a panel that renders from live data (My World) refresh when it is shown.
 * @returns the activate(id) function, so other screens can jump to a tab, or null with no tab bar.
 */
export function wireHomeTabs(doc = document, opts = {}) {
  // B434 corrupt-input guards: a missing/throwing doc, non-function onActivate,
  // corrupt elements, or an unknown category id degrade to null / no-op instead
  // of throwing or hiding every panel. Valid wiring is unchanged.
  const onActivate = opts && typeof opts === "object" && typeof opts.onActivate === "function" ? opts.onActivate : null;
  if (!doc || typeof doc.querySelectorAll !== "function") return null;
  const categoryOf = (el) => {
    try {
      const category = el && typeof el === "object" ? el.dataset?.category : undefined;
      return typeof category === "string" && category ? category : null;
    } catch {
      return null;
    }
  };
  let tabs;
  let panels;
  try {
    tabs = [...doc.querySelectorAll(".home-tab[data-category]")].filter((el) => categoryOf(el) !== null);
    panels = [...doc.querySelectorAll(".home-category-panel[data-category]")].filter((el) => categoryOf(el) !== null);
  } catch {
    return null;
  }
  if (!tabs.length || !panels.length) return null;
  const known = new Set(tabs.map(categoryOf));
  // Landing vs. compact chrome is pure CSS, keyed off this attribute (the default tab keeps the full hero).
  // The row doubles as the bottom tab bar (js/ui/bottomNav.js), which moves it under <body>; the home screen still owns it.
  let screen = null;
  try {
    screen = tabs[0].closest?.(".screen") || doc.getElementById?.("screen-home") || null;
  } catch {
    screen = null;
  }
  const activate = (id) => {
    if (!known.has(id)) return false;
    try {
      if (screen) screen.dataset.homeTab = id;
    } catch {
      // chrome attribute only; panel switching below still applies
    }
    for (const btn of tabs) {
      const on = categoryOf(btn) === id;
      try {
        btn.classList?.toggle("active", on);
        btn.setAttribute?.("aria-selected", on ? "true" : "false");
      } catch {
        // one corrupt tab must not block the rest
      }
    }
    for (const panel of panels) {
      try {
        panel.hidden = categoryOf(panel) !== id;
      } catch {
        // one corrupt panel must not block the rest
      }
    }
    try {
      onActivate?.(id);
    } catch {
      // a throwing refresh hook must not break tab switching
    }
    return true;
  };
  for (const btn of tabs) {
    try {
      btn.addEventListener?.("click", () => activate(categoryOf(btn)));
    } catch {
      // unwirable tab stays inert; the rest still work
    }
  }
  activate(DEFAULT_HOME_CATEGORY);
  return activate;
}
