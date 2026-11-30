/**
 * My Home 3D panel: the account's real starting five warming up on the 3D court (the user's pick, 2026-11-30, Figma 我的家).
 *
 * Presentation only. Who is on the floor comes from the My Team lineup (saved, or the automatic best five when none is saved);
 * heights and builds come from the cards. Nothing is simulated: no score, no clock, no shots, no made / missed baskets (so the
 * crowd never cheers at nothing) — the ball just goes round the five in a fixed order. GameSim is not touched.
 */
import { resolveSavedLineup, ownedCards } from "../../myteam/lineup.js";

export const WARMUP_PASS_MS = 2600;
export const WARMUP_ZOOM = 0.9; // a little closer than the match framing; the camera holds the half the five are on
export const WARMUP_ZOOM_NARROW = 0.68; // a phone-width panel fits the whole court too small: get closer to the five

/** Pure: the five cards to show, starters first, from the account's real lineup. [] for a guest / an empty collection. */
export function warmupFive(account) {
  if (!account) return { cards: [], source: "none" };
  let lineup;
  try {
    lineup = resolveSavedLineup(account);
  } catch {
    return { cards: [], source: "none" };
  }
  const byId = new Map(ownedCards(account).map((c) => [c.id, c]));
  const ids = [...lineup.draft.starterIds, ...lineup.draft.rosterIds.filter((id) => !lineup.draft.starterIds.includes(id))];
  const cards = ids.map((id) => byId.get(id)).filter(Boolean).slice(0, 5);
  return { cards, source: cards.length ? lineup.source : "none" };
}

/** Pure: the snapshot CourtView3D renders — one side, no opponent, no score, no stats (plates show names only). */
export function warmupSnapshot(cards, teamName = "") {
  return {
    possession: "home",
    youSide: "home",
    home: {
      name: teamName,
      tactic: { id: "balanced", name: "" },
      onCourt: cards.map((c) => ({ id: c.id, name: c.name, cardName: c.cardName || c.name, pos: c.pos, playPos: c.playPos || c.pos })),
    },
    away: { name: "", tactic: { id: "balanced", name: "" }, onCourt: [] },
  };
}

/** Pure: pass number `step` in the fixed warm-up order (every player both gives and gets the ball; never to himself). */
export function warmupPass(ids, step) {
  const n = ids.length;
  if (n < 2) return null;
  const from = ((step % n) + n) % n;
  const hop = 1 + (Math.floor(step / n) % (n - 1)); // a different partner each lap
  return { passerId: ids[from], receiverId: ids[(from + hop) % n] };
}

/**
 * Mount the warm-up into `host`. Resolves to a handle { dispose() } or null when there is nothing to show / no WebGL
 * (the caller keeps its placeholder). `create` is injectable for tests.
 */
export async function mountHomeCourt3D(host, { account, teamName = "", create = null, timers = globalThis, reducedMotion, alive = () => true } = {}) {
  const { cards } = warmupFive(account);
  if (!host || cards.length < 1) return null;
  let view = null;
  try {
    const make = create || (await import("../../engine/court3d.js")).CourtView3D.create;
    const narrow = (host.clientWidth || 0) > 0 && host.clientWidth < 600;
    view = await make(host, { warmup: true, zoom: narrow ? WARMUP_ZOOM_NARROW : WARMUP_ZOOM, players3d: true, quality: "low", reducedMotion });
  } catch {
    return null;
  }
  if (!alive()) { // the screen was left while three.js / the model loaded
    try { view.dispose(); } catch { /* already gone */ }
    return null;
  }
  const ids = cards.map((c) => c.id);
  try {
    view.render(warmupSnapshot(cards, teamName)); // its promise is only the run-in; nothing waits on it
  } catch {
    try { view.dispose(); } catch { /* already gone */ }
    return null;
  }
  let step = 0;
  let timer = 0;
  let gone = false;
  view.setBallOwner(ids[0]);
  const next = () => {
    if (gone) return;
    const p = warmupPass(ids, step++);
    if (p) view.onPass(p);
    timer = timers.setTimeout(next, WARMUP_PASS_MS);
  };
  if (ids.length > 1) timer = timers.setTimeout(next, WARMUP_PASS_MS);
  return {
    view,
    ids,
    dispose() {
      if (gone) return;
      gone = true;
      timers.clearTimeout(timer);
      try {
        view.dispose();
      } catch {
        /* already gone */
      }
    },
  };
}
