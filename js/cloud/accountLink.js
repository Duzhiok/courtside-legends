/**
 * Local account <-> cloud user mapping (DB2). Local ids never change (saves, owners, shop all reference them); signing in
 * only adds a LINK. Rules: linking needs the player's explicit confirmation; a local account belongs to at most one cloud
 * user and a cloud user to at most one local account on a device; nothing syncs under a user that is not the linked one.
 */
export const LINKS_KEY = "cls_cloud_links_v1";

// Corrupt-input guards (B419): ids and confirmation are only trusted at their
// real types (non-empty strings / true), stored entries only as string->string,
// and prototype keys ("constructor"/"__proto__") are ordinary ids, never
// inherited values. A failed write is reported, never claimed as linked.
const isId = (v) => typeof v === "string" && v.length > 0;
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export function createAccountLinks(storage) {
  const read = () => {
    try {
      const raw = storage.getItem(LINKS_KEY);
      if (typeof raw !== "string" || !raw) return {};
      const v = JSON.parse(raw);
      if (!v || typeof v !== "object" || Array.isArray(v)) return {};
      const links = Object.create(null);
      for (const [id, user] of Object.entries(v)) if (isId(id) && isId(user)) links[id] = user;
      return links;
    } catch {
      return {};
    }
  };
  const write = (links) => { try { storage.setItem(LINKS_KEY, JSON.stringify(links)); return true; } catch { return false; } };
  return {
    userOf: (localId) => { if (!isId(localId)) return null; const links = read(); return own(links, localId) ? links[localId] : null; },
    localOf: (userId) => { if (!isId(userId)) return null; const links = read(); return Object.keys(links).find((id) => links[id] === userId) || null; },
    /** Link localId to userId. Only with `confirmed: true` (the player agreed to move/attach this progress). */
    link(localId, userId, opts = {}) {
      if (!isId(localId) || !isId(userId)) return { ok: false, reason: "missing-id" };
      let confirmed = false;
      try { confirmed = !!opts && typeof opts === "object" && opts.confirmed === true; } catch { confirmed = false; }
      const links = read();
      if (own(links, localId) && links[localId] === userId) return { ok: true, already: true };
      if (own(links, localId)) return { ok: false, reason: "account-linked-to-other-user" };
      const owner = Object.keys(links).find((id) => links[id] === userId);
      if (owner) return { ok: false, reason: "user-linked-to-other-account", localId: owner };
      if (!confirmed) return { ok: false, reason: "needs-confirmation" };
      if (!write({ ...links, [localId]: userId })) return { ok: false, reason: "storage-unavailable" };
      return { ok: true };
    },
    unlink(localId) {
      if (!isId(localId)) return;
      const { [localId]: _gone, ...rest } = read();
      write(rest);
    },
    /** May this local account sync under this signed-in user? */
    allows: (localId, userId) => isId(localId) && isId(userId) && read()[localId] === userId,
  };
}
