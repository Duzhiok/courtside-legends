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

/** Draws `look` off-screen and returns its head-and-shoulders portrait as a data URL (or null). */
async function captureOffscreen(look) {
  const doc = globalThis.document;
  if (!doc?.body) return null;
  const { mountAvatar2d } = await import("../avatar2d/avatar2dRenderer.js");
  const stage = doc.createElement("div");
  stage.style.cssText = "position:fixed;left:-9999px;top:0;width:240px;height:320px;pointer-events:none";
  doc.body.append(stage);
  try {
    const handle = await mountAvatar2d(stage, { look });
    const url = handle.capturePortrait?.() ?? null;
    handle.dispose?.();
    return url;
  } finally {
    stage.remove();
  }
}

/** `capture` is injected so tests need no canvas. */
export function createAvatarChips({ capture = captureOffscreen } = {}) {
  const portraits = new Map();   // look -> data URL
  const inflight = new Map();    // look -> Promise<data URL | null>

  const portraitFor = (key, look) => {
    if (portraits.has(key)) return Promise.resolve(portraits.get(key));
    if (!inflight.has(key)) {
      inflight.set(key, Promise.resolve(capture(look)).catch(() => null).then((url) => {
        inflight.delete(key);
        if (url) portraits.set(key, url);
        return url;
      }));
    }
    return inflight.get(key);
  };

  return {
    /** Put a chip at the top of every target panel under `root`. Synchronous once the portrait is known; otherwise filled in when it is. */
    decorate(root, look) {
      if (!root || !look) return 0;
      const doc = root.ownerDocument;
      const sections = CHIP_TARGETS.flatMap((selector) => [...root.querySelectorAll(selector)]);
      if (!sections.length) return 0;
      const key = JSON.stringify(look);
      const chips = sections.map((section) => {
        const chip = doc.createElement("span");
        chip.className = "reborn-chip";
        chip.setAttribute("aria-hidden", "true");
        section.prepend(chip);
        return chip;
      });
      const fill = (url) => {
        if (!url) return;
        for (const chip of chips) {
          if (!chip.isConnected) continue;
          const img = doc.createElement("img");
          img.alt = "";
          img.src = url;
          chip.append(img);
        }
      };
      if (portraits.has(key)) fill(portraits.get(key));
      else portraitFor(key, look).then(fill);
      return chips.length;
    },
  };
}
