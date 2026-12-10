// B237 part 1 — the save-safety core, measured in a REAL browser (read-only: it never changes the game's save code).
//   A. the real localStorage quota of this browser/origin (UTF-16 chars; bytes = chars x 2)
//   B. does a setItem that the quota refuses leave the old value untouched?
//   C. the real writeRootSave (js/data/saveRoot.js) under three amounts of free room:
//      room >= two copies (the tmp path), room for one copy only (the direct-write fallback),
//      room for none -> it must throw AND the previous root must still read back and validate.
// Usage: node scripts/qa/storage-quota-recovery.mjs <baseUrl> [--json out.json]
import { chromium } from "playwright-core";
import { writeFileSync } from "node:fs";

const BASE = process.argv[2] || "http://127.0.0.1:5173/";
const JSON_OUT = process.argv.includes("--json") ? process.argv[process.argv.indexOf("--json") + 1] : null;
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let pass = 0, fail = 0;
const check = (ok, msg) => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); };

const browser = await chromium.launch({ executablePath: EXE });
const page = await browser.newPage();
page.setDefaultTimeout(120000);
// any path on the game's origin works: we only need its localStorage and its modules, not the app booting
await page.goto(new URL("__b237_probe__", BASE).href, { waitUntil: "domcontentloaded" });

const r = await page.evaluate(async () => {
  const ls = localStorage;
  const used = () => { let n = 0; for (let i = 0; i < ls.length; i++) { const k = ls.key(i); n += k.length + ls.getItem(k).length; } return n; };
  const fits = (key, len) => { try { ls.setItem(key, "a".repeat(len)); return true; } catch { return false; } finally { ls.removeItem(key); } };
  const maxFit = (key) => { let lo = 0, hi = 64 * 1024 * 1024; while (lo < hi) { const mid = Math.ceil((lo + hi + 1) / 2); if (fits(key, mid)) lo = mid; else hi = mid - 1; } return lo; };
  // leave exactly `free` chars: one filler key sized from a fresh measurement (key length counts too)
  const leave = (free) => { ls.removeItem("b237_fill"); const room = maxFit("b237_fill"); const n = Math.max(0, room - free); if (n) ls.setItem("b237_fill", "f".repeat(n)); return maxFit("b237_probe2"); };
  const out = {};

  // A — quota
  ls.clear();
  const single = maxFit("q");
  out.quota = { singleValueChars: single, singleValueBytes: single * 2 };

  // B — setItem atomicity under quota
  ls.clear();
  ls.setItem("b237_A", "o".repeat(1_000_000));
  leave(500_000);
  let threw = false;
  try { ls.setItem("b237_A", "n".repeat(2_000_000)); } catch (e) { threw = e.name; }
  const after = ls.getItem("b237_A");
  out.atomic = { threw, oldIntact: after !== null && after.length === 1_000_000 && after[0] === "o" };

  // C — the real writeRootSave
  const sr = await import("/js/data/saveRoot.js");
  const R = Math.floor(single / 5); // ~1/5 of the quota: big but leaves room to play the three cases
  const mk = (tag, len) => sr.createRootState({ story: { tag, pad: tag[0].repeat(len) } });
  const readTag = () => { try { const v = JSON.parse(ls.getItem("cls_root_v3")); sr.validateRoot(v); return { tag: v.story.tag, len: v.story.pad.length }; } catch (e) { return { error: String(e) }; } };
  const timed = (fn) => { const t = performance.now(); let err = null; try { fn(); } catch (e) { err = e.name || String(e); } return { ms: +(performance.now() - t).toFixed(1), err }; };
  const C = {};
  ls.clear();
  C.base = timed(() => sr.writeRootSave(mk("v1", R), ls));
  C.baseRead = readTag();
  // case 1: room for two more copies -> the tmp path
  leave(3 * R);
  C.twoCopies = { ...timed(() => sr.writeRootSave(mk("v2", R), ls)), read: readTag(), tmpLeft: ls.getItem("cls_root_v3_tmp") !== null };
  // case 2: room for ONE copy only -> tmp cannot fit, the direct-write fallback replaces the official key
  leave(Math.floor(R * 0.6));
  C.oneCopy = { ...timed(() => sr.writeRootSave(mk("v3", R), ls)), read: readTag(), tmpLeft: ls.getItem("cls_root_v3_tmp") !== null };
  // case 3: a BIGGER save and no room at all -> must throw, and v3 must survive intact
  leave(1000);
  C.noRoom = { ...timed(() => sr.writeRootSave(mk("v4", Math.floor(R * 1.5)), ls)), read: readTag(), tmpLeft: ls.getItem("cls_root_v3_tmp") !== null };
  C.R = R;
  out.root = C;
  out.usedAtEnd = used();
  ls.clear();
  return out;
});

console.log(`A. quota: one value can hold ${r.quota.singleValueChars.toLocaleString()} chars = ${(r.quota.singleValueBytes / 1048576).toFixed(2)} MiB (UTF-16)`);
check(r.quota.singleValueChars > 1_000_000, "A. the measured quota is a real number, not a guess");
check(r.atomic.threw === "QuotaExceededError", `B. a too-big setItem throws QuotaExceededError (${r.atomic.threw})`);
check(r.atomic.oldIntact, "B. ...and the old value is left exactly as it was");
const C = r.root;
console.log(`C. root size used: ~${C.R.toLocaleString()} chars; write times ms: base ${C.base.ms}, tmp ${C.twoCopies.ms}, direct ${C.oneCopy.ms}, refused ${C.noRoom.ms}`);
check(!C.base.err && C.baseRead.tag === "v1", "C0. baseline root saved and reads back");
check(!C.twoCopies.err && C.twoCopies.read.tag === "v2" && !C.twoCopies.tmpLeft, "C1. room for two copies: new root committed via tmp, no tmp left behind");
check(!C.oneCopy.err && C.oneCopy.read.tag === "v3" && !C.oneCopy.tmpLeft, `C2. room for one copy: direct-write fallback committed the new root, no tmp left (${C.oneCopy.err || "ok"})`);
check(C.noRoom.err === "StorageWriteError", `C3. no room: the write is refused with StorageWriteError (${C.noRoom.err})`);
check(C.noRoom.read.tag === "v3" && C.noRoom.read.len === C.R, `C3. ...and the PREVIOUS root (v3) still reads back and validates (${JSON.stringify(C.noRoom.read)})`);
check(!C.noRoom.tmpLeft, "C3. ...and no half-written tmp copy is left eating the room");
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(r, null, 2));
await browser.close();
console.log(fail ? `\n${fail} FAILED, ${pass} passed` : `\nALL PASS (${pass})`);
process.exit(fail ? 1 : 0);
