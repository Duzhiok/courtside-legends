import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";
import { createFakeCloud } from "./helpers/fakeCloud.js";
import { ROOT_SAVE_KEY, createRootState, readRootSave, writeRootSave } from "../js/data/saveRoot.js";
import { SYNC_BACKUP_KEY, createCloudSync, contentHash } from "../js/cloud/cloudSync.js";

// One cloud user ("user-1") signed in as the local account "acc-1" on every device unless a test says otherwise.
const device = (settings = {}, cloud, { userId = "user-1", linkedAccountId = "acc-1", accountId = "acc-1" } = {}) => {
  const storage = createMemoryStorage();
  if (settings) writeRootSave(createRootState({ profile: { accountId, settings, accessibility: {} } }), storage);
  return { storage, sync: createCloudSync({ storage, transport: cloud, userId, linkedAccountId }) };
};
const edit = (storage, settings) => {
  const root = readRootSave(storage);
  root.profile.settings = settings;
  writeRootSave(root, storage);
};

test("first sync uploads revision 1, an unchanged save is up to date, a change uploads revision 2", async () => {
  const cloud = createFakeCloud();
  const a = device({ n: 1 }, cloud);
  assert.deepEqual(await a.sync.sync(), { status: "uploaded", revision: 1 });
  assert.equal((await a.sync.sync()).status, "up-to-date");
  edit(a.storage, { n: 2 });
  assert.deepEqual(await a.sync.sync(), { status: "uploaded", revision: 2 });
  assert.equal(cloud.rows.get("career").revision, 2);
});

test("saving again without a real change (only savedAt moves) uploads nothing", async () => {
  const cloud = createFakeCloud();
  const a = device({ n: 1 }, cloud);
  await a.sync.sync();
  edit(a.storage, { n: 1 });
  assert.equal((await a.sync.sync()).status, "up-to-date");
  assert.equal(cloud.rows.get("career").revision, 1);
});

test("a lost response is retried safely: the upload is applied once, not twice", async () => {
  const cloud = createFakeCloud();
  const a = device({ n: 1 }, cloud);
  cloud.failNext = "after";
  assert.equal((await a.sync.sync()).status, "offline");
  assert.equal(cloud.rows.get("career").revision, 1, "the server did apply it");
  assert.deepEqual(await a.sync.sync(), { status: "up-to-date", revision: 1 });
  assert.equal(cloud.rows.get("career").revision, 1, "retry did not apply it again");
  assert.equal(a.sync.state().revision, 1, "device now knows it is at revision 1");
});

test("an upload that never reached the server leaves local sync state untouched", async () => {
  const cloud = createFakeCloud();
  const a = device({ n: 1 }, cloud);
  cloud.failNext = "before";
  assert.equal((await a.sync.sync()).status, "offline");
  assert.equal(a.sync.state().revision, 0);
  assert.equal(cloud.rows.size, 0);
  assert.equal((await a.sync.sync()).status, "uploaded");
});

test("two devices that both changed: conflict, nothing is overwritten on either side", async () => {
  const cloud = createFakeCloud();
  const a = device({ who: "A" }, cloud);
  await a.sync.sync();
  const b = device({ who: "B" }, cloud);
  const before = b.storage.getItem(ROOT_SAVE_KEY);
  assert.deepEqual(await b.sync.sync(), { status: "conflict", cloudRevision: 1 });
  assert.equal(b.storage.getItem(ROOT_SAVE_KEY), before, "local untouched");
  assert.equal(cloud.rows.get("career").revision, 1, "cloud untouched");
});

test("device B follows A: after A uploads revision 2, B (no local edits) sees cloud-newer and restore catches it up", async () => {
  const cloud = createFakeCloud();
  const a = device({ n: 1 }, cloud);
  await a.sync.sync();
  const b = device(null, cloud);
  await b.sync.restore();
  edit(a.storage, { n: 2 });
  await a.sync.sync();
  assert.deepEqual(await b.sync.sync(), { status: "cloud-newer", cloudRevision: 2 });
  assert.equal(readRootSave(b.storage).profile.settings.n, 1, "reported, not applied");
  assert.equal((await b.sync.restore()).revision, 2);
  assert.equal(readRootSave(b.storage).profile.settings.n, 2);
});

