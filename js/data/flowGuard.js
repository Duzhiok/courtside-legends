// What the page-unload hook may write back, and when a play flow is over for persistence.
//
// The bug this prevents: a finished flow (a finished challenge, a quit cup) clears its save slot on purpose, but the in-memory state
// still looks live (`state.career` is set, a game is paused), and the unload hook then wrote it straight back, so the next launch
// showed the finished game under "Continue progress". The slot was cleared; nothing told the hook the flow was over.
//
// A flow is identified by app.js's `state.flowId` (a fresh id per mode start, see beginFlow). "Retired" = its save was cleared on
// purpose. A flow with no id (an old save resumed) is never retired: it keeps exactly the old behaviour.
// A new live game revives it: Duel loops game -> result -> rematch inside ONE flow and each rematch must save on unload again.

export function createFlowGuard() {
  let retired = null;
  const isRetired = (flowId) => flowId != null && flowId === retired;
  return {
    /** The flow's save was cleared on purpose (final buzzer, finished challenge, quit, discard). */
    retire(flowId) {
      retired = flowId ?? null;
    },
    /** A game is live again in this flow (a rematch, or a resumed save). */
    revive() {
      retired = null;
    },
    isRetired,
    /**
     * @param {{ flowId?: string|null, leagueCareer?: any, career?: {kind?: string}|null, simPaused?: boolean }} s
     * @returns {"career"|"progress"|null} which autosave the unload hook may run
     */
    unloadAction({ flowId, leagueCareer, career, simPaused }) {
      // A long career saves into its own root, not the one-slot session save a retired flow was cleared from: never suppress it.
      if (isRetired(flowId) && !leagueCareer) return null;
      if (career?.kind === "career") return "career";
      return simPaused ? "progress" : null;
    },
  };
}
