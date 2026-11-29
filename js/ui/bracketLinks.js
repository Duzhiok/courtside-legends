/**
 * The joins of a drawn bracket: from each feeder game to the game its winner plays in next. The geometry is a pure function
 * (bracketPaths) so it is testable without a browser; drawBracketLinks / watchBracketLinks are the thin DOM layer that measures
 * the real cards (they do not sit on a grid: the columns are spaced by the browser) and lays an <svg> over the scrolling tree.
 */
const NS = "http://www.w3.org/2000/svg";
const ELBOW_STAGGER = 6; // px: how far a join's vertical line sits left/right of the middle of the gap

/** items: [{ id, feeds, left, right, mid, yours }] in the tree's own coordinates -> [{ d, mine }] one elbow per feeder. */
export function bracketPaths(items) {
  const byId = new Map(items.map((i) => [i.id, i]));
  // Targets of one column, top to bottom: neighbours get their elbow on different sides of the gap, so two joins whose feeders
  // interleave (a re-seeded round does that) never share one vertical line.
  const columns = new Map();
  for (const t of items) if ((t.feeds || []).some((f) => byId.has(f))) columns.set(Math.round(t.left), [...(columns.get(Math.round(t.left)) || []), t]);
  const rank = new Map();
  for (const col of columns.values()) col.sort((a, b) => a.mid - b.mid).forEach((t, i) => rank.set(t.id, i));
  const out = [];
  for (const target of items) {
    for (const fid of target.feeds || []) {
      const from = byId.get(fid);
      if (!from) continue;
      const xm = Math.round(from.right + (target.left - from.right) / 2 + (rank.get(target.id) % 2 ? ELBOW_STAGGER : -ELBOW_STAGGER));
      out.push({ d: `M${Math.round(from.right)} ${Math.round(from.mid)}H${xm}V${Math.round(target.mid)}H${Math.round(target.left)}`, mine: !!(from.yours && target.yours) });
    }
  }
  return out;
}

/** Measure the cards of one .bt and (re)draw its links. A closed <details> has no size: nothing to draw until it opens. */
export function drawBracketLinks(bt) {
  bt.querySelector(":scope > svg.bt-links")?.remove();
  if (!bt.clientWidth) return;
  const box = bt.getBoundingClientRect();
  const items = [...bt.querySelectorAll(".bt-game[data-id]")].map((el) => {
    const r = el.getBoundingClientRect();
    return {
      id: el.dataset.id,
      feeds: el.dataset.feeds ? el.dataset.feeds.split(",") : [],
      left: r.left - box.left + bt.scrollLeft,
      right: r.right - box.left + bt.scrollLeft,
      mid: r.top - box.top + bt.scrollTop + r.height / 2,
      yours: el.classList.contains("is-yours"),
    };
  });
  const paths = bracketPaths(items);
  if (!paths.length) return;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "bt-links");
  svg.setAttribute("width", bt.scrollWidth);
  svg.setAttribute("height", bt.scrollHeight);
  svg.setAttribute("aria-hidden", "true");
  for (const p of paths) {
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", p.d);
    if (p.mine) path.setAttribute("class", "is-mine");
    svg.appendChild(path);
  }
  bt.prepend(svg);
}

/** Draw every tree under `root` now and again whenever its size changes (a <details> opening, a rotated phone). */
export function watchBracketLinks(root) {
  for (const bt of root.querySelectorAll(".bt")) {
    drawBracketLinks(bt);
    if (typeof ResizeObserver === "function") new ResizeObserver(() => drawBracketLinks(bt)).observe(bt);
  }
}
