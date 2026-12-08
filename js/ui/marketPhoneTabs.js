/**
 * B231 -- the phone view of the Gold-challenge transfer market: a collapsible roster summary and three categories (players / coaches / skills).
 *
 * Nothing here renders or changes a market. The shelf is still drawn by app.js into #free-agent-list; the categories are a CSS filter on what is already
 * there (css/marketPhone.css, keyed on `data-market-tab`), and this only (a) switches the tab, (b) counts what each tab holds so a tab is never opened to nothing,
 * (c) opens / closes the roster and the premium-recruiting block (which is collapsed on a phone: it is six actions and a paragraph of rules, 850px). Buying, selling, refresh prices and odds are not touched.
 */

export const TABS = ["players", "coaches", "skills"];

/** What the shelf holds, by the class each kind of card already has. Pure: the caller hands over the list element. */
export function tabCounts(list) {
  const count = (sel) => (list ? list.querySelectorAll(`:scope > ${sel}`).length : 0);
  return { players: count(".market-row"), coaches: count(".career-coach-card"), skills: count(".career-skill-card") };
}

/** A tab id the page knows; anything else is the default. */
export function cleanTab(tab) {
  return TABS.includes(tab) ? tab : "players";
}

/** Wire the tabs and the roster toggle of one market screen. Returns a `dispose`. Safe to call when the markup is absent. */
export function wireMarketPhoneTabs(doc = document) {
  const screen = doc.querySelector("#screen-market");
  const tabs = doc.querySelector("#market-phone-tabs");
  const list = doc.querySelector("#free-agent-list");
  const empty = doc.querySelector("#market-tab-empty");
  const toggle = doc.querySelector("#btn-market-roster-toggle");
  const premiumToggle = doc.querySelector("#btn-market-premium-toggle");
  if (!screen) return () => {};

  const paint = () => {
    const tab = cleanTab(screen.dataset.marketTab);
    const counts = tabCounts(list);
    for (const btn of tabs ? tabs.querySelectorAll("[data-market-tab]") : []) {
      const id = cleanTab(btn.dataset.marketTab);
      btn.setAttribute("aria-selected", id === tab ? "true" : "false");
      btn.tabIndex = id === tab ? 0 : -1;
      const n = btn.querySelector(".n");
      if (n) n.textContent = String(counts[id]);
    }
    if (empty) empty.hidden = counts[tab] > 0;
  };

  const select = (tab) => {
    screen.dataset.marketTab = cleanTab(tab);
    paint();
  };

  const onTabs = (e) => {
    const btn = e.target.closest?.("[data-market-tab]");
    if (btn) select(btn.dataset.marketTab);
  };
  // arrow keys move between tabs (a tablist is one tab stop)
  const onKey = (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const at = TABS.indexOf(cleanTab(screen.dataset.marketTab));
    const next = TABS[(at + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
    select(next);
    tabs.querySelector(`[data-market-tab="${next}"]`)?.focus();
  };
  const onToggle = () => {
    const open = screen.classList.toggle("roster-open");
    toggle.setAttribute("aria-expanded", String(open));
  };

  const onPremium = () => {
    const open = screen.classList.toggle("premium-open");
    premiumToggle.setAttribute("aria-expanded", String(open));
  };

  tabs?.addEventListener("click", onTabs);
  tabs?.addEventListener("keydown", onKey);
  toggle?.addEventListener("click", onToggle);
  premiumToggle?.addEventListener("click", onPremium);
  const observer = list && typeof MutationObserver !== "undefined" ? new MutationObserver(paint) : null;
  observer?.observe(list, { childList: true });
  select(screen.dataset.marketTab);

  return () => {
    tabs?.removeEventListener("click", onTabs);
    tabs?.removeEventListener("keydown", onKey);
    toggle?.removeEventListener("click", onToggle);
    premiumToggle?.removeEventListener("click", onPremium);
    observer?.disconnect();
  };
}