test("cloud-newer is reported (not applied) when the device has no local edits", async () => {
  const cloud = createFakeCloud();
  const a = device({ n: 1 }, cloud);
  await a.sync.sync();
  const b = device(null, cloud);
  assert.equal((await b.sync.sync()).status, "cloud-newer", "empty device sees the cloud copy but writes nothing");
  assert.equal(b.storage.getItem(ROOT_SAVE_KEY), null);
  const restored = await b.sync.restore();
  assert.deepEqual({ status: restored.status, revision: restored.revision, backedUp: restored.backedUp }, { status: "restored", revision: 1, backedUp: false });
  assert.equal(readRootSave(b.storage).profile.settings.n, 1);
  assert.equal((await b.sync.sync()).status, "up-to-date");
});

test("restore over an existing local save backs it up first", async () => {
  const cloud = createFakeCloud();
  const a = device({ n: "cloud" }, cloud);
  await a.sync.sync();
  const b = device({ n: "local" }, cloud);
  assert.equal((await b.sync.sync()).status, "conflict");
  const r = await b.sync.restore();
  assert.equal(r.status, "restored");
  assert.equal(r.backedUp, true);
  assert.equal(readRootSave(b.storage).profile.settings.n, "cloud");
  assert.match(b.storage.getItem(SYNC_BACKUP_KEY), /"local"/);
});

test("keepLocal is an explicit overwrite of the cloud and moves it to the next revision", async () => {
  const cloud = createFakeCloud();
  const a = device({ n: "cloud" }, cloud);
  await a.sync.sync();
  const b = device({ n: "local" }, cloud);
  assert.equal((await b.sync.sync()).status, "conflict");
  assert.deepEqual(await b.sync.keepLocal(), { status: "uploaded", revision: 2 });
  assert.match(cloud.rows.get("career").data, /"local"/);
});

test("a corrupt or newer-version cloud copy is refused and the local save is not touched", async () => {
  const cloud = createFakeCloud();
  const b = device({ n: "mine" }, cloud);
  const before = b.storage.getItem(ROOT_SAVE_KEY);
  cloud.rows.set("career", { revision: 5, schemaVersion: 4, data: "{not json", lastKey: null });
  assert.equal((await b.sync.restore()).status, "invalid-cloud");
  const future = JSON.stringify({ format: "x", schemaVersion: 99, exportedAt: "z", root: {} });
  cloud.rows.set("career", { revision: 6, schemaVersion: 99, data: future, lastKey: null });
  assert.equal((await b.sync.restore()).status, "invalid-cloud");
  assert.equal(b.storage.getItem(ROOT_SAVE_KEY), before);
  assert.equal(b.storage.getItem(SYNC_BACKUP_KEY), null);
});

test("offline get is reported, never thrown, and never changes anything", async () => {
  const transport = { get: async () => { throw new Error("down"); }, put: async () => { throw new Error("down"); } };
  const a = device({ n: 1 }, transport);
  assert.equal((await a.sync.sync()).status, "offline");
  assert.equal((await a.sync.restore()).status, "offline");
  assert.equal((await a.sync.keepLocal()).status, "offline");
});

test("contentHash ignores savedAt but notices real changes", () => {
  const r = createRootState();
  assert.equal(contentHash({ ...r, savedAt: 1 }), contentHash({ ...r, savedAt: 999 }));
  assert.notEqual(contentHash(r), contentHash({ ...r, activeMode: "franchise" }));
});

// --- one browser, several people (the bug found in review: B signing in on A's browser uploaded A's career) ---

const asUser = (storage, cloud, userId, linkedAccountId) => createCloudSync({ storage, transport: cloud, userId, linkedAccountId });

