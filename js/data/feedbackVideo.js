/**
 * Player Voice video attachment: ONE short screen recording, MP4 or WebM, at most 20 MB.
 * Videos are not re-encoded on the device (that needs a real transcoder), so a bigger file is refused honestly.
 * The real type is read from the first bytes; file.type is only a claim. Pure logic, runs in Node tests.
 */
export const FEEDBACK_VIDEO_MAX = 1;
export const FEEDBACK_VIDEO_BYTES = 20 * 1024 * 1024;
export const FEEDBACK_VIDEO_TYPES = ["video/mp4", "video/webm"];

/** WebM = EBML header 1A 45 DF A3. MP4 = "ftyp" at byte 4; an Apple "qt  " brand is a .mov, not MP4, so it is refused. */
export function sniffVideoType(bytes) {
  // Only real bytes sniff (B422): an array-like object used to fabricate a
  // type, out-of-byte values wrapped through String.fromCharCode, and a
  // throwing length/element getter escaped. Anything else is "not a video".
  try {
    if (!Array.isArray(bytes) && !(bytes instanceof Uint8Array)) return null;
    const byte = (i) => (Number.isInteger(bytes[i]) && bytes[i] >= 0 && bytes[i] <= 255 ? bytes[i] : -1);
    if (bytes.length >= 4 && byte(0) === 0x1a && byte(1) === 0x45 && byte(2) === 0xdf && byte(3) === 0xa3) return "video/webm";
    const ftyp = [0x66, 0x74, 0x79, 0x70];
    if (bytes.length >= 12 && ftyp.every((v, i) => byte(4 + i) === v)) {
      const brand = [byte(8), byte(9), byte(10), byte(11)];
      if (brand.includes(-1)) return null;
      return String.fromCharCode(...brand) === "qt  " ? null : "video/mp4";
    }
  } catch {
    return null;
  }
  return null;
}

let nextId = 0;
const makeId = () => `vid_${Date.now().toString(36)}_${(nextId++).toString(36)}`;
// Only a real string is a name (B422): a toString object fabricated the stored
// filename and a throwing name getter escaped setVideo's never-throws contract.
const safeName = (file) => {
  try {
    const name = file?.name;
    return typeof name === "string" ? name : "";
  } catch {
    return "";
  }
};
const baseName = (name) => (typeof name === "string" ? name : "").replace(/\.[^.]*$/, "").replace(/[^\w\u4e00-\u9fff-]+/g, "_").slice(0, 40) || "video";

/** null when acceptable, else the reason: empty | huge | type. Returns the sniffed type through `out.type`. */
export async function checkVideoFile(file, out = {}) {
  // Only a real integer is a size (B422): "1000"/true/1000n used to pass as a
  // file, a Symbol/throwing size getter threw, and a null/frozen `out` threw
  // on the type write-back. Corrupt size reads as the existing "empty".
  let size;
  try {
    size = file?.size;
  } catch {
    return "empty";
  }
  if (!Number.isInteger(size) || size <= 0) return "empty";
  if (size > FEEDBACK_VIDEO_BYTES) return "huge";
  let type = null;
  try {
    type = sniffVideoType(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  } catch {
    type = null;
  }
  try {
    out.type = type;
    out.size = size;
  } catch { /* a corrupt out bag cannot throw */ }
  return type ? null : "type";
}

/**
 * Set the one video (choosing again replaces it). Never throws; on any failure the current list is returned untouched.
 * -> { list, rejected: [{ name, reason }] }   reason: empty | huge | type
 */
export async function setVideo(list, file) {
  const meta = {};
  const bad = await checkVideoFile(file, meta);
  if (bad) return { list, rejected: [{ name: safeName(file), reason: bad }] };
  const item = { id: makeId(), kind: "video", name: `${baseName(safeName(file))}.${meta.type === "video/webm" ? "webm" : "mp4"}`, type: meta.type, size: meta.size, width: 0, height: 0, blob: file };
  // A corrupt list/entry falls back to the kept-images shape (B422): a null or
  // string list and null/throwing entries used to throw despite the contract.
  const kept = (Array.isArray(list) ? list : []).filter((a) => {
    try {
      return !!a && typeof a.type === "string" && !FEEDBACK_VIDEO_TYPES.includes(a.type);
    } catch {
      return false;
    }
  });
  return { list: [...kept, item], rejected: [] };
}
