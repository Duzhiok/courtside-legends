/**
 * Where Player Voice submissions go. Nothing is registered today, so Submit stays disabled and honest. A real
 * adapter (the server endpoint planned in ADR-010; never client-held credentials) registers itself here:
 *   setFeedbackTransport(async ({ category, stars, note, lang, owner, attachments }) => true | false)
 * `attachments` are [{ id, name, type, size, width, height, blob }] already <= 2 MB each.
 */
let transport = null;
// Only a callable sender registers (B456): a class is typeof "function" but throws when
// called, so accepting one would enable Submit for a transport that can never send;
// a revoked/throwing proxy likewise stays unregistered rather than penetrating.
const isSender = (fn) => {
  if (typeof fn !== "function") return false;
  try { void fn.name; return !/^class[\s{]/.test(Function.prototype.toString.call(fn)); } catch { return false; }
};
export const setFeedbackTransport = (fn) => { transport = isSender(fn) ? fn : null; };
export const getFeedbackTransport = () => transport;