test("B signs in on A's browser: A's career is NOT uploaded to B's cloud", async () => {
  const a = device({ who: "A's career" }, createFakeCloud(), { userId: "user-A", linkedAccountId: "acc-A", accountId: "acc-A" });
  assert.equal((await a.sync.sync()).status, "uploaded");
  const cloudB = createFakeCloud();
  const asB = asUser(a.storage, cloudB, "user-B", "acc-B");
  assert.equal((await asB.sync()).status, "not-linked");
  assert.equal((await asB.keepLocal()).status, "not-linked");
  assert.equal(cloudB.rows.size, 0, "nothing of A's save reached B's cloud");
});

test("B's existing cloud row is never reported 'up to date' just because A's browser remembers the same revision number", async () => {
  const cloudA = createFakeCloud();
  const a = device({ who: "A" }, cloudA, { userId: "user-A", linkedAccountId: "acc-A", accountId: "acc-A" });
  await a.sync.sync(); // A's browser remembers revision 1
  const cloudB = createFakeCloud();
  const b = device({ who: "B" }, cloudB, { userId: "user-B", linkedAccountId: "acc-B", accountId: "acc-B" });
  await b.sync.sync(); // B's cloud is also at revision 1, with different content
  assert.equal((await asUser(a.storage, cloudB, "user-B", "acc-B").sync()).status, "not-linked");
});

test("sync bookkeeping is per cloud user: what A's browser remembers is invisible to B", async () => {
  const a = device({ n: 1 }, createFakeCloud(), { userId: "user-A", linkedAccountId: "acc-A", accountId: "acc-A" });
  await a.sync.sync();
  assert.equal(a.sync.state().revision, 1);
  assert.deepEqual(asUser(a.storage, createFakeCloud(), "user-B", "acc-B").state(), { revision: 0, hash: null });
});

// Interleaved syncs on ONE browser (B153 follow-up 1: the per-slot mutation M2 turned only this one test red,
// because no test made two users' remembered states diverge). Both users sync the SAME local save — B links the
// same local account (acc-A), which is the designed "link follows the save" semantics — to their OWN clouds.
test("P4c: B uploading the edited save to B's cloud must not swallow A's edit on A's cloud", async () => {
  const cloudA = createFakeCloud();
  const cloudB = createFakeCloud();
  const a = device({ n: 1 }, cloudA, { userId: "user-A", linkedAccountId: "acc-A", accountId: "acc-A" });
  assert.equal((await a.sync.sync()).status, "uploaded"); // A remembers { rev 1, hash H1 }
  edit(a.storage, { n: 2 }); // the save moves to H2
  const asB = asUser(a.storage, cloudB, "user-B", "acc-A");
  assert.deepEqual(await asB.sync(), { status: "uploaded", revision: 1 }, "B uploads H2 to B's own cloud");
  assert.equal(cloudB.rows.get("career").revision, 1);
  // A signs back in: A's remembered hash is still H1, so the edit must reach A's cloud as revision 2 —
  // with per-slot bookkeeping B's upload overwrote A's memory with H2 and this comes back "up-to-date".
  assert.deepEqual(await a.sync.sync(), { status: "uploaded", revision: 2 });
  assert.equal(cloudA.rows.get("career").revision, 2);
  assert.match(cloudA.rows.get("career").data, /"n":2/);
});

test("P4d: A's intervening upload must not make B misread B's own cloud as newer", async () => {
  const cloudA = createFakeCloud();
  const cloudB = createFakeCloud();
  const a = device({ n: 1 }, cloudA, { userId: "user-A", linkedAccountId: "acc-A", accountId: "acc-A" });
  await a.sync.sync(); // A remembers { rev 1, hash H1 }
  edit(a.storage, { n: 2 });
  const asB = asUser(a.storage, cloudB, "user-B", "acc-A");
  await asB.sync(); // B remembers { rev 1, hash H2 } on B's cloud
  edit(a.storage, { n: 3 });
  assert.deepEqual(await a.sync.sync(), { status: "uploaded", revision: 2 }, "A uploads the second edit to A's cloud");
  // B's local save is H3 and B's cloud is still H2 at rev 1, so B must upload revision 2 to B's cloud.
  // With per-slot bookkeeping A's upload overwrote the shared entry with rev 2 and B is told "cloud-newer".
  assert.deepEqual(await asB.sync(), { status: "uploaded", revision: 2 });
  assert.equal(cloudB.rows.get("career").revision, 2);
  assert.match(cloudB.rows.get("career").data, /"n":3/);
});

