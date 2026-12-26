/**
 * Behaviour of the Creator 2.0 editor controls that need the DOM but no storage: switching pages, reading the sliders, keeping the numbers next to them
 * and the sliders themselves in step with the saved look. My World owns saving and the figure; this only reads and writes the panel.
 *
 * The slider names are the contract with avatarLookView.js: `input[name="mw-build-<key>"]` carry `data-key`, `input[name="mw-age"]` is the age.
 */
import { sanitizeLook } from "../data/avatarLook.js";
import { AGE } from "../data/avatarAge.js";
import { BUILD_KEYS } from "../data/avatarBuild.js";
import { effectiveBuild, LOOK_TABS } from "./avatarLookView.js";

const unitOf = (key) => (key === "height" ? " cm" : "");

// Corrupt-input guards (B429): a damaged root/input/entry is a no-op or a skipped entry, never a throw
// out of an event handler and never a fabricated readout/patch/tab state. Slider keys are whitelisted
// (BUILD_KEYS + age) so a corrupt data-key can neither break out of the [data-out] selector nor write
// __proto__/constructor into a build patch; a build patch is whole or empty, as the header promises.
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const OUT_KEYS = new Set([...BUILD_KEYS, "age"]);
const SCAN_CAP = 1000;

/** The elements matching `sel` under a usable root, capped; null when the root/query itself is damaged. */
function queryAll(root, sel) {
  try {
    if (!isRecord(root) || typeof root.querySelectorAll !== "function") return null;
    const found = root.querySelectorAll(sel);
    if (!found || typeof found[Symbol.iterator] !== "function") return null;
    const out = [];
    for (const el of found) {
      if (out.length >= SCAN_CAP) break;
      out.push(el);
    }
    return out;
  } catch {
    return null;
  }
}
function queryOne(root, sel) {
  try {
    if (!isRecord(root) || typeof root.querySelector !== "function") return null;
    const el = root.querySelector(sel);
    return isRecord(el) ? el : null;
  } catch {
    return null;
  }
}
/** A slider's numeric value: a real finite number, or a non-empty numeric string (what the DOM carries). Anything else is damaged, not 0/NaN. */
function sliderNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Show one page of the editor and hide the others (aria-selected + roving tabindex, like the tabs pattern asks). */
export function selectTab(root, id) {
  if (typeof id !== "string" || !LOOK_TABS.some((t) => t.id === id)) return false;
  const tabs = queryAll(root, ".mw-tab");
  const panes = queryAll(root, ".mw-pane");
  if (!tabs || !panes) return false;
  for (const tab of tabs) {
    try {
      if (!isRecord(tab) || !isRecord(tab.dataset) || typeof tab.setAttribute !== "function") continue;
      const on = tab.dataset.tab === id;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
    } catch { /* one damaged tab entry never blocks the rest */ }
  }
  for (const pane of panes) {
    try {
      if (isRecord(pane) && isRecord(pane.dataset)) pane.hidden = pane.dataset.mwPane !== id;
    } catch { /* ditto */ }
  }
  return true;
}

/** Left / Right / Home / End move between the tabs. @returns the tab id to select, or null for any other key. */
export function nextTabId(currentId, key) {
  const ids = LOOK_TABS.map((t) => t.id);
  if (key === "Home") return ids[0];
  if (key === "End") return ids[ids.length - 1];
  const at = ids.indexOf(currentId);
  if (at < 0) return null; // an unknown current tab fabricates no arrow move
  if (key === "ArrowRight") return ids[(at + 1) % ids.length];
  if (key === "ArrowLeft") return ids[(at - 1 + ids.length) % ids.length];
  return null;
}

/** Write the number next to a slider. */
export function showValue(root, input) {
  try {
    if (!isRecord(input)) return;
    const key = input.name === "mw-age" ? "age" : (isRecord(input.dataset) ? input.dataset.key : null);
    if (!OUT_KEYS.has(key)) return;
    const value = input.value;
    if (!((typeof value === "string" && value.length <= 64) || (typeof value === "number" && Number.isFinite(value)))) return;
    const out = queryOne(root, `[data-out="${key}"]`);
    if (out) out.textContent = `${value}${unitOf(key)}`;
  } catch { /* a damaged readout target is a no-op */ }
}

/** The look fields a slider edits: the age, or the WHOLE build (every build slider, so a half-set build never reaches the save). */
export function patchFromSlider(root, input) {
  try {
    if (!isRecord(input)) return {};
    if (input.name === "mw-age") {
      const age = sliderNumber(input.value);
      return age === null ? {} : { appearanceAge: age };
    }
    const ranges = queryAll(root, '[data-mw-build] input[type="range"]');
    if (!ranges || ranges.length !== BUILD_KEYS.length) return {};
    const build = {};
    for (const range of ranges) {
      if (!isRecord(range) || !isRecord(range.dataset)) return {};
      const key = range.dataset.key;
      const value = sliderNumber(range.value);
      if (!BUILD_KEYS.includes(key) || value === null || Object.hasOwn(build, key)) return {};
      build[key] = value;
    }
    return { build };
  } catch {
    return {};
  }
}

/** Put the sliders, their numbers, the preset radios and the "custom build" note on a saved look (after a preset click or a reset). */
export function syncControls(root, rawLook, lang = "zh") {
  let look;
  let build;
  try {
    if (!isRecord(root) || typeof root.querySelectorAll !== "function" || typeof root.querySelector !== "function") return;
    look = sanitizeLook(rawLook);
    build = effectiveBuild(look);
    if (!isRecord(look) || !isRecord(build)) return;
  } catch {
    return; // a damaged look syncs nothing rather than half the panel
  }
  for (const range of queryAll(root, '[data-mw-build] input[type="range"]') || []) {
    try {
      if (!isRecord(range) || !isRecord(range.dataset)) continue;
      const key = range.dataset.key;
      if (!BUILD_KEYS.includes(key) || typeof build[key] !== "number" || !Number.isFinite(build[key])) continue;
      range.value = String(build[key]);
      showValue(root, range);
    } catch { /* one damaged slider never blocks the rest */ }
  }
  try {
    const age = queryOne(root, 'input[name="mw-age"]');
    if (age) { age.value = String(look.appearanceAge ?? AGE.default); showValue(root, age); }
  } catch { /* ditto */ }
  try {
    const note = queryOne(root, "#mw-build-state");
    if (note) note.textContent = look.build ? (lang === "en" ? "Custom build" : "自定义身材") : "";   // the words live here, not in the markup: an English page must not carry Chinese attributes
  } catch { /* ditto */ }
  for (const radio of queryAll(root, 'input[name="mw-look-body"]') || []) {
    try {
      if (isRecord(radio)) radio.checked = radio.value === look.body;
    } catch { /* ditto */ }
  }
}
