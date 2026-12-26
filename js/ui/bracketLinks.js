/**
 * The joins of a drawn bracket: from each feeder game to the game its winner plays in next. The geometry is a pure function
 * (bracketPaths) so it is testable without a browser; drawBracketLinks / watchBracketLinks are the thin DOM layer that measures
 * the real cards (they do not sit on a grid: the columns are spaced by the browser) and lays an <svg> over the scrolling tree.
 */
const NS = "http://www.w3.org/2000/svg";
const ELBOW_STAGGER = 6; // px: how far a join's vertical line sits left/right of the middle of the gap
// B432 corrupt-input guards: only real cards with finite measured coordinates draw a join — a coerced string /
// boolean / NaN coordinate or a "false" yours flag must not fabricate a path or light the road. Scans are capped
// (a real bracket is dozens of cards); valid brackets are byte-identical.
const MAX_ITEMS = 512;
const MAX_FEEDS = 64;
const MAX_TREES = 64;
const field = (obj, key) => { try { return obj?.[key]; } catch { return undefined; } };
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function cleanItems(items) {
  if (!Array.isArray(items)) return [];
  const out = [];
  const seen = new Set();
  const n = Math.min(items.length, MAX_ITEMS);
  for (let i = 0; i < n; i++) {
    let item;
    try { item = items[i]; } catch { continue; }
    if (!isRecord(item)) continue;
    const id = field(item, "id");
    const left = field(item, "left");
    const right = field(item, "right");
    const mid = field(item, "mid");
    if (typeof id !== "string" || !id || seen.has(id)) continue;
    if (!Number.isFinite(left) || !Number.isFinite(right) || !Number.isFinite(mid)) continue;
    seen.add(id);
    const rawFeeds = field(item, "feeds");
    const feeds = [];
    if (Array.isArray(rawFeeds)) {
      const m = Math.min(rawFeeds.length, MAX_FEEDS);
      for (let j = 0; j < m; j++) {
        let fid;
        try { fid = rawFeeds[j]; } catch { continue; }
        if (typeof fid === "string" && fid && fid !== id && !feeds.includes(fid)) feeds.push(fid);
      }
    }
    out.push({ id, feeds, left, right, mid, yours: field(item, "yours") === true });
  }
  return out;
}

/** items: [{ id, feeds, left, right, mid, yours }] in the tree's own coordinates -> [{ d, mine }] one elbow per feeder. */
export function bracketPaths(rawItems) {
  const items = cleanItems(rawItems);
  const byId = new Map(items.map((i) => [i.id, i]));
  // Targets of one column, top to bottom: neighbours get their elbow on different sides of the gap, so two joins whose feeders
  // interleave (a re-seeded round does that) never share one vertical line.
  const columns = new Map();
  for (const t of items) {
    if (!t.feeds.some((f) => byId.has(f))) continue;
    const key = Math.round(t.left);
    if (!columns.has(key)) columns.set(key, []);
    columns.get(key).push(t);
  }
  const rank = new Map();
  for (const col of columns.values()) col.sort((a, b) => a.mid - b.mid).forEach((t, i) => rank.set(t.id, i));
  const out = [];
  for (const target of items) {
    for (const fid of target.feeds) {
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
  try {
    if (!isRecord(bt) && typeof bt !== "function") return;
    if (typeof field(bt, "querySelector") !== "function" || typeof field(bt, "querySelectorAll") !== "function"
      || typeof field(bt, "getBoundingClientRect") !== "function") return;
    bt.querySelector(":scope > svg.bt-links")?.remove();
    if (!Number.isFinite(bt.clientWidth) || !bt.clientWidth) return;
    const box = bt.getBoundingClientRect();
    if (!isRecord(box)) return;
    const items = [];
    for (const el of bt.querySelectorAll(".bt-game[data-id]")) {
      if (items.length >= MAX_ITEMS) break;
      try {
        const r = el.getBoundingClientRect();
        const feeds = field(field(el, "dataset"), "feeds");
        items.push({
          id: field(field(el, "dataset"), "id"),
          feeds: typeof feeds === "string" && feeds ? feeds.split(",") : [],
          left: r.left - box.left + bt.scrollLeft,
          right: r.right - box.left + bt.scrollLeft,
          mid: r.top - box.top + bt.scrollTop + r.height / 2,
          yours: el.classList.contains("is-yours"),
        });
      } catch { /* one corrupt card does not stop the rest */ }
    }
    const paths = bracketPaths(items);
    if (!paths.length) return;
    if (typeof document === "undefined" || typeof document.createElementNS !== "function") return;
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "bt-links");
    svg.setAttribute("width", Number.isFinite(bt.scrollWidth) ? bt.scrollWidth : 0);
    svg.setAttribute("height", Number.isFinite(bt.scrollHeight) ? bt.scrollHeight : 0);
    svg.setAttribute("aria-hidden", "true");
    for (const p of paths) {
      const path = document.createElementNS(NS, "path");
      path.setAttribute("d", p.d);
      if (p.mine) path.setAttribute("class", "is-mine");
      svg.appendChild(path);
    }
    bt.prepend(svg);
  } catch { /* a corrupt tree draws nothing; the bracket itself is untouched */ }
}

/** Draw every tree under `root` now and again whenever its size changes (a <details> opening, a rotated phone). */
export function watchBracketLinks(root) {
  if (typeof field(root, "querySelectorAll") !== "function") return;
  let trees;
  try { trees = root.querySelectorAll(".bt"); } catch { return; }
  let count = 0;
  try {
    for (const bt of trees) {
      if (count++ >= MAX_TREES) break;
      try {
        drawBracketLinks(bt);
        if (typeof ResizeObserver === "function") new ResizeObserver(() => drawBracketLinks(bt)).observe(bt);
      } catch { /* one corrupt tree does not stop the others */ }
    }
  } catch { /* a non-iterable result draws nothing */ }
}