test("a guest save (no account) never leaves the device, and nothing is even asked of the server", async () => {
  const cloud = createFakeCloud();
  let calls = 0;
  const spy = { get: async (r) => { calls += 1; return cloud.get(r); }, put: async (r) => { calls += 1; return cloud.put(r); } };
  const guest = device({ n: 1 }, spy, { accountId: null });
  assert.equal((await guest.sync.sync()).status, "guest");
  assert.equal((await guest.sync.keepLocal()).status, "guest");
  assert.equal(calls, 0);
  assert.equal(cloud.rows.size, 0);
});

test("createCloudSync refuses to run without a signed-in user id", () => {
  assert.throws(() => createCloudSync({ storage: createMemoryStorage(), transport: createFakeCloud() }), /userId/);
});

// --- why a call failed ---

const failing = (kind) => {
  const boom = () => { throw Object.assign(new Error(`${kind} failure`), kind ? { kind } : {}); };
  return { get: async () => null, put: async () => boom() };
};

test("a failed upload says WHY: signed out, refused, too large - only a real network failure is 'offline'", async () => {
  const expected = { auth: "auth-required", rejected: "rejected", "too-large": "too-large", offline: "offline", "": "offline" };
  for (const [kind, status] of Object.entries(expected)) {
    const out = await device({ n: 1 }, failing(kind)).sync.sync();
    assert.equal(out.status, status, `kind "${kind}"`);
    assert.match(out.error, /failure/);
  }
  const signedOut = { get: async () => { throw Object.assign(new Error("401"), { kind: "auth" }); }, put: async () => ({}) };
  assert.equal((await device({ n: 1 }, signedOut).sync.sync()).status, "auth-required", "a failing get is classified the same way");
});

// --- the fingerprint must not move when nothing was played ---

test("loading and re-saving the same career does not change its content hash (two idle devices must not report a conflict)", () => {
  const { storage } = device({ n: 1 }, createFakeCloud());
  const before = contentHash(readRootSave(storage));
  for (let i = 0; i < 3; i += 1) writeRootSave(readRootSave(storage), storage);
  assert.equal(contentHash(readRootSave(storage)), before);
});

test("a save restored from another device becomes THIS device's linked account's, and syncs normally afterwards", async () => {
  const cloud = createFakeCloud();
  const mac = device({ n: 1 }, cloud, { accountId: "acc-mac", linkedAccountId: "acc-mac" });
  await mac.sync.sync();
  const phone = device(null, cloud, { accountId: "acc-phone", linkedAccountId: "acc-phone" });
  const r = await phone.sync.restore();
  assert.equal(r.status, "restored");
  assert.equal(readRootSave(phone.storage).profile.accountId, "acc-phone", "re-owned to the phone's linked account");
  assert.equal((await phone.sync.sync()).status, "up-to-date", "not blocked as 'not-linked', not re-uploaded");
  assert.equal(cloud.rows.get("career").revision, 1);
});

test("the same career opened under different local account ids is not a conflict", async () => {
  const cloud = createFakeCloud();
  const mac = device({ n: 1 }, cloud, { accountId: "acc-mac", linkedAccountId: "acc-mac" });
  await mac.sync.sync();
  const phone = device({ n: 1 }, cloud, { accountId: "acc-phone", linkedAccountId: "acc-phone" });
  assert.equal((await phone.sync.sync()).status, "up-to-date");
});

