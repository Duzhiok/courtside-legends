/**
 * Broadcast-layout coach drawer (css/matchBroadcast.css).
 *
 * While the ball is live only a slim action bar shows under the court; the full coach panel (tactics, subs, defence, rotation...)
 * opens by itself in any dead-ball window (timeout, quarter break, injury...) and can be opened by hand during live play.
 * This module only decides open/closed and keeps the toggle button honest; every control inside the panel keeps its id and its
 * real GameSim wiring in app.js, nothing here changes a rule.
 */

// B432 corrupt-input guards: only a real `true` opens or forces the drawer (a "false" string / 1 / [] must not
// fabricate a dead-ball window), and corrupt panel/button/getLang deps degrade to the missing-element shape the
// module already tolerates instead of throwing. Valid inputs are byte-identical.
const field = (obj, key) => { try { return obj?.[key]; } catch { return undefined; } };
const usable = (el, method) => (el !== null && (typeof el === "object" || typeof el === "function") && typeof field(el, method) === "function" ? el : null);

/** Pure: the drawer is open in any dead-ball window, or when the player opened it. */
export function drawerState(input = {}) {
  const paused = field(input, "paused") === true;
  const open = paused || field(input, "userOpen") === true;
  return { open, forced: paused };
}

const LABEL = {
  zh: { open: "教练席 ▴", closed: "教练席 ▾" },
  en: { open: "Coach ▴", closed: "Coach ▾" },
};

/**
 * @param {{ panel: Element|null, button: Element|null, getLang?: () => string, onOpenChange?: (open: boolean) => void }} deps
 *   onOpenChange fires on every closed→open / open→closed transition (the host skips painting the hidden
 *   panel body during live play and repaints it once when it opens).
 * @returns {{ setPaused(paused: boolean): void, toggle(): void, isOpen(): boolean }}
 */
export function createCoachDrawer(deps = {}) {
  const rawPanel = field(deps, "panel");
  const panel = usable(field(rawPanel, "classList"), "toggle") ? rawPanel : null;
  const button = usable(field(deps, "button"), "setAttribute");
  const rawGetLang = field(deps, "getLang");
  const getLang = typeof rawGetLang === "function" ? rawGetLang : () => "zh";
  const rawOnOpenChange = field(deps, "onOpenChange");
  const onOpenChange = typeof rawOnOpenChange === "function" ? rawOnOpenChange : null;
  let userOpen = false;
  let paused = false;
  let lastOpen = null;

  function render() {
    const { open, forced } = drawerState({ userOpen, paused });
    try { panel?.classList.toggle("coach-open", open); } catch { /* corrupt panel: state still tracked */ }
    try { panel?.classList.toggle("coach-paused", forced); } catch { /* ditto */ }
    if (button) {
      try { button.setAttribute("aria-expanded", String(open)); } catch { /* ditto */ }
      let lang;
      try { lang = getLang(); } catch { lang = "zh"; }
      const text = LABEL[lang === "en" ? "en" : "zh"];
      try { button.textContent = open ? text.open : text.closed; } catch { /* ditto */ }
    }
    if (lastOpen !== null && open !== lastOpen && onOpenChange) {
      try {
        onOpenChange(open);
      } catch (err) {
        if (typeof console !== "undefined") console.error("[coach-drawer] onOpenChange", err);
      }
    }
    lastOpen = open;
  }

  function toggle() {
    if (paused) return; // a dead-ball window keeps the full panel open
    userOpen = !userOpen;
    render();
  }

  try { usable(button, "addEventListener")?.addEventListener("click", toggle); } catch { /* a button that cannot listen still renders honestly */ }
  render();

  return {
    setPaused(next) {
      paused = next === true;
      render();
    },
    toggle,
    isOpen: () => drawerState({ userOpen, paused }).open,
  };
}
