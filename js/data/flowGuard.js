// What the page-unload hook may write back, and when a play flow is over for persistence.
//
// The bug this prevents: a finished flow (a finished challenge, a quit cup) clears its save slot on purpose, but the in-memory state
// still looks live (`state.career` is set, a game is paused), and the unload hook then wrote it straight back, so the next launch
// showed the finished game under "Continue progress". The slot was cleared; nothing told the hook the flow was over.
//
// A flow is identified by app.js's `state.flowId` (a fresh id per mode start, see beginFlow). "Retired" = its save was cleared on
// purpose. A flow with no id (an old save resumed) is never retired: it keeps exactly the old behaviour.
// A new live game revives it: Duel loops game -> result -> rematch inside ONE flow and each rematch must save on unload again.

// B453: corrupt-input guards. Only a real non-empty string id retires a flow
// (retire(0)/retire("")/retire(["f1"]) used to match and suppress saves), and
// unloadAction reads own fields of a record defensively: null/throwing
// getters used to crash the unload hook, while coerced truthiness
// (leagueCareer "false"/[], simPaused "false") fabricated a league career or
// a paused game and wrote a finished flow straight back.
const isRecord = (v) => { try { return typeof v === "object" && v !== null && !Array.isArray(v); } catch { return false; } };
const own = (obj, key) => { try { return Object.hasOwn(obj, key) ? obj[key] : undefined; } catch { return undefined; } };
const isFlowId = (v) => typeof v === "string" && v !== "";

export function createFlowGuard() {
  let retired = null;
  const isRetired = (flowId) => isFlowId(flowId) && flowId === retired;
  return {
    /** The flow's save was cleared on purpose (final buzzer, finished challenge, quit, discard). */
    retire(flowId) {
      retired = isFlowId(flowId) ? flowId : null;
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
    unloadAction(s) {
      if (!isRecord(s)) return null;
      const flowId = own(s, "flowId");
      // A long career saves into its own root, not the one-slot session save a retired flow was cleared from: never suppress it.
      if (isRetired(flowId) && !isRecord(own(s, "leagueCareer"))) return null;
      const career = own(s, "career");
      if (isRecord(career) && own(career, "kind") === "career") return "career";
      return own(s, "simPaused") === true ? "progress" : null;
    },
  };
}