test("sync/keepLocal drop a late answer after the signed-in user changed mid-request (no cross-user upload)", async () => {
  // restore() already has this guard; sync/keepLocal must too: the real transport fetches the CURRENT
  // session's token at put() time, so uploading after a mid-request sign-out/sign-in would send the
  // previous user's career into the next user's cloud (overwriting it when revisions happen to match).
  for (const method of ["sync", "keepLocal"]) {
    const cloud = createFakeCloud();
    let current = true;
    let puts = 0;
    const transport = {
      get: async (args) => {
        const res = await cloud.get(args);
        current = false; // signed out and in as someone else while the request was out
        return res;
      },
      put: async (args) => {
        puts += 1;
        return cloud.put(args);
      },
    };
    const storage = createMemoryStorage();
    writeRootSave(createRootState({ profile: { accountId: "acc-1", settings: { n: 1 }, accessibility: {} } }), storage);
    const sync = createCloudSync({ storage, transport, userId: "user-1", linkedAccountId: "acc-1", isCurrent: () => current });
    assert.equal((await sync[method]()).status, "stale", method);
    assert.equal(puts, 0, `${method} must not upload under whoever is signed in now`);
    assert.equal(cloud.rows.size, 0, `${method} wrote nothing to the cloud`);
  }
});

// B381 (B284④): restore() must not destroy the single-slot backup when the restore itself fails, and a failed
// backup write must stop the restore instead of proceeding without a backup.
const failingStorage = (storage, failKeys) => ({
  getItem: (key) => storage.getItem(key),
  setItem: (key, value) => {
    if (failKeys(key)) throw new Error("quota exceeded");
    storage.setItem(key, value);
  },
  removeItem: (key) => storage.removeItem(key),
});

test("restore blocked while writing the incoming save restores the previous backup byte-for-byte", async () => {
  const cloud = createFakeCloud();
  const a = device({ n: "cloud" }, cloud);
  await a.sync.sync();
  const b = device({ n: "local" }, cloud);
  const previousBackup = '{"previous":"backup"}';
  b.storage.setItem(SYNC_BACKUP_KEY, previousBackup);
  const before = b.storage.getItem(ROOT_SAVE_KEY);
  // every write except the backup slot fails (quota): writeRootSave(incoming) is blocked
  const sync = createCloudSync({ storage: failingStorage(b.storage, (key) => key !== SYNC_BACKUP_KEY), transport: cloud, userId: "user-1", linkedAccountId: "acc-1" });
  assert.equal((await sync.restore()).status, "blocked");
  assert.equal(b.storage.getItem(SYNC_BACKUP_KEY), previousBackup, "previous backup survives a failed restore");
  assert.equal(b.storage.getItem(ROOT_SAVE_KEY), before, "current save untouched");
});

test("restore blocked with no previous backup leaves no backup behind", async () => {
  const cloud = createFakeCloud();
  const a = device({ n: "cloud" }, cloud);
  await a.sync.sync();
  const b = device({ n: "local" }, cloud);
  const before = b.storage.getItem(ROOT_SAVE_KEY);
  const sync = createCloudSync({ storage: failingStorage(b.storage, (key) => key !== SYNC_BACKUP_KEY), transport: cloud, userId: "user-1", linkedAccountId: "acc-1" });
  assert.equal((await sync.restore()).status, "blocked");
  assert.equal(b.storage.getItem(SYNC_BACKUP_KEY), null, "no backup is left claiming a restore happened");
  assert.equal(b.storage.getItem(ROOT_SAVE_KEY), before, "current save untouched");
});

test("restore whose backup write fails is blocked and never writes the incoming save", async () => {
  const cloud = createFakeCloud();
  const a = device({ n: "cloud" }, cloud);
  await a.sync.sync();
  const b = device({ n: "local" }, cloud);
  const previousBackup = '{"previous":"backup"}';
  b.storage.setItem(SYNC_BACKUP_KEY, previousBackup);
  const before = b.storage.getItem(ROOT_SAVE_KEY);
  const sync = createCloudSync({ storage: failingStorage(b.storage, (key) => key === SYNC_BACKUP_KEY), transport: cloud, userId: "user-1", linkedAccountId: "acc-1" });
  assert.equal((await sync.restore()).status, "blocked", "no backup, no restore: proceeding would silently lose the local save");
  assert.equal(b.storage.getItem(ROOT_SAVE_KEY), before, "incoming not written");
  assert.equal(b.storage.getItem(SYNC_BACKUP_KEY), previousBackup, "previous backup untouched");
});
