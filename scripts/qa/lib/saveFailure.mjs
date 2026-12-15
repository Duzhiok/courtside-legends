// Make browser storage fail like a full disk for the keys a game's progress save really uses.
// The keys come from the PRODUCTION module (js/data/saveSlots.js), not a hard-coded name: B230 split the old single slot into a
// primary key plus one parked slot per mode, and a test that injects the wrong key "passes" without ever testing a failing save.
// Every install self-checks: after failing writes, writing the primary key MUST throw and an unrelated key MUST still work.
//   const sf = await installSaveFailure(page);   await sf.fail(true);  ...  await sf.fail(false);
export async function installSaveFailure(page) {
  const keys = await page.evaluate(async () => {
    const m = await import("/js/data/saveSlots.js");
    return { primary: m.LEGACY_SLOT_KEY, prefix: m.SLOT_PREFIX, sample: m.slotKey("tournament") };
  });
  const fail = (on) => page.evaluate(({ on, primary, prefix }) => {
    if (!window.__realSetItem) window.__realSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = on
      ? function (k, v) { if (k === primary || String(k).startsWith(prefix)) throw new DOMException("quota", "QuotaExceededError"); return window.__realSetItem.call(this, k, v); }
      : window.__realSetItem;
  }, { on, primary: keys.primary, prefix: keys.prefix });
  await fail(true);
  const bites = await page.evaluate(({ primary, sample }) => {
    const probe = (k) => { try { localStorage.setItem(k, localStorage.getItem(k) ?? ""); return "ok"; } catch { return "threw"; } };
    return { primary: probe(primary), parked: probe(sample), other: probe("cls_qa_unrelated_key") };
  }, keys);
  await fail(false);
  if (bites.primary !== "threw" || bites.parked !== "threw" || bites.other !== "ok") {
    throw new Error(`save-failure injection does not bite the real keys: ${JSON.stringify(bites)} (keys ${JSON.stringify(keys)})`);
  }
  return { fail, keys };
}
