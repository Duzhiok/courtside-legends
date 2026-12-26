/**
 * B231 -- the phone view of the Gold-challenge transfer market: a collapsible roster summary and three categories (players / coaches / skills).
 *
 * Nothing here renders or changes a market. The shelf is still drawn by app.js into #free-agent-list; the categories are a CSS filter on what is already
 * there (css/marketPhone.css, keyed on `data-market-tab`), and this only (a) switches the tab, (b) counts what each tab holds so a tab is never opened to nothing,
 * (c) opens / closes the roster and the premium-recruiting block (which is collapsed on a phone: it is six actions and a paragraph of rules, 850px). Buying, selling, refresh prices and odds are not touched.
 */

export const TABS = Object.freeze(["players", "coaches", "skills"]); // B443: shared catalogue, read-only

// B443: corrupt-input guards. Valid input is unchanged; a corrupt doc /
// screen / shelf / button / event falls back to the existing players /
// zeros / no-op shape and never fabricates a tab or a count.
const read = (obj, key) => { try { return obj?.[key]; } catch { return undefined; } };
const isObj = (v) => !!v && (typeof v === "object" || typeof v === "function");
const call = (obj, key, ...args) => {
  try { const fn = read(obj, key); return typeof fn === "function" ? fn.apply(obj, args) : undefined; }
  catch { return undefined; }
};
const datasetTab = (el) => read(read(el, "dataset"), "marketTab");

/** What the shelf holds, by the class each kind of card already has. Pure: the caller hands over the list element. */
export function tabCounts(list) {
  // B443: a corrupt shelf (no/throwing querySelectorAll, non-integer or
  // coerced length) counts as zero for that kind, never a throw or a
  // fabricated count; one bad kind does not zero the others.
  const count = (sel) => {
    const found = call(list, "querySelectorAll", `:scope > ${sel}`);
    const n = read(found, "length");
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  };
  return { players: count(".market-row"), coaches: count(".career-coach-card"), skills: count(".career-skill-card") };
}

/** A tab id the page knows; anything else is the default. */
export function cleanTab(tab) {
  return TABS.includes(tab) ? tab : "players";
}

/** Wire the tabs and the roster toggle of one market screen. Returns a `dispose`. Safe to call when the markup is absent. */
export function wireMarketPhoneTabs(doc) {
  if (doc === undefined) { try { doc = document; } catch { doc = null; } }
  const screen = call(doc, "querySelector", "#screen-market");
  if (!isObj(screen)) return () => {};
  const tabs = call(doc, "querySelector", "#market-phone-tabs");
  const list = call(doc, "querySelector", "#free-agent-list");
  const empty = call(doc, "querySelector", "#market-tab-empty");
  const toggle = call(doc, "querySelector", "#btn-market-roster-toggle");
  const premiumToggle = call(doc, "querySelector", "#btn-market-premium-toggle");

  const paint = () => {
    const tab = cleanTab(datasetTab(screen));
    const counts = tabCounts(list);
    const btns = call(tabs, "querySelectorAll", "[data-market-tab]");
    const nBtns = read(btns, "length");
    const scan = Number.isSafeInteger(nBtns) && nBtns >= 0 ? Math.min(nBtns, 100) : 0;
    for (let i = 0; i < scan; i++) {
      const btn = read(btns, i);
      if (!isObj(btn)) continue; // B443: corrupt buttons are skipped, valid ones still paint
      const id = cleanTab(datasetTab(btn));
      call(btn, "setAttribute", "aria-selected", id === tab ? "true" : "false");
      try { btn.tabIndex = id === tab ? 0 : -1; } catch { /* corrupt button */ }
      const n = call(btn, "querySelector", ".n");
      if (isObj(n)) { try { n.textContent = String(counts[id]); } catch { /* corrupt counter */ } }
    }
    if (isObj(empty)) { try { empty.hidden = counts[tab] > 0; } catch { /* corrupt empty note */ } }
  };

  const select = (tab) => {
    try { const ds = read(screen, "dataset"); if (isObj(ds)) ds.marketTab = cleanTab(tab); } catch { /* corrupt screen */ }
    paint();
  };

  const onTabs = (e) => {
    const btn = call(read(e, "target"), "closest", "[data-market-tab]");
    if (isObj(btn)) select(datasetTab(btn));
  };
  // arrow keys move between tabs (a tablist is one tab stop)
  const onKey = (e) => {
    const key = read(e, "key");
    if (key !== "ArrowRight" && key !== "ArrowLeft") return;
    const at = TABS.indexOf(cleanTab(datasetTab(screen)));
    const next = TABS[(at + (key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
    select(next);
    call(call(tabs, "querySelector", `[data-market-tab="${next}"]`), "focus");
  };
  const onToggleFor = (cls, btn) => () => {
    const open = call(read(screen, "classList"), "toggle", cls);
    if (typeof open === "boolean") call(btn, "setAttribute", "aria-expanded", String(open));
  };
  const onToggle = onToggleFor("roster-open", toggle);
  const onPremium = onToggleFor("premium-open", premiumToggle);

  call(tabs, "addEventListener", "click", onTabs);
  call(tabs, "addEventListener", "keydown", onKey);
  call(toggle, "addEventListener", "click", onToggle);
  call(premiumToggle, "addEventListener", "click", onPremium);
  let observer = null;
  try {
    observer = isObj(list) && typeof MutationObserver !== "undefined" ? new MutationObserver(paint) : null;
    observer?.observe(list, { childList: true });
  } catch { observer = null; }
  select(datasetTab(screen));

  return () => {
    call(tabs, "removeEventListener", "click", onTabs);
    call(tabs, "removeEventListener", "keydown", onKey);
    call(toggle, "removeEventListener", "click", onToggle);
    call(premiumToggle, "removeEventListener", "click", onPremium);
    call(observer, "disconnect");
  };
}
