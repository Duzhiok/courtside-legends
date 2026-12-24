// Shared by the B183 reader QA scripts: what every "last five games" panel must satisfy, and how a displayed line is read back and compared with the saved row.
// A factory over the script's own `check(label, ok, detail)` so each script keeps its own pass/fail count and exit code.
import { CJK } from "./reborn.mjs";
import { settled, textContrast } from "./page.mjs";
import { escapes } from "./myTeam.mjs";

export function readerChecks(check) {
  const quiet = (page) => settled(page).catch(() => {});

  /** A picture to LOOK at: the fixed bottom tab bar is hidden just for the shot (a full-page or element capture paints it over the middle of the page; the page itself reserves room for it) and shown again. */
  async function shoot(page, path, { of, fullPage = false } = {}) {
    const bar = ".home-category-tabs[data-tabbar]";
    await page.evaluate((s) => { const b = document.querySelector(s); if (b) b.style.visibility = "hidden"; }, bar);
    await (of ? page.locator(of) : page).screenshot({ path, ...(of ? {} : { fullPage }) });
    await page.evaluate((s) => { const b = document.querySelector(s); if (b) b.style.visibility = ""; }, bar);
  }

  /** Rows as a player reads them: the type id and played flag the DOM carries, the facts part of the line, the type's name, and whether the name comes last. */
  const rowsIn = (page, scope) => page.$$eval(`${scope} li[data-testid="highlight"]`, (els) => els.map((li) => {
    const rest = li.cloneNode(true);
    rest.querySelector("small")?.remove();
    const head = rest.textContent.replace(/\s+/g, " ").trim();
    return { type: li.dataset.type, played: li.dataset.played === "1", result: li.firstElementChild?.textContent.trim() || "", facts: head.replace(/^.*? — ?/, ""), name: li.querySelector("small")?.textContent.trim() || "", nameLast: li.lastElementChild?.tagName === "SMALL", line: `${head} ${li.querySelector("small")?.textContent || ""}` };
  }));

  /** The value that opens each fact segment ("22 pts · 3/8 FG · 2 Q4 pts" -> 22,3/8,2): labels carry digits of their own ("Q4"), so never count every digit on the line. */
  const factValues = (shown) => shown.split(" · ").map((s) => s.trim().split(" ")[0]).filter(Boolean).join(",");

  /** The stored rows against the lines on screen: same count, same order, same type, same played flag, same result letter, same fact values. Returns the first disagreement or "". */
  function disagreement(stored, shown) {
    if (stored.length !== shown.length) return `${stored.length} saved vs ${shown.length} shown`;
    for (let i = 0; i < stored.length; i += 1) {
      const [s, d] = [stored[i], shown[i]];
      if ((s.type || "legacy") !== d.type) return `row ${i + 1}: saved type ${s.type} vs shown ${d.type}`;
      if (!!s.played !== d.played) return `row ${i + 1}: saved played=${s.played} vs shown played=${d.played}`;
      if (!(s.won ? /^(W|胜)$/ : /^(L|负)$/).test(d.result)) return `row ${i + 1}: saved ${s.won ? "a win" : "a loss"} vs shown "${d.result}"`;
      const savedFacts = (s.facts || []).map((f) => String(f.v)).join(",");
      if (savedFacts !== factValues(d.facts)) return `row ${i + 1}: saved values [${savedFacts}] vs shown [${factValues(d.facts)}]`;
    }
    return "";
  }

  /** Every <summary> that opens something must show that it does: the native marker, or a drawn one (::before / ::after content). */
  const markerless = (page, root) => page.$$eval(`${root} summary`, (els) => els.filter((s) => {
    const cs = getComputedStyle(s);
    const native = cs.display === "list-item" && cs.listStyleType !== "none";
    const drawn = ["::before", "::after"].some((p) => { const c = getComputedStyle(s, p).content; return c && c !== "none" && c !== "normal" && c !== "\"\""; });
    return !(native || drawn);
  }).map((s) => s.textContent.replace(/\s+/g, " ").trim().slice(0, 28)));

  /** A drawn chevron must follow ITS OWN <details>: turned when that one is open, upright when it is closed (a rule on the outer [open] turns every nested one too). */
  const chevronsLying = (page, root) => page.$$eval(`${root} summary`, (els) => els.filter((s) => {
    const c = getComputedStyle(s, "::before").content;
    if (!c || c === "none" || c === "normal") return false;
    return (getComputedStyle(s, "::before").transform !== "none") !== s.parentElement.open;
  }).map((s) => `${s.textContent.replace(/\s+/g, " ").trim().slice(0, 24)} (${s.parentElement.open ? "open" : "closed"})`));

  const openAll = (page, root) => page.evaluate((sel) => document.querySelectorAll(`${sel}, ${sel} details`).forEach((d) => { d.open = true; }), root);

  async function hygiene(page, { label, root, lang, under }) {
    await openAll(page, root);
    await quiet(page);
    const body = await page.$eval(root, (el) => el.textContent.replace(/\s+/g, " ").trim());
    check(`${label}: no raw value leaked (undefined / NaN / null / [object])`, !/undefined|NaN|\[object|\bnull\b/.test(body));
    if (lang === "en") {
      const hit = body.match(new RegExp(`.{0,22}(?:${CJK.source}).{0,10}`));
      check(`${label}: English has no Chinese and no full-width punctuation`, !CJK.test(body), hit ? `e.g. "${hit[0]}"` : "");
    } else {
      check(`${label}: no internal type id on screen (snake_case)`, !/\b[a-z]+_[a-z_]+\b/.test(body));
    }
    const bare = await markerless(page, root);
    check(`${label}: every expandable line shows that it expands (marker or drawn chevron)`, bare.length === 0, bare.slice(0, 3).join(" | "));
    const stuck = await escapes(page);
    check(`${label}: nothing past the viewport`, stuck.length === 0, stuck.join(" | "));
    const low = await textContrast(page, root, { under });
    check(`${label}: every text >= 4.5:1 (WCAG AA)`, low.length === 0, low.join(" | "));
    const small = await page.$$eval(`${root} summary`, (els) => els.map((s) => Math.round(s.getBoundingClientRect().height)).filter((h) => h < 24));
    check(`${label}: every summary is a usable tap target (>= 24px tall, WCAG 2.2 SC 2.5.8)`, small.length === 0, small.join(","));
  }

  /** Per-line grammar: result + opponent first, the facts, then the type's name LAST; a played line carries a number; never a grade. */
  function rowGrammar(label, lang, rows) {
    const lead = lang === "en" ? /^[WL] vs \S/ : /^[胜负] 对 \S/;
    const bad = rows.filter((r) => !lead.test(r.line) || !r.nameLast || (r.played && r.type !== "legacy" && !/\d/.test(r.facts)) || /\b[A-F][+-]?\s*(?:grade|rating)\b|评级|评分/i.test(r.line));
    check(`${label}: every line reads result + opponent -> facts -> type name (never a grade)`, bad.length === 0, bad.slice(0, 2).map((r) => r.line).join(" | "));
  }

  return { quiet, shoot, rowsIn, factValues, disagreement, markerless, chevronsLying, openAll, hygiene, rowGrammar };
}
