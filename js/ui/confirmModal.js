import { getLang } from "../i18n.js";

let activeRequest = null;

// B423: corrupt options must not throw (null used to break the destructure, a
// throwing getter broke the call) or fabricate labels/consent. Only a real
// record's real string fields are honoured; `notice` counts only as real
// true -- notice:"false" used to hide the cancel button and resolve the
// truthy string "false" on dismiss, reading as consent.
const readOption = (options, key) => {
  if (!options || typeof options !== "object" || Array.isArray(options)) return undefined;
  try { return options[key]; } catch { return undefined; }
};
const labelOf = (value, fallback) => (typeof value === "string" ? value : fallback);
const query = (selector) => {
  try { return document.querySelector(selector); } catch { return null; }
};

/** `notice: true` = information only: one button, resolves true when dismissed. */
export function confirmAction(message, options) {
  // A non-string message has nothing honest to show: refuse (resolve false)
  // rather than fabricate "[object Object]"/"123" text or throw on a Symbol.
  if (typeof message !== "string") return Promise.resolve(false);
  // Defaults follow the current language so callers that only pass a message
  // (or only title/accept) still get a fully translated dialog.
  const en = getLang() === "en";
  const title = labelOf(readOption(options, "title"), en ? "Please confirm" : "请确认");
  const acceptLabel = labelOf(readOption(options, "acceptLabel"), en ? "Confirm" : "确定");
  const cancelLabel = labelOf(readOption(options, "cancelLabel"), en ? "Cancel" : "取消");
  const notice = readOption(options, "notice") === true;
  if (typeof document === "undefined" || typeof window === "undefined") {
    return Promise.resolve(false);
  }
  const dialog = query("#app-confirm-dialog");
  const titleEl = query("#app-confirm-title");
  const messageEl = query("#app-confirm-message");
  const accept = query("#app-confirm-accept");
  const cancel = query("#app-confirm-cancel");
  if (!dialog || !titleEl || !messageEl || !accept || !cancel) {
    try {
      if (notice) {
        window.alert(message);
        return Promise.resolve(true);
      }
      return Promise.resolve(window.confirm(message));
    } catch {
      return Promise.resolve(false);
    }
  }

  // Supersede any pending request: resolve it false and detach its cancel
  // listener, so a stale listener cannot later kill this request unresolved.
  // A dialog already open with no pending request belongs to something else:
  // refuse rather than hijack it (showModal would throw InvalidStateError).
  const superseding = activeRequest !== null;
  if (superseding) {
    const stale = activeRequest;
    activeRequest = null;
    try { dialog.removeEventListener("cancel", stale.onCancel); } catch { /* already gone */ }
    stale.resolve(false);
  } else {
    let alreadyOpen = false;
    try { alreadyOpen = dialog.open === true; } catch { alreadyOpen = true; }
    if (alreadyOpen) return Promise.resolve(false);
  }
  try {
    titleEl.textContent = title;
    messageEl.textContent = message;
    accept.textContent = acceptLabel;
    cancel.textContent = cancelLabel;
    cancel.hidden = notice;
  } catch {
    return Promise.resolve(false);
  }
  try { accept.focus(); } catch { /* focus is cosmetic */ }

  return new Promise((resolve) => {
    const request = { resolve, onCancel: null };
    const finish = (value) => {
      if (activeRequest !== request) return;
      activeRequest = null;
      try { dialog.close(); } catch { /* not open */ }
      try { dialog.removeEventListener("cancel", request.onCancel); } catch { /* already gone */ }
      resolve(value);
    };
    request.onCancel = () => finish(notice);
    activeRequest = request;
    try {
      accept.onclick = () => finish(true);
      cancel.onclick = () => finish(false);
      dialog.addEventListener("cancel", request.onCancel, { once: true });
      // An overlapping confirm reuses the already-open dialog; showModal on
      // an open dialog throws InvalidStateError and used to reject/hang.
      if (!superseding) dialog.showModal();
    } catch {
      finish(false);
    }
  });
}
