/**
 * The custom player's face on the screens that talk about him: the game report, the coach's questions, a skill opportunity, training and the
 * recovery tryout. The look is the career's own frozen snapshot (identity.look), drawn by the existing 2D avatar renderer: nothing new is drawn
 * and nothing is stored. It is rendered ONCE off-screen, cut to a head-and-shoulders portrait with the renderer's own capturePortrait and kept as an
 * image, so a screen that re-renders after every game never mounts another canvas (and never another WebGL context).
 *
 * Decoration, not content: the chip is aria-hidden (his name and look are already on the home panel) and a failed render just leaves no chip.
 * Hidden for historical and ordinary fictional identities, which have no look.
 */

/** The panels that get a chip. Each is a section the Reborn screen already renders. */
export const CHIP_TARGETS = Object.freeze([".reborn-report", ".reborn-ask", ".reborn-opportunity", ".reborn-training", ".reborn-recovery"]);

// Corrupt-input guards (B436): only a real record look, a real DOM root and a bounded data-image
// portrait count; the portrait cache is capped. Valid input behaves byte-identically; corrupt
// input leaves no chip (or an empty one) and never fabricates a face or throws into the screen.
const record = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const PORTRAIT_RE = /^data:image\/(?:jpeg|png|webp|gif);base64,/;
const MAX_PORTRAIT_CHARS = 40000;   // capturePortrait's own stored-portrait limit
const MAX_CACHED_PORTRAITS = 32;
const portraitUrl = (url) => (typeof url === "string" && url.length <= MAX_PORTRAIT_CHARS && PORTRAIT_RE.test(url) ? url : null);

/** Draws `look` off-screen and returns its head-and-shoulders portrait as a data URL (or null). */
async function captureOffscreen(look) {
  let stage = null;
  try {
    const doc = globalThis.document;
    if (!doc?.body || typeof doc.createElement !== "function") return null;
    const { mountAvatar2d } = await import("../avatar2d/avatar2dRenderer.js");
    stage = doc.createElement("div");
    stage.style.cssText = "position:fixed;left:-9999px;top:0;width:240px;height:320px;pointer-events:none";
    doc.body.append(stage);
    const handle = await mountAvatar2d(stage, { look });
    let url = null;
    try { url = handle?.capturePortrait?.() ?? null; } catch { url = null; }
    try { handle?.dispose?.(); } catch { /* the portrait (or its absence) already stands */ }
    return url;
  } catch {
    return null;
  } finally {
    try { stage?.remove(); } catch { /* already gone */ }
  }
}

/** `capture` is injected so tests need no canvas. */
export function createAvatarChips(input) {
  // No opts at all means the real renderer; corrupt opts/capture mean no draw, never a surprise mount.
  let capture = captureOffscreen;
  if (input !== undefined) {
    let provided = null;
    try { provided = record(input) ? input.capture : null; } catch { provided = null; }
    if (provided !== undefined) capture = typeof provided === "function" ? provided : async () => null;
  }
  const portraits = new Map();   // look -> data URL
  const inflight = new Map();    // look -> Promise<data URL | null>

  const portraitFor = (key, look) => {
    if (portraits.has(key)) return Promise.resolve(portraits.get(key));
    if (!inflight.has(key)) {
      inflight.set(key, Promise.resolve().then(() => capture(look)).catch(() => null).then((raw) => {
        const url = portraitUrl(raw);
        inflight.delete(key);
        if (url) {
          portraits.set(key, url);
          while (portraits.size > MAX_CACHED_PORTRAITS) portraits.delete(portraits.keys().next().value);
        }
        return url;
      }));
    }
    return inflight.get(key);
  };

  return {
    /** Put a chip at the top of every target panel under `root`. Synchronous once the portrait is known; otherwise filled in when it is. */
    decorate(root, look) {
      if (!record(look)) return 0;
      let key;
      try { key = JSON.stringify(look); } catch { return 0; }
      if (typeof key !== "string" || !key || key.length > 100000) return 0;
      let doc;
      let sections = [];
      try {
        if (!root || typeof root !== "object" || typeof root.querySelectorAll !== "function") return 0;
        doc = root.ownerDocument;
        if (!doc || typeof doc.createElement !== "function") return 0;
        for (const selector of CHIP_TARGETS) {
          try { sections.push(...[...root.querySelectorAll(selector)].slice(0, 32)); } catch { /* skip that panel kind */ }
        }
      } catch { return 0; }
      sections = sections.filter((s) => s && typeof s === "object" && typeof s.prepend === "function").slice(0, 32);
      if (!sections.length) return 0;
      const chips = [];
      for (const section of sections) {
        try {
          const chip = doc.createElement("span");
          chip.className = "reborn-chip";
          chip.setAttribute("aria-hidden", "true");
          section.prepend(chip);
          chips.push(chip);
        } catch { /* skip that panel */ }
      }
      if (!chips.length) return 0;
      const fill = (url) => {
        if (!url) return;
        for (const chip of chips) {
          try {
            if (chip.isConnected === false) continue;
            const img = doc.createElement("img");
            img.alt = "";
            img.src = url;
            chip.append(img);
          } catch { /* skip that chip */ }
        }
      };
      if (portraits.has(key)) fill(portraits.get(key));
      else portraitFor(key, look).then(fill).catch(() => {});
      return chips.length;
    },
  };
}
