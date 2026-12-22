import express from "express";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import net from "node:net";
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ZipWriter, readZip } from "./zip.js";
import { I18nError, errBody, localizeErrors, tr, pickLang, pagePayload, localeVersion, escapeHtml as esc } from "./i18n.js";
import { generateSecret, verifyTotp, otpauthUri, generateRecoveryCodes, hashRecovery, normalizeRecovery } from "./twofa.js";
import { isVectorDrawable, vectorDrawableSize, vectorDrawableToSvg } from "./vectordrawable.js";
const execFileAsync = promisify(execFile);

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ACCESS_USERNAME = (process.env.ICON_SHELF_USERNAME || "admin").trim() || "admin";
const ACCESS_PASSWORD = process.env.ICON_SHELF_PASSWORD || "";
const SESSION_COOKIE = "icon_shelf_session";
const TRUST_COOKIE = "icon_shelf_trusted";
const TRUST_MS = 48 * 60 * 60 * 1000;
let trusted = {}; // sha256(token) -> expiry (ms). Lets a device skip the 2FA code for 48 hours.
const sessions = new Map();
const loginAttempts = new Map();
const challenges = new Map(); // password-verified logins waiting for a 2FA code
let twofa = { enabled: false, secret: "", lastStep: 0, recovery: [] };
let pending2fa = null; // secret being set up, not active until a code is confirmed
let QRCode = null;
try { QRCode = (await import("qrcode")).default; } catch { console.warn("qrcode package not available; 2FA setup will show the manual key only."); }
const ICON_DIR = path.resolve(process.env.ICON_DIR || "/icons");
const PUBLIC_DIR = path.resolve("public");
const INDEX_FILE = path.join(ICON_DIR, ".icon-shelf-index.json");
const TWOFA_FILE = path.join(ICON_DIR, ".icon-shelf-2fa.json");
const SHARES_FILE = path.join(ICON_DIR, ".icon-shelf-shares.json");
const BUNDLES_FILE = path.join(ICON_DIR, ".icon-shelf-bundles.json");
const TRUSTED_FILE = path.join(ICON_DIR, ".icon-shelf-trusted.json");
const SETTINGS_FILE = path.join(ICON_DIR, ".icon-shelf-settings.json");
const BIN_DIR = path.join(ICON_DIR, ".icon-shelf-bin"); // deleted icons wait here until restored or auto-deleted
const BIN_FILE = path.join(ICON_DIR, ".icon-shelf-bin.json");
const USERS_FILE = path.join(ICON_DIR, ".icon-shelf-users.json");
let users = []; // extra accounts made by the admin: { id, username, salt, hash, readOnly, collections, created }. collections: null = every collection, array = a read-only account may only see those collections (and their subfolders)
let settings = { lanNoLogin: false, binDays: 30 }; // lanNoLogin: skip the sign-in screen for devices on the local network
let shares = {}; // token -> icon path (relative to ICON_DIR)
let bundles = {}; // token -> { files: [icon paths], created: ISO date } — public ZIP bundles of several icons
let iconIndex = { version: 1, files: [] };
const listCache = new Map(); // pre-compressed /api/icons responses, cleared whenever the index changes
let indexRefresh = Promise.resolve();
let refreshTimer;

app.use(express.json({ limit: "64mb" }));
app.use(localizeErrors);

// ---- Public share links (no login required) ----
async function loadShares() {
  try { const parsed = JSON.parse(await fs.readFile(SHARES_FILE, "utf8")); if (parsed && typeof parsed === "object") shares = parsed; } catch {}
}
let shareWrite = Promise.resolve();
function saveShares() {
  const run = async () => {
    const temp = `${SHARES_FILE}.${process.pid}.tmp`;
    await fs.writeFile(temp, JSON.stringify(shares), "utf8");
    await fs.rename(temp, SHARES_FILE);
  };
  shareWrite = shareWrite.then(run, run);
  return shareWrite;
}
async function loadBundles() {
  try {
    const parsed = JSON.parse(await fs.readFile(BUNDLES_FILE, "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) bundles = cleanBundles(parsed);
  } catch {}
}
function cleanBundleName(value) { return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80); }
function bundleZipName(bundle) {
  const base = bundle && bundle.name ? bundle.name.replace(/[\\/:*?"<>|]/g, "_").trim() : "";
  return (base || "icons-bundle") + ".zip";
}
function cleanBundles(input) {
  const out = {};
  for (const [token, b] of Object.entries(input || {})) {
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(token) || !b || !Array.isArray(b.files)) continue;
    const files = [];
    for (const f of b.files) { try { const n = iconPath(f); if (!files.includes(n)) files.push(n); } catch {} }
    const name = typeof b.name === "string" ? cleanBundleName(b.name) : "";
    if (files.length) out[token] = { files, created: typeof b.created === "string" ? b.created : new Date().toISOString(), ...(name ? { name } : {}) };
  }
  return out;
}
let bundleWrite = Promise.resolve();
function saveBundles() {
  const run = async () => {
    if (!Object.keys(bundles).length) { await fs.rm(BUNDLES_FILE, { force: true }); return; }
    const temp = `${BUNDLES_FILE}.${process.pid}.tmp`;
    await fs.writeFile(temp, JSON.stringify(bundles), "utf8");
    await fs.rename(temp, BUNDLES_FILE);
  };
  bundleWrite = bundleWrite.then(run, run);
  return bundleWrite;
}
// Several icons, one ZIP. Names inside the archive are the file names; clashes between collections get " (2)", " (3)", …
function zipEntryNames(files) {
  const used = new Set(), out = [];
  for (const f of files) {
    const base = path.posix.basename(f), ext = path.posix.extname(base), stem = base.slice(0, base.length - ext.length);
    let name = base, i = 2;
    while (used.has(name.toLowerCase())) name = `${stem} (${i++})${ext}`;
    used.add(name.toLowerCase());
    out.push({ file: f, entry: name });
  }
  return out;
}
async function zipEntriesFor(files) {
  const out = [];
  for (const item of zipEntryNames(files)) {
    try { const st = await fs.stat(absolute(item.file)); if (st.isFile()) out.push({ ...item, mtime: st.mtime }); } catch {}
  }
  return out;
}
// Streams the ZIP into `res`. Callers check that `entries` is not empty first.
async function streamIconZip(res, entries, filename, headers = {}) {
  let started = false;
  try {
    res.writeHead(200, {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename.replace(/[^A-Za-z0-9._ -]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "no-store",
      ...headers
    });
    started = true;
    const zip = new ZipWriter(res);
    for (const e of entries) {
      try { await zip.addFile(e.entry, absolute(e.file), e.mtime); }
      catch (error) { if (error.code === "ENOENT") continue; throw error; }
    }
    await zip.finish();
    res.end();
  } catch (error) {
    console.error("Icon ZIP failed:", error.message);
    if (!started) res.status(500).json(errBody(error)); else res.destroy(error);
  }
}
const zipStamp = () => new Date().toISOString().slice(0, 10);
function sharesFor(name) { return Object.entries(shares).filter(([, n]) => n === name).map(([token]) => token); }
async function renameShares(oldName, newName) {
  let changed = false;
  for (const [token, n] of Object.entries(shares)) {
    if (n === oldName) { shares[token] = newName; changed = true; }
    else if (n.startsWith(oldName + "/")) { shares[token] = newName + n.slice(oldName.length); changed = true; }
  }
  if (changed) await saveShares();
  let bundleChanged = false;
  for (const b of Object.values(bundles)) {
    b.files = b.files.map(n => {
      if (n === oldName) { bundleChanged = true; return newName; }
      if (n.startsWith(oldName + "/")) { bundleChanged = true; return newName + n.slice(oldName.length); }
      return n;
    });
  }
  if (bundleChanged) await saveBundles();
}
// Run fn over items with a bounded number of operations in flight (much faster than one at a time, especially on network volumes).
async function pmap(items, fn, limit = 16) {
  const out = new Array(items.length); let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
// Our own changes already update the index incrementally, so the folder watcher can skip the full re-scan they would trigger.
// (The periodic safety-net rescan still catches anything changed outside Icon Shelf in that short window.)
let watchQuietUntil = 0;
const quietWatcher = ms => { watchQuietUntil = Math.max(watchQuietUntil, Date.now() + ms); };
// Rename many files at once in the share and bundle lists: one pass and at most one save of each file.
async function renameSharesMany(pairs) {
  const map = new Map(pairs.map(p => [p.from, p.to]));
  let changed = false;
  for (const [token, n] of Object.entries(shares)) { const t = map.get(n); if (t) { shares[token] = t; changed = true; } }
  if (changed) await saveShares();
  let bundleChanged = false;
  for (const b of Object.values(bundles)) b.files = b.files.map(n => { const t = map.get(n); if (t) { bundleChanged = true; return t; } return n; });
  if (bundleChanged) await saveBundles();
}
async function removeShares(match) {
  let changed = false;
  for (const [token, n] of Object.entries(shares)) if (match(n)) { delete shares[token]; changed = true; }
  if (changed) await saveShares();
  let bundleChanged = false;
  for (const [token, b] of Object.entries(bundles)) {
    const kept = b.files.filter(n => !match(n));
    if (kept.length === b.files.length) continue;
    bundleChanged = true;
    if (kept.length) b.files = kept; else delete bundles[token];
  }
  if (bundleChanged) await saveBundles();
}
const MIME_TYPES = { ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".jxl": "image/jxl", ".ai": "application/illustrator", ".psd": "image/vnd.adobe.photoshop", ".xml": "application/xml" };
const mimeFor = ext => MIME_TYPES[ext] || "application/octet-stream";
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isPng = buf => buf.length >= 24 && buf.subarray(0, 8).equals(PNG_SIGNATURE);
function pngSize(buf) { return isPng(buf) ? { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) } : null; }

// JPEG: starts FF D8 FF. Dimensions come from the first Start-Of-Frame marker.
const isJpeg = buf => buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
function jpegSize(buf) {
  if (!isJpeg(buf)) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    let marker = buf[i + 1];
    if (marker === 0xff) { i++; continue; }              // fill bytes
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; } // no length
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return null;
}

// WebP: RIFF....WEBP, then a VP8 (lossy), VP8L (lossless) or VP8X (extended) chunk.
const isWebp = buf => buf.length >= 16 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP";
function webpSize(buf) {
  if (!isWebp(buf) || buf.length < 30) return null;
  const type = buf.toString("ascii", 12, 16);
  if (type === "VP8X") return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  if (type === "VP8L" && buf[20] === 0x2f) { const b = buf.readUInt32LE(21); return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 }; }
  if (type === "VP8 " && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  return null;
}

// JPEG XL: either a bare codestream (FF 0A) or an ISO-BMFF container (starts with a "JXL " box).
const JXL_CONTAINER = Buffer.from([0x00, 0x00, 0x00, 0x0c, 0x4a, 0x58, 0x4c, 0x20, 0x0d, 0x0a, 0x87, 0x0a]);
const isJxl = buf => buf.length >= 12 && ((buf[0] === 0xff && buf[1] === 0x0a) || buf.subarray(0, 12).equals(JXL_CONTAINER));
function jxlCodestream(buf) {
  if (buf[0] === 0xff && buf[1] === 0x0a) return buf;
  let i = 12;
  while (i + 8 <= buf.length) {
    let size = buf.readUInt32BE(i); const type = buf.toString("ascii", i + 4, i + 8); let header = 8;
    if (size === 1) { if (i + 16 > buf.length) break; size = Number(buf.readBigUInt64BE(i + 8)); header = 16; }
    else if (size === 0) size = buf.length - i;
    if (size < header) break;
    if (type === "jxlc") return buf.subarray(i + header, Math.min(buf.length, i + size));
    if (type === "jxlp") return buf.subarray(i + header + 4, Math.min(buf.length, i + size)); // first partial box holds the header
    i += size;
  }
  return null;
}
function jxlSize(buf) {
  if (!isJxl(buf)) return null;
  const cs = jxlCodestream(buf);
  if (!cs || cs.length < 8 || cs[0] !== 0xff || cs[1] !== 0x0a) return null;
  let bit = 16;
  const read = n => { let v = 0; for (let k = 0; k < n; k++, bit++) v |= ((cs[bit >> 3] >> (bit & 7)) & 1) << k; return v >>> 0; };
  const u32 = (a, b, c, d) => { const sel = read(2); return sel === 0 ? a : sel === 1 ? b : sel === 2 ? c : d; };
  const dim = () => { const sel = read(2); return sel === 0 ? read(9) + 1 : sel === 1 ? read(13) + 1 : sel === 2 ? read(18) + 1 : read(30) + 1; };
  try {
    const small = read(1);
    const height = small ? (read(5) + 1) * 8 : dim();
    const ratio = read(3);
    let width;
    if (ratio === 0) width = small ? (read(5) + 1) * 8 : dim();
    else { const r = [[1, 1], [12, 10], [4, 3], [3, 2], [16, 9], [5, 4], [2, 1]][ratio - 1]; width = Math.floor(height * r[0] / r[1]); }
    return width > 0 && height > 0 ? { width, height } : null;
  } catch { return null; }
}

// Adobe Photoshop: "8BPS" + version (1 = PSD, 2 = PSB). Height/width are big-endian uint32 at bytes 14 and 18.
const isPsd = buf => buf.length >= 26 && buf.toString("ascii", 0, 4) === "8BPS" && (buf.readUInt16BE(4) === 1 || buf.readUInt16BE(4) === 2);
function psdSize(buf) { return isPsd(buf) ? { width: buf.readUInt32BE(18), height: buf.readUInt32BE(14) } : null; }
// Adobe Illustrator: modern files are PDF-compatible ("%PDF-"); legacy files (before CS) are PostScript ("%!PS-Adobe").
const isAi = buf => buf.length >= 10 && (buf.toString("latin1", 0, 5) === "%PDF-" || buf.toString("latin1", 0, 10) === "%!PS-Adobe");
const isPdfBased = buf => buf.length >= 5 && buf.toString("latin1", 0, 5) === "%PDF-";

// Per-format check + dimension reader for the raster formats.
const RASTER = {
  ".png": { label: "PNG", valid: isPng, size: pngSize },
  ".jpg": { label: "JPEG", valid: isJpeg, size: jpegSize },
  ".jpeg": { label: "JPEG", valid: isJpeg, size: jpegSize },
  ".webp": { label: "WebP", valid: isWebp, size: webpSize },
  ".jxl": { label: "JPEG XL", valid: isJxl, size: jxlSize },
  ".psd": { label: "PSD", valid: isPsd, size: psdSize },
  ".ai": { label: "AI", valid: isAi, size: () => null },
  ".xml": { label: "XML", valid: isVectorDrawable, size: vectorDrawableSize }, // Android VectorDrawable
};
// Formats a browser cannot show: they are only ever downloaded, never rendered inline.
const DOWNLOAD_ONLY = new Set([".eps", ".ai", ".psd", ".xml"]);
const downloadType = ext => ext === ".eps" ? "application/postscript" : mimeFor(ext);

// <adobe-helpers>
const PSD_MODES = { 0: "Bitmap", 1: "Grayscale", 2: "Indexed", 3: "RGB", 4: "CMYK", 7: "Multichannel", 8: "Duotone", 9: "Lab" };
const psdMode = buf => (isPsd(buf) ? buf.readUInt16BE(24) : null);
// Reads colour mode, bit depth, resolution and layer count straight from the Photoshop file structure (no external tools).
async function psdInfo(fh) {
  const h = Buffer.alloc(26);
  const { bytesRead } = await fh.read(h, 0, 26, 0);
  if (bytesRead < 26 || !isPsd(h)) return {};
  const version = h.readUInt16BE(4), mode = h.readUInt16BE(24);
  const out = { width: h.readUInt32BE(18), height: h.readUInt32BE(14), details: { colorMode: PSD_MODES[mode] || `Mode ${mode}`, bitDepth: h.readUInt16BE(22) } };
  const readNum = async (off, size) => {
    const b = Buffer.alloc(size); const r = await fh.read(b, 0, size, off);
    return r.bytesRead === size ? Number(size === 8 ? b.readBigUInt64BE(0) : b.readUInt32BE(0)) : null;
  };
  let off = 26;
  const cmLen = await readNum(off, 4); if (cmLen === null) return out;
  off += 4 + cmLen;
  const resLen = await readNum(off, 4); if (resLen === null) return out;
  const resStart = off + 4; off = resStart + resLen;
  if (resLen >= 12 && resLen <= 16 * 1024 * 1024) { // image resources: block 1005 holds the resolution
    const rb = Buffer.alloc(resLen); await fh.read(rb, 0, resLen, resStart);
    let i = 0;
    while (i + 12 <= resLen && rb.toString("latin1", i, i + 4) === "8BIM") {
      const id = rb.readUInt16BE(i + 4), nameLen = rb[i + 6];
      let p = i + 7 + nameLen; if ((1 + nameLen) % 2) p++;
      if (p + 4 > resLen) break;
      const len = rb.readUInt32BE(p); p += 4;
      if (id === 1005 && len >= 16 && p + 6 <= resLen) {
        const ppi = rb.readUInt32BE(p) / 65536, perCm = rb.readUInt16BE(p + 4) === 2;
        const dpi = Math.round(perCm ? ppi * 2.54 : ppi); if (dpi > 0) out.details.dpi = dpi;
        break;
      }
      i = p + len + (len % 2);
    }
  }
  const lenSize = version === 2 ? 8 : 4; // layer and mask section: PSB uses 8-byte lengths
  const maskLen = await readNum(off, lenSize);
  if (maskLen) {
    const layerInfoLen = await readNum(off + lenSize, lenSize);
    if (layerInfoLen) {
      const c = Buffer.alloc(2); const r = await fh.read(c, 0, 2, off + 2 * lenSize);
      if (r.bytesRead === 2 && Math.abs(c.readInt16BE(0)) > 0) out.details.layers = Math.abs(c.readInt16BE(0));
    }
  }
  return out;
}
// Page boxes of a PDF-compatible AI file, via pdfinfo (poppler-utils). Priority ArtBox > CropBox > MediaBox; values are points (= pixels at 72 ppi).
function parsePdfBoxes(text) {
  const n = "(-?[\\d.]+)", boxes = {};
  for (const m of String(text).matchAll(new RegExp(`(?:^|\\n)(?:Page\\s+\\d+\\s+)?(MediaBox|CropBox|ArtBox):\\s+${n}\\s+${n}\\s+${n}\\s+${n}`, "g"))) boxes[m[1]] = [m[2], m[3], m[4], m[5]].map(Number);
  const box = boxes.ArtBox ? "ArtBox" : boxes.CropBox ? "CropBox" : boxes.MediaBox ? "MediaBox" : null;
  if (!box) return null;
  const b = boxes[box], width = Math.round(b[2] - b[0]), height = Math.round(b[3] - b[1]);
  return width > 0 && height > 0 ? { box, width, height } : null;
}
async function pdfBox(abs) {
  try {
    const { stdout } = await execFileAsync("pdfinfo", ["-box", "-f", "1", "-l", "1", abs], { encoding: "utf8", timeout: 15000, maxBuffer: 1024 * 1024 });
    return parsePdfBoxes(stdout);
  } catch { return null; }
}
// Legacy (PostScript) Illustrator files carry their size in a DSC comment near the top.
function psBBox(buf) {
  const t = buf.toString("latin1", 0, Math.min(buf.length, 65536)), n = "(-?[\\d.eE+-]+)";
  const m = t.match(new RegExp(`%%HiResBoundingBox:\\s*${n}\\s+${n}\\s+${n}\\s+${n}`)) || t.match(new RegExp(`%%BoundingBox:\\s*${n}\\s+${n}\\s+${n}\\s+${n}`));
  if (!m) return null;
  const width = Math.round(m[3] - m[1]), height = Math.round(m[4] - m[2]);
  return width > 0 && height > 0 ? { width, height } : null;
}
async function adobeInfo(abs, ext) {
  const fh = await fs.open(abs, "r");
  try {
    if (ext === ".psd") return await psdInfo(fh);
    const head = Buffer.alloc(65536); const { bytesRead } = await fh.read(head, 0, head.length, 0); const h = head.subarray(0, bytesRead);
    if (isPdfBased(h)) { const pb = await pdfBox(abs); return pb ? { width: pb.width, height: pb.height } : {}; }
    return psBBox(h) || {};
  } catch { return {}; } finally { await fh.close(); }
}
// </adobe-helpers>
// Registered BEFORE the login gate on purpose: anyone with the link can view/use the icon.
// Only the single icon tied to the token is exposed, and the token is 128 bits of randomness.
app.get("/s/:token{/:filename}", async (req, res) => {
  try {
    const bundle = Object.hasOwn(bundles, req.params.token) ? bundles[req.params.token] : null;
    if (bundle && /^[A-Za-z0-9_-]{16,64}$/.test(req.params.token)) {
      const entries = await zipEntriesFor(bundle.files);
      if (!entries.length) return res.status(404).type("text").send(tr(pickLang(req), "server.linkUnavailable"));
      return await streamIconZip(res, entries, bundleZipName(bundle), {
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
        "Access-Control-Allow-Origin": "*",
        "Cross-Origin-Resource-Policy": "cross-origin",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow",
        "Cache-Control": "no-store"
      });
    }
    const name = shares[req.params.token];
    if (!name || !/^[A-Za-z0-9_-]{16,64}$/.test(req.params.token)) return res.status(404).type("text").send(tr(pickLang(req), "server.linkUnavailable"));
    const ext = path.extname(name).toLowerCase();
    const data = await fs.readFile(absolute(name));
    res.set({
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Allow-Origin": "*",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
      "Cache-Control": "public, max-age=300",
    });
    if (DOWNLOAD_ONLY.has(ext)) res.type(downloadType(ext)).set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(name))}`);
    else res.type(mimeFor(ext));
    res.send(data);
  } catch (error) { res.status(404).type("text").send(tr(pickLang(req), "server.linkUnavailable")); }
});

const loginPage = lang => { const t = (key, params) => esc(tr(lang, key, params)); return `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t("login.pageTitle")}</title><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="manifest" href="/manifest.webmanifest"><script>try{document.documentElement.className=localStorage.getItem('theme')==='light'?'light':'dark'}catch(e){document.documentElement.className='dark'}</script><style>
:root{color-scheme:dark;--bg:#191919;--panel:#242422;--line:#2c2c2a;--text:#f2f2ef;--muted:#aaa9a2;--field:#1d1d1b;--field-line:#3a3a38;--accent:#3378ff;--accent-soft:#1e2a42;--danger:#ff7886;--shadow:#00000066}
:root.light{color-scheme:light;--bg:#f5f5f5;--panel:#fff;--line:#e3e3e1;--text:#191918;--muted:#6f6f69;--field:#fcfcfb;--field-line:#d6d6d3;--accent:#0057ff;--accent-soft:#e5eeff;--danger:#d9485a;--shadow:#1920301f}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--text);font:15px system-ui,-apple-system,Segoe UI,sans-serif}.panel{width:min(100%,390px);padding:32px;border:1px solid var(--line);border-radius:22px;background:var(--panel);box-shadow:0 18px 55px var(--shadow)}h1{margin:0 0 8px;font-size:25px;letter-spacing:-.5px}.sub{margin:0 0 25px;color:var(--muted)}.field{display:block;width:100%;height:48px;padding:0 14px;border:1px solid var(--field-line);border-radius:12px;background:var(--field);color:inherit;font:inherit;outline:none}.pw{position:relative;display:block}.pw input.field{width:100%;padding-right:46px}.pw input::-ms-reveal{display:none}button.eye{position:absolute;top:0;bottom:0;right:0;width:44px;height:auto;margin:0;padding:0;display:grid;place-items:center;border:0;border-radius:10px;background:none;color:var(--muted);cursor:pointer}button.eye[hidden]{display:none}button.eye:hover{color:var(--text)}button.eye:focus-visible{outline:2px solid var(--accent);outline-offset:-3px}button.eye:not(.on) .slash{display:none}.field::placeholder{color:var(--muted)}#username{margin-bottom:12px}.field:focus{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 22%,transparent)}button{width:100%;height:48px;margin-top:14px;border:0;border-radius:12px;background:var(--accent);color:#fff;font:600 15px system-ui;cursor:pointer}button:disabled{opacity:.65;cursor:wait}.error{min-height:20px;margin:12px 0 0;color:var(--danger);font-size:13px}.brand{display:flex;align-items:center;gap:11px;margin-bottom:26px}.trust{display:flex;align-items:center;gap:9px;margin:14px 2px 0;color:var(--muted);font-size:14px;cursor:pointer;user-select:none}.trust input{width:17px;height:17px;margin:0;accent-color:var(--accent);cursor:pointer}.mark{width:38px;height:38px;border-radius:12px;display:grid;place-items:center;overflow:hidden}.mark img{display:block;width:100%;height:100%}.logo-light{display:none!important}:root.light .logo-light{display:block!important}:root.light .logo-default{display:none!important}button.themebtn{position:fixed;top:16px;right:16px;width:42px;height:42px;margin:0;padding:0;border:1px solid var(--line);border-radius:50%;background:var(--panel);color:var(--text);font-size:18px;line-height:1}button.themebtn:hover{background:var(--field)}
</style></head><body><button type='button' class='themebtn' id='theme' aria-label='${t("login.switchAppearance")}' title='${t("login.switchAppearance")}'></button><main class="panel"><div class="brand"><div class="mark"><img class="logo-default" src="/favicon.svg" alt="" width="38" height="38"><img class="logo-light" src="/icon-dark.svg" alt="" width="38" height="38"></div><strong>Icon Shelf</strong></div><h1>${t("login.welcome")}</h1><p class="sub">${t("login.intro")}</p><form id="login"><input class="field" id="username" type="text" autocomplete="username" placeholder="${t("login.username")}" required autofocus><span class="pw"><input class="field" id="password" type="password" autocomplete="current-password" placeholder="${t("login.password")}" required><button type="button" class="eye" id="eye" aria-label="${t("common.showPassword")}" aria-pressed="false"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M4 4l16 16"/></svg></button></span><label class="trust"><input type="checkbox" id="trust"><span>${t("login.trust")}</span></label><button id="submit" type="submit">${t("login.submit")}</button><p class="error" id="error" role="alert"></p></form></main><script>const L=${JSON.stringify({ failed: tr(lang, "login.failed"), twoFactorTitle: tr(lang, "login.twoFactorTitle"), twoFactorIntro: tr(lang, "login.twoFactorIntro"), verify: tr(lang, "login.verify"), show: tr(lang, "common.showPassword"), hide: tr(lang, "common.hidePassword") }).replace(/</g, "\\u003c")};const form=document.getElementById('login'),input=document.getElementById('password'),button=document.getElementById('submit'),error=document.getElementById('error'),user=document.getElementById('username'),trust=document.getElementById('trust'),sub=document.querySelector('.sub'),title=document.querySelector('h1');let challenge='';const eye=document.getElementById('eye');eye.onclick=()=>{const s=input.type==='password';input.type=s?'text':'password';eye.classList.toggle('on',s);eye.setAttribute('aria-pressed',String(s));eye.setAttribute('aria-label',s?L.hide:L.show)};let saved='';try{saved=localStorage.getItem('iconShelfUsername')||''}catch(e){}if(saved){user.value=saved;input.focus()}const keep=()=>{try{if(localStorage.getItem('iconShelfUsername'))localStorage.setItem('iconShelfUsername',user.value.trim())}catch(e){}};const root=document.documentElement,tb=document.getElementById('theme');function paint(){tb.textContent=root.classList.contains('light')?'\u263e':'\u2600'}paint();tb.onclick=()=>{const l=root.classList.toggle('light');root.classList.toggle('dark',!l);try{localStorage.setItem('theme',l?'light':'dark')}catch(e){}paint()};
async function post(url,body){const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const d=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error(d.error||L.failed),{code:d.code});return d}
form.addEventListener('submit',async e=>{e.preventDefault();button.disabled=true;error.textContent='';try{
if(!challenge){const d=await post('/api/login',{username:user.value,password:input.value,trust:trust.checked});keep();if(d.twoFactor){eye.hidden=true;challenge=d.challenge;title.textContent=L.twoFactorTitle;sub.textContent=L.twoFactorIntro;user.hidden=true;user.required=false;input.type='text';input.value='';input.placeholder='123456';input.autocomplete='one-time-code';input.focus();button.textContent=L.verify;return}location.reload();return}
await post('/api/login/2fa',{challenge:challenge,code:input.value,trust:trust.checked});location.reload()
}catch(err){error.textContent=err.message;if(err.code==='server.signInExpired'||err.code==='server.tooManyCodes')setTimeout(()=>location.reload(),1500);input.select()}finally{button.disabled=false}});</script></body></html>`; };

function getCookie(req, name) {
  const raw = req.headers.cookie || "";
  for (const part of raw.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return "";
}
function secureCookie(req) { return req.secure || req.headers["x-forwarded-proto"] === "https"; }
async function loadTwofa() {
  try { const parsed = JSON.parse(await fs.readFile(TWOFA_FILE, "utf8")); if (parsed?.enabled && parsed.secret) twofa = { enabled: true, secret: parsed.secret, lastStep: parsed.lastStep || 0, recovery: Array.isArray(parsed.recovery) ? parsed.recovery : [] }; } catch {}
}
async function saveTwofa() {
  if (!twofa.enabled) { await fs.rm(TWOFA_FILE, { force: true }); return; }
  const temp = `${TWOFA_FILE}.${process.pid}.tmp`;
  await fs.writeFile(temp, JSON.stringify(twofa), { encoding: "utf8", mode: 0o600 });
  await fs.rename(temp, TWOFA_FILE);
}
function clientKey(req) { return req.ip || req.socket.remoteAddress || "unknown"; }
function recentAttempts(key) { const now = Date.now(); const a = (loginAttempts.get(key) || []).filter(t => now - t < 15 * 60 * 1000); loginAttempts.set(key, a); return a; }
function tooMany(key) { return recentAttempts(key).length >= 8; }
function recordFailure(key) { const a = recentAttempts(key); a.push(Date.now()); loginAttempts.set(key, a); }
function usernameMatches(value) {
  const a = crypto.createHash("sha256").update(String(value || "").trim()).digest(), b = crypto.createHash("sha256").update(ACCESS_USERNAME).digest();
  return crypto.timingSafeEqual(a, b);
}
function passwordMatches(value) {
  const supplied = Buffer.from(String(value || "")), expected = Buffer.from(ACCESS_PASSWORD);
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}
// Accepts a 6-digit authenticator code or a one-time recovery code. Returns true if it was valid (and consumes it).
async function checkSecondFactor(input) {
  const step = verifyTotp(twofa.secret, input, twofa.lastStep);
  if (step) { twofa.lastStep = step; await saveTwofa(); return true; }
  if (normalizeRecovery(input).length === 10) {
    const hash = hashRecovery(input), index = twofa.recovery.indexOf(hash);
    if (index >= 0) { twofa.recovery.splice(index, 1); await saveTwofa(); return true; }
  }
  return false;
}
// ---- "Trust this device for 48 hours" (skips the 2FA code, never the password) ----
const hashToken = t => crypto.createHash("sha256").update(String(t)).digest("hex");
async function loadTrusted() {
  try { const parsed = JSON.parse(await fs.readFile(TRUSTED_FILE, "utf8")); if (parsed && typeof parsed === "object") trusted = parsed; } catch {}
  pruneTrusted();
}
function pruneTrusted() { const now = Date.now(); for (const [h, exp] of Object.entries(trusted)) if (!(exp > now)) delete trusted[h]; }
let trustedWrite = Promise.resolve();
function saveTrusted() {
  const run = async () => {
    pruneTrusted();
    if (!Object.keys(trusted).length) { await fs.rm(TRUSTED_FILE, { force: true }); return; }
    const temp = `${TRUSTED_FILE}.${process.pid}.tmp`;
    await fs.writeFile(temp, JSON.stringify(trusted), { encoding: "utf8", mode: 0o600 });
    await fs.rename(temp, TRUSTED_FILE);
  };
  trustedWrite = trustedWrite.then(run, run);
  return trustedWrite;
}
function isTrustedDevice(req) { const t = getCookie(req, TRUST_COOKIE); return Boolean(t) && (trusted[hashToken(t)] || 0) > Date.now(); }
async function trustDevice(req, res) {
  const token = crypto.randomBytes(32).toString("hex");
  trusted[hashToken(token)] = Date.now() + TRUST_MS;
  await saveTrusted();
  res.append("Set-Cookie", `${TRUST_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${TRUST_MS / 1000}${secureCookie(req) ? "; Secure" : ""}`);
}
// ---- Optional: no login on the local network ----
const BIN_DAYS = [-1, 0, 7, 14, 30, 60, 90]; // -1 = keep until emptied by hand, 0 = no bin (delete at once), otherwise days until auto-delete
async function loadSettings() {
  try { const parsed = JSON.parse(await fs.readFile(SETTINGS_FILE, "utf8")); if (parsed && typeof parsed === "object") settings.lanNoLogin = parsed.lanNoLogin === true; if (BIN_DAYS.includes(parsed.binDays)) settings.binDays = parsed.binDays; } catch {}
}
let settingsWrite = Promise.resolve();
function saveSettings() {
  const run = async () => {
    const temp = `${SETTINGS_FILE}.${process.pid}.tmp`;
    await fs.writeFile(temp, JSON.stringify(settings), { encoding: "utf8", mode: 0o600 });
    await fs.rename(temp, SETTINGS_FILE);
  };
  settingsWrite = settingsWrite.then(run, run);
  return settingsWrite;
}
// True for private/loopback/link-local addresses (10/8, 172.16/12, 192.168/16, 127/8, 169.254/16, ::1, fc00::/7, fe80::/10).
function isLanAddress(raw) {
  let ip = String(raw || "").toLowerCase().split("%")[0];
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  if (net.isIPv6(ip)) return ip === "::1" || /^f[cd][0-9a-f]{2}:/.test(ip) || /^fe[89ab][0-9a-f]:/.test(ip);
  return false;
}
// Reverse proxies (nginx, Caddy, Cloudflare Tunnel, ...) connect from a private address even when the real visitor is
// on the internet, so any request carrying forwarding headers is never treated as local.
const PROXY_HEADERS = ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-port", "x-real-ip", "forwarded", "cf-connecting-ip", "cf-ray", "true-client-ip", "x-client-ip", "via"];
function isLanRequest(req) {
  if (PROXY_HEADERS.some(h => req.headers[h] !== undefined)) return false;
  return isLanAddress(req.socket.remoteAddress);
}
// ---- Extra user accounts (created by the admin in Settings → Users) ----
// The account from ICON_SHELF_USERNAME / ICON_SHELF_PASSWORD is always the admin. Other accounts are either
// "standard" (manage icons, nothing else) or "read only" (look at, search and download icons only).
const MAX_USERS = 50;
const scryptAsync = promisify(crypto.scrypt);
async function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const key = await scryptAsync(String(password), Buffer.from(salt, "hex"), 64);
  return { salt, hash: key.toString("hex") };
}
let dummyCredential = null; // checked when a username does not exist, so a miss takes as long as a hit
async function userPasswordMatches(user, password) {
  const cred = user || (dummyCredential ||= await hashPassword(crypto.randomBytes(12).toString("hex")));
  const { hash } = await hashPassword(password, cred.salt);
  const a = Buffer.from(hash, "hex"), b = Buffer.from(cred.hash, "hex");
  return Boolean(user) && a.length === b.length && crypto.timingSafeEqual(a, b);
}
const findUserByName = name => users.find(u => u.username.toLowerCase() === String(name || "").trim().toLowerCase());
const publicUser = u => ({ id: u.id, username: u.username, readOnly: u.readOnly === true, collections: Array.isArray(u.collections) ? u.collections : null, created: u.created });
// Which collections a read-only account may see: null = all of them. An empty list means none (never "all"), so a deleted collection can only ever narrow access.
const allowedFor = u => (u.readOnly === true && Array.isArray(u.collections) ? u.collections : null);
const inAllowed = (allowed, name) => allowed == null || allowed.some(c => name.startsWith(c + "/"));
const canSee = (req, name) => inAllowed(req.allowed, name);
// A collection folder is listed when it is allowed, inside an allowed one, or the parent of an allowed one (so the folder tree still has a root).
const folderAllowed = (allowed, f) => allowed == null || allowed.some(c => f === c || f.startsWith(c + "/") || c.startsWith(f + "/"));
function cleanCollectionList(input) {
  if (input === null) return null;
  if (!Array.isArray(input)) throw new I18nError("server.collectionsInvalid");
  if (input.length > 500) throw new I18nError("server.tooManyCollections");
  const list = [...new Set(input.map(collectionName))];
  if (!list.length) throw new I18nError("server.chooseCollection");
  return list;
}
async function renameUserCollections(oldName, newName) {
  let changed = false;
  for (const u of users) {
    if (!Array.isArray(u.collections)) continue;
    const next = [...new Set(u.collections.map(c => c === oldName ? newName : c.startsWith(oldName + "/") ? newName + c.slice(oldName.length) : c))];
    if (next.join("\n") !== u.collections.join("\n")) { u.collections = next; changed = true; }
  }
  if (changed) await saveUsers();
}
async function dropUserCollections(name) {
  let changed = false;
  for (const u of users) {
    if (!Array.isArray(u.collections)) continue;
    const next = u.collections.filter(c => c !== name && !c.startsWith(name + "/"));
    if (next.length !== u.collections.length) { u.collections = next; changed = true; }
  }
  if (changed) await saveUsers();
}
async function loadUsers() {
  try {
    const parsed = JSON.parse(await fs.readFile(USERS_FILE, "utf8"));
    if (Array.isArray(parsed?.users)) users = parsed.users.filter(u => u && typeof u.id === "string" && typeof u.username === "string" && typeof u.salt === "string" && typeof u.hash === "string");
  } catch {}
}
let usersWrite = Promise.resolve();
function saveUsers() {
  const run = async () => {
    const temp = `${USERS_FILE}.${process.pid}.tmp`;
    await fs.writeFile(temp, JSON.stringify({ users }), { encoding: "utf8", mode: 0o600 });
    await fs.rename(temp, USERS_FILE);
  };
  usersWrite = usersWrite.then(run, run);
  return usersWrite;
}
function dropSessionsOf(userId) { for (const [token, sess] of sessions) if (sess.userId === userId) sessions.delete(token); }
function startSession(req, res, identity = {}) {
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, { expires: Date.now() + 7 * 24 * 60 * 60 * 1000, userId: identity.userId || "" });
  res.append("Set-Cookie", `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800${secureCookie(req) ? "; Secure" : ""}`);
}
// App icon + manifest are public so the sign-in page can show them too
app.get("/favicon.svg", (_req, res) => res.type("image/svg+xml").sendFile(path.join(PUBLIC_DIR, "favicon.svg")));
app.get("/icon-dark.svg", (_req, res) => res.type("image/svg+xml").sendFile(path.join(PUBLIC_DIR, "icon-dark.svg")));
app.get("/favicon.ico", (_req, res) => res.redirect(301, "/favicon.svg"));
app.get("/manifest.webmanifest", (_req, res) => res.type("application/manifest+json").sendFile(path.join(PUBLIC_DIR, "manifest.webmanifest")));
app.post("/api/login", async (req, res) => {
  try {
    if (!ACCESS_PASSWORD) return res.status(503).json(errBody("server.notConfigured"));
    const key = clientKey(req);
    if (tooMany(key)) return res.status(429).json(errBody("server.tooManyAttempts"));
    // Evaluate both checks so timing never reveals which one failed.
    const userOk = usernameMatches(req.body?.username), passOk = passwordMatches(req.body?.password);
    if (!userOk || !passOk) {
      // Not the admin: try the extra accounts. Always runs one scrypt, even for unknown names.
      const account = findUserByName(req.body?.username);
      if (await userPasswordMatches(account, req.body?.password)) {
        loginAttempts.delete(key);
        startSession(req, res, { userId: account.id });
        return res.json({ ok: true, readOnly: account.readOnly === true });
      }
      recordFailure(key);
      return res.status(401).json(errBody("server.badLogin"));
    }
    if (twofa.enabled && isTrustedDevice(req)) {
      loginAttempts.delete(key);
      startSession(req, res);
      return res.json({ ok: true, trusted: true });
    }
    if (twofa.enabled) {
      for (const [id, c] of challenges) if (c.expires < Date.now()) challenges.delete(id);
      const challenge = crypto.randomBytes(24).toString("hex");
      challenges.set(challenge, { expires: Date.now() + 5 * 60 * 1000, tries: 0, trust: req.body?.trust === true });
      return res.json({ twoFactor: true, challenge });
    }
    loginAttempts.delete(key);
    startSession(req, res);
    res.json({ ok: true });
  } catch (error) { res.status(500).json(errBody(error)); }
});
app.post("/api/login/2fa", async (req, res) => {
  try {
    const key = clientKey(req);
    if (tooMany(key)) return res.status(429).json(errBody("server.tooManyAttempts"));
    const id = String(req.body?.challenge || ""), challenge = challenges.get(id);
    if (!twofa.enabled || !challenge || challenge.expires < Date.now()) { challenges.delete(id); return res.status(401).json(errBody("server.signInExpired")); }
    if (++challenge.tries > 5) { challenges.delete(id); return res.status(401).json(errBody("server.tooManyCodes")); }
    if (!(await checkSecondFactor(req.body?.code))) { recordFailure(key); return res.status(401).json(errBody("server.badCode")); }
    challenges.delete(id); loginAttempts.delete(key);
    if (challenge.trust || req.body?.trust === true) await trustDevice(req, res);
    startSession(req, res);
    res.json({ ok: true, recoveryRemaining: twofa.recovery.length });
  } catch (error) { res.status(500).json(errBody(error)); }
});
app.post("/api/logout", (req, res) => {
  const token = getCookie(req, SESSION_COOKIE); if (token) sessions.delete(token);
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secureCookie(req) ? "; Secure" : ""}`);
  res.json({ ok: true });
});
app.use((req, res, next) => {
  if (!ACCESS_PASSWORD) return res.status(503).type("text").send(tr(pickLang(req), "server.notConfigured"));
  const token = getCookie(req, SESSION_COOKIE), sess = sessions.get(token);
  if (sess && sess.expires > Date.now()) {
    if (!sess.userId) { req.signedIn = true; req.role = "admin"; req.username = ACCESS_USERNAME; return next(); }
    // Look the account up on every request, so deleting it or changing its access takes effect immediately.
    const account = users.find(u => u.id === sess.userId);
    if (account) { req.signedIn = true; req.role = account.readOnly ? "viewer" : "user"; req.username = account.username; req.allowed = allowedFor(account); return next(); }
  }
  if (token) sessions.delete(token);
  if (settings.lanNoLogin && isLanRequest(req)) { req.viaLan = true; req.role = "admin"; return next(); }
  if (req.path.startsWith("/api/")) return res.status(401).json(errBody("server.signInRequired"));
  res.status(200).type("html").set("Vary", "Cookie, Accept-Language").send(loginPage(pickLang(req)));
});
// ---- What each kind of account may do ----
// admin    : everything (the ICON_SHELF_USERNAME account, and devices let in by "No login on local network")
// user     : everything with icons and collections, but not users, two-factor, access settings or backups
// viewer   : read only. GET requests plus the few POST requests that only read (ZIP download, titles, rescan)
const ADMIN_ONLY = [/^\/api\/users(\/|$)/, /^\/api\/2fa(\/|$)/, /^\/api\/backup(\/|$)/];
const VIEWER_POST_OK = new Set(["/api/icons-zip", "/api/icons/titles", "/api/icons/rescan"]);
app.use((req, res, next) => {
  const role = req.role || "admin";
  if (role === "admin") return next();
  let pathname = req.path;
  try { pathname = decodeURIComponent(pathname); } catch {}
  pathname = pathname.toLowerCase();
  if (!pathname.startsWith("/api/")) return next();
  if (ADMIN_ONLY.some(re => re.test(pathname)) || (pathname === "/api/settings" && req.method !== "GET"))
    return res.status(403).json(errBody("server.adminOnly"));
  if (role === "viewer" && req.method !== "GET" && req.method !== "HEAD" && !VIEWER_POST_OK.has(pathname))
    return res.status(403).json(errBody("server.readOnly"));
  next();
});
// Serve the (large) app page pre-compressed: ~140 KB -> ~37 KB over the wire, rebuilt only when the file changes.
const pageCaches = new Map(); // role -> compressed copies of the page
async function servePage(req, res, next) {
  try {
    const file = path.join(PUBLIC_DIR, "index.html");
    const st = await fs.stat(file);
    const role = req.role || "admin";
    const lang = pickLang(req), version = `${st.mtimeMs}-${localeVersion(lang)}`;
    const cacheKey = `${role}|${lang}`;
    let pageCache = pageCaches.get(cacheKey);
    if (!pageCache || pageCache.version !== version) {
      let html = (await fs.readFile(file, "utf8")).replace("<!--icon-shelf-i18n-->", `<script>window.__ICON_SHELF_I18N__=${JSON.stringify(pagePayload(lang)).replace(/</g, "\\u003c")}</script>`);
      if (role !== "admin") html = html.replace("<body>", `<body class="role-${role}">`);
      const raw = Buffer.from(html, "utf8");
      pageCache = { version, raw, br: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }), gz: zlib.gzipSync(raw, { level: 9 }), etag: `"${crypto.createHash("sha1").update(version + cacheKey).digest("hex").slice(0, 20)}"` };
      pageCaches.set(cacheKey, pageCache);
    }
    res.set({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache", ETag: pageCache.etag, Vary: "Accept-Encoding, Cookie, Accept-Language" });
    if (req.headers["if-none-match"] === pageCache.etag) return res.status(304).end();
    const accept = req.headers["accept-encoding"] || "";
    if (/\bbr\b/.test(accept)) return res.set("Content-Encoding", "br").send(pageCache.br);
    if (/\bgzip\b/.test(accept)) return res.set("Content-Encoding", "gzip").send(pageCache.gz);
    res.send(pageCache.raw);
  } catch (error) { next(error); }
}
app.get(["/", "/index.html"], servePage);
app.use(express.static(PUBLIC_DIR));

app.get("/api/settings", (req, res) => res.json({ lanNoLogin: settings.lanNoLogin, binDays: settings.binDays, viaLan: Boolean(req.viaLan), signedIn: Boolean(req.signedIn) }));
app.put("/api/settings", async (req, res) => {
  try {
    const hasLan = req.body?.lanNoLogin !== undefined, hasBin = req.body?.binDays !== undefined;
    if (!hasLan && !hasBin) return res.status(400).json(errBody("server.lanNoLoginInvalid"));
    if (hasLan && typeof req.body.lanNoLogin !== "boolean") return res.status(400).json(errBody("server.lanNoLoginInvalid"));
    if (hasBin && !BIN_DAYS.includes(req.body.binDays)) return res.status(400).json(errBody("server.binDaysInvalid"));
    if (hasLan) settings.lanNoLogin = req.body.lanNoLogin;
    if (hasBin) settings.binDays = req.body.binDays;
    await saveSettings();
    if (hasBin) await purgeBin();
    res.json({ lanNoLogin: settings.lanNoLogin, binDays: settings.binDays });
  } catch (error) { res.status(500).json(errBody(error)); }
});
app.get("/api/me", (req, res) => res.json({ role: req.role || "admin", username: req.username || ACCESS_USERNAME, readOnly: req.role === "viewer", collections: req.allowed || null }));
// ---- User accounts (admin only; every change asks for the admin password again) ----
function adminPasswordOk(req, res) {
  const key = clientKey(req);
  if (tooMany(key)) { res.status(429).json(errBody("server.tooManyAttempts")); return false; }
  if (!passwordMatches(req.body?.adminPassword)) { recordFailure(key); res.status(401).json(errBody("server.badAdminPassword")); return false; }
  return true;
}
function checkNewPassword(password) {
  if (typeof password !== "string" || password.length < 12) return "server.passwordTooShort";
  if (password.length > 200) return "server.passwordTooLong";
  return "";
}
app.get("/api/users", (_req, res) => res.json({ users: users.map(publicUser), max: MAX_USERS }));
app.post("/api/users", async (req, res) => {
  try {
    if (!adminPasswordOk(req, res)) return;
    const username = String(req.body?.username || "").trim();
    if (!/^[A-Za-z0-9._@-]{3,32}$/.test(username)) return res.status(400).json(errBody("server.usernameInvalid"));
    if (username.toLowerCase() === ACCESS_USERNAME.toLowerCase() || findUserByName(username)) return res.status(409).json(errBody("server.usernameTaken"));
    if (users.length >= MAX_USERS) return res.status(400).json(errBody("server.tooManyUsers", { count: MAX_USERS }));
    const problem = checkNewPassword(req.body?.password);
    if (problem) return res.status(400).json(errBody(problem));
    const user = { id: crypto.randomBytes(8).toString("hex"), username, ...(await hashPassword(req.body.password)), readOnly: req.body?.readOnly === true, collections: req.body?.collections === undefined ? null : cleanCollectionList(req.body.collections), created: new Date().toISOString() };
    users.push(user);
    await saveUsers();
    res.status(201).json({ user: publicUser(user) });
  } catch (error) { res.status(500).json(errBody(error)); }
});
app.patch("/api/users/:id", async (req, res) => {
  try {
    if (!adminPasswordOk(req, res)) return;
    const user = users.find(u => u.id === req.params.id);
    if (!user) return res.status(404).json(errBody("server.accountGone"));
    if (req.body?.readOnly !== undefined) {
      if (typeof req.body.readOnly !== "boolean") return res.status(400).json(errBody("server.readOnlyInvalid"));
      user.readOnly = req.body.readOnly;
    }
    if (req.body?.collections !== undefined) user.collections = cleanCollectionList(req.body.collections);
    if (req.body?.password !== undefined) {
      const problem = checkNewPassword(req.body.password);
      if (problem) return res.status(400).json(errBody(problem));
      Object.assign(user, await hashPassword(req.body.password));
      dropSessionsOf(user.id); // a new password signs that account out everywhere
    }
    await saveUsers();
    res.json({ user: publicUser(user) });
  } catch (error) { res.status(500).json(errBody(error)); }
});
app.delete("/api/users/:id", async (req, res) => {
  try {
    if (!adminPasswordOk(req, res)) return;
    const index = users.findIndex(u => u.id === req.params.id);
    if (index < 0) return res.status(404).json(errBody("server.accountGone"));
    const [gone] = users.splice(index, 1);
    dropSessionsOf(gone.id);
    await saveUsers();
    res.json({ ok: true });
  } catch (error) { res.status(500).json(errBody(error)); }
});
app.get("/api/2fa", (_req, res) => res.json({ enabled: twofa.enabled, recoveryRemaining: twofa.recovery.length, qrAvailable: Boolean(QRCode) }));
app.post("/api/2fa/setup", async (_req, res) => {
  try {
    if (twofa.enabled) return res.status(409).json(errBody("server.twofaAlreadyOn"));
    const secret = generateSecret(), uri = otpauthUri(secret, "Icon Shelf", ACCESS_USERNAME);
    pending2fa = { secret, expires: Date.now() + 15 * 60 * 1000 };
    const qrSvg = QRCode ? await QRCode.toString(uri, { type: "svg", margin: 1, errorCorrectionLevel: "M" }) : "";
    res.json({ secret, otpauth: uri, qrSvg });
  } catch (error) { res.status(500).json(errBody(error)); }
});
app.post("/api/2fa/enable", async (req, res) => {
  try {
    const key = clientKey(req);
    if (tooMany(key)) return res.status(429).json(errBody("server.tooManyAttempts"));
    if (twofa.enabled) return res.status(409).json(errBody("server.twofaAlreadyOn"));
    if (!pending2fa || pending2fa.expires < Date.now()) { pending2fa = null; return res.status(400).json(errBody("server.twofaSetupExpired")); }
    const step = verifyTotp(pending2fa.secret, req.body?.code, 0);
    if (!step) { recordFailure(key); return res.status(400).json(errBody("server.badCode")); }
    const recoveryCodes = generateRecoveryCodes(8);
    twofa = { enabled: true, secret: pending2fa.secret, lastStep: step, recovery: recoveryCodes.map(hashRecovery) };
    pending2fa = null;
    trusted = {}; await saveTrusted();
    await saveTwofa();
    res.json({ enabled: true, recoveryCodes });
  } catch (error) { res.status(500).json(errBody(error)); }
});
app.post("/api/2fa/disable", async (req, res) => {
  try {
    const key = clientKey(req);
    if (tooMany(key)) return res.status(429).json(errBody("server.tooManyAttempts"));
    if (!twofa.enabled) return res.json({ enabled: false });
    if (!passwordMatches(req.body?.password) || !(await checkSecondFactor(req.body?.code))) { recordFailure(key); return res.status(401).json(errBody("server.badPasswordOrCode")); }
    twofa = { enabled: false, secret: "", lastStep: 0, recovery: [] };
    trusted = {}; await saveTrusted();
    await saveTwofa();
    res.json({ enabled: false });
  } catch (error) { res.status(500).json(errBody(error)); }
});
app.get("/api/shares", (req, res) => {
  if (req.role === "viewer") return res.json({ shares: {}, bundles: [] }); // read-only accounts never see the public links
  const byIcon = {};
  for (const [token, name] of Object.entries(shares)) byIcon[name] = token;
  const list = Object.entries(bundles).map(([token, b]) => ({ token, files: b.files, created: b.created, name: b.name || "" })).sort((a, b) => String(b.created).localeCompare(String(a.created)));
  res.json({ shares: byIcon, bundles: list });
});
// ---- ZIP of several icons: download, and public ZIP bundle links ----
app.post("/api/icons-zip", async (req, res) => {
  try {
    const files = Array.isArray(req.body?.files) ? [...new Set(req.body.files.map(iconPath))] : [];
    if (!files.length) throw new I18nError("server.noIconsSelected");
    if (files.some(f => !canSee(req, f))) return res.status(403).json(errBody("server.noAccessToSome"));
    const entries = await zipEntriesFor(files);
    if (!entries.length) return res.status(404).json(errBody("server.noneExist"));
    await streamIconZip(res, entries, bundleZipName({ name: cleanBundleName(req.body?.name) }));
  } catch (error) { res.status(errorStatus(error)).json(errBody(error)); }
});
// QR code (SVG, always black on white so it scans in dark mode too) for a public link.
app.get("/api/qr", async (req, res) => {
  try {
    if (!QRCode) return res.status(503).json(errBody("server.qrMissing"));
    const text = String(req.query.text ?? "");
    if (!text || text.length > 1000) throw new I18nError("server.nothingToEncode");
    const svg = await QRCode.toString(text, { type: "svg", margin: 2, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } });
    res.set("Cache-Control", "private, max-age=3600").type("image/svg+xml").send(svg);
  } catch (error) { res.status(400).json(errBody(error)); }
});
app.post("/api/bundles", async (req, res) => {
  try {
    const files = Array.isArray(req.body?.files) ? [...new Set(req.body.files.map(iconPath))] : [];
    if (files.length < 2) throw new I18nError("server.zipNeedsTwo");
    const existing = (await zipEntriesFor(files)).map(e => e.file);
    if (existing.length < 2) throw new I18nError("server.zipNeedsTwoExisting");
    const key = [...existing].sort().join("\n");
    let token = Object.keys(bundles).find(t => [...bundles[t].files].sort().join("\n") === key);
    if (!token) {
      token = crypto.randomBytes(18).toString("base64url");
      bundles[token] = { files: existing, created: new Date().toISOString() };
      await saveBundles();
    }
    res.status(201).json({ token, files: bundles[token].files, created: bundles[token].created, url: `/s/${token}/icons-bundle.zip` });
  } catch (error) { res.status(errorStatus(error)).json(errBody(error)); }
});
app.patch("/api/bundles/:token", async (req, res) => {
  try {
    if (!Object.hasOwn(bundles, req.params.token)) return res.status(404).json(errBody("server.bundleGone"));
    const name = cleanBundleName(req.body?.name);
    if (name) bundles[req.params.token].name = name; else delete bundles[req.params.token].name;
    await saveBundles();
    res.json({ token: req.params.token, name });
  } catch (error) { res.status(errorStatus(error)).json(errBody(error)); }
});
app.delete("/api/bundles/:token", async (req, res) => {
  try {
    if (Object.hasOwn(bundles, req.params.token)) { delete bundles[req.params.token]; await saveBundles(); }
    res.status(204).end();
  } catch (error) { res.status(400).json(errBody(error)); }
});
app.post("/api/shares", async (req, res) => {
  try {
    const name = iconPath(req.body?.name);
    await fs.access(absolute(name));
    let token = sharesFor(name)[0];
    if (!token) { token = crypto.randomBytes(18).toString("base64url"); shares[token] = name; await saveShares(); }
    res.status(201).json({ name, token, url: `/s/${token}/${encodeURIComponent(path.basename(name))}` });
  } catch (error) { res.status(errorStatus(error)).json(errBody(error)); }
});
app.delete("/api/shares/{*filepath}", async (req, res) => {
  try { const name = iconPath(req.params.filepath); await removeShares(n => n === name); res.status(204).end(); }
  catch (error) { res.status(400).json(errBody(error)); }
});

// ---- Backup / restore of settings and shared-icon links ----
// Passwords and two-factor secrets are deliberately NOT part of a backup.
app.get("/api/backup", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({
    app: "icon-shelf",
    format: 1,
    created: new Date().toISOString(),
    server: { lanNoLogin: settings.lanNoLogin },
    shares: { ...shares },
    bundles: { ...bundles }
  });
});
// Applies the settings and share links stored in a backup (JSON backup file, or icon-shelf-backup.json inside a full ZIP backup).
async function applyBackupData(body) {
  let restored = 0, skipped = 0;
  if (body.shares && typeof body.shares === "object" && !Array.isArray(body.shares)) {
    const next = {};
    for (const [token, raw] of Object.entries(body.shares)) {
      try {
        if (!/^[A-Za-z0-9_-]{8,128}$/.test(token) || typeof raw !== "string") throw new Error("bad entry");
        const name = iconPath(raw);
        await fs.access(absolute(name));
        next[token] = name;
        restored++;
      } catch { skipped++; }
    }
    shares = next;
    await saveShares();
  }
  if (body.bundles && typeof body.bundles === "object" && !Array.isArray(body.bundles)) {
    const next = {};
    for (const [token, b] of Object.entries(cleanBundles(body.bundles))) {
      const kept = [];
      for (const f of b.files) { try { await fs.access(absolute(f)); kept.push(f); } catch {} }
      if (kept.length) next[token] = { ...b, files: kept };
    }
    bundles = next;
    await saveBundles();
  }
  if (typeof body.server?.lanNoLogin === "boolean") {
    settings.lanNoLogin = body.server.lanNoLogin;
    await saveSettings();
  }
  return { restoredShares: restored, skippedShares: skipped, lanNoLogin: settings.lanNoLogin };
}
app.post("/api/backup/restore", async (req, res) => {
  try {
    const body = req.body || {};
    if (body.app !== "icon-shelf") return res.status(400).json(errBody("server.notBackup"));
    res.json(await applyBackupData(body));
  } catch (error) { res.status(500).json(errBody(error)); }
});

// ---- Full backup: one ZIP with every icon file, empty collections, settings and share links ----
// Layout: icon-shelf-backup.json (settings + share links) and icons/<collection>/<file>.
// Passwords and two-factor secrets are deliberately NOT included.
const FULL_BACKUP_META = "icon-shelf-backup.json";
// Progress of running full backups, polled by the page: id -> { done, total, finished }
const backupJobs = new Map();
app.get("/api/backup/progress/:id", (req, res) => {
  const job = backupJobs.get(String(req.params.id));
  res.set("Cache-Control", "no-store");
  res.json(job ? { done: job.done, total: job.total, finished: job.finished } : { done: 0, total: 0, finished: false });
});
app.post("/api/backup/full", async (req, res) => {
  let started = false, job = null;
  const jobId = typeof req.body?.progressId === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(req.body.progressId) ? req.body.progressId : "";
  const endJob = () => { if (job) { job.finished = true; setTimeout(() => backupJobs.delete(jobId), 60000).unref(); } };
  try {
    await ensureRoot();
    const names = (await walk(ICON_DIR)).sort(NAME_SORT);
    const folders = (await walkDirectories(ICON_DIR)).sort(NAME_SORT);
    if (jobId) { job = { done: 0, total: names.length, finished: false }; backupJobs.set(jobId, job); }
    const prefs = req.body?.prefs && typeof req.body.prefs === "object" && !Array.isArray(req.body.prefs) ? req.body.prefs : undefined;
    const now = new Date();
    const stamp = now.toISOString().slice(0, 10);
    res.writeHead(200, {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="icon-shelf-full-backup-${stamp}.zip"`,
      "Cache-Control": "no-store"
    });
    started = true;
    const zip = new ZipWriter(res);
    const meta = { app: "icon-shelf", format: 2, full: true, created: now.toISOString(), icons: names.length, server: { lanNoLogin: settings.lanNoLogin }, shares: { ...shares }, bundles: { ...bundles }, ...(prefs ? { prefs } : {}) };
    await zip.addBuffer(FULL_BACKUP_META, Buffer.from(JSON.stringify(meta, null, 2), "utf8"), now);
    for (const folder of folders) await zip.addDirectory(`icons/${folder}`, now);
    for (const name of names) {
      let stat;
      try { stat = await fs.stat(absolute(name)); } catch (error) { if (error.code === "ENOENT") continue; throw error; }
      try { await zip.addFile(`icons/${name}`, absolute(name), stat.mtime); }
      catch (error) { if (error.code === "ENOENT") throw new I18nError("server.fileDisappeared", { name }); throw error; }
      if (job) job.done++;
    }
    await zip.finish();
    endJob();
    res.end();
  } catch (error) {
    endJob();
    console.error("Full backup failed:", error.message);
    if (!started) res.status(500).json(errBody(error));
    else res.destroy(error);
  }
});
app.post("/api/backup/restore-zip", express.raw({ type: () => true, limit: "2gb" }), async (req, res) => {
  const jobId = typeof req.query?.progressId === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(req.query.progressId) ? req.query.progressId : "";
  let job = null;
  const endJob = () => { if (job) { job.finished = true; setTimeout(() => backupJobs.delete(jobId), 60000).unref(); } };
  try {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json(errBody("server.noBackupFile"));
    let entries;
    try { entries = readZip(req.body); } catch (error) { return res.status(400).json(errBody(error)); }
    const metaEntry = entries.find(e => e.name === FULL_BACKUP_META);
    let meta;
    try { meta = JSON.parse(metaEntry.read().toString("utf8")); } catch { meta = null; }
    if (!meta || meta.app !== "icon-shelf") return res.status(400).json(errBody("server.notFullBackup"));
    await ensureRoot();
    let added = 0, replaced = 0, skippedIcons = 0;
    if (jobId) { job = { done: 0, total: entries.filter(e => e.name.startsWith("icons/") && e.name !== "icons/" && !e.dir).length, finished: false }; backupJobs.set(jobId, job); }
    for (const entry of entries) {
      if (!entry.name.startsWith("icons/") || entry.name === "icons/") continue;
      const rel = entry.name.slice(6);
      try {
        if (entry.dir) { await fs.mkdir(path.join(ICON_DIR, collectionName(rel.replace(/\/+$/, ""))), { recursive: true }); continue; }
        const target = absolute(rel);
        let exists = true;
        try { await fs.access(target); } catch { exists = false; }
        await fs.mkdir(path.dirname(target), { recursive: true });
        const temp = `${target}.${process.pid}.restore.tmp`;
        await fs.writeFile(temp, entry.read());
        await fs.rename(temp, target);
        exists ? replaced++ : added++;
      } catch { skippedIcons++; }
      if (job && !entry.dir) job.done++;
    }
    await refreshIconIndex();
    const applied = await applyBackupData(meta);
    endJob();
    res.json({ ...applied, addedIcons: added, replacedIcons: replaced, skippedIcons, prefs: meta.prefs && typeof meta.prefs === "object" ? meta.prefs : undefined });
  } catch (error) { endJob(); res.status(500).json(errBody(error)); }
});

function cleanPath(input) {
  const raw = Array.isArray(input) ? input.join("/") : String(input ?? "");
  if (!raw.trim()) throw new I18nError("server.invalidPath");
  const normalized = raw.replaceAll("\\", "/").replace(/^\/+/, "");
  const parts = normalized.split("/");
  if (parts.some(p => !p || p === "." || p === "..")) throw new I18nError("server.invalidPath");
  return normalized;
}
function svgPath(input) {
  const value = cleanPath(input);
  if (!value.toLowerCase().endsWith(".svg")) throw new I18nError("server.onlySvg");
  return value;
}
function iconPath(input) {
  const value = cleanPath(input);
  if (!/\.(svg|png|ico|eps|ai|psd|webp|jpe?g|jxl|xml)$/i.test(value)) throw new I18nError("server.unsupportedType");
  return value;
}
function absolute(input) {
  const target = path.resolve(ICON_DIR, iconPath(input));
  if (target !== ICON_DIR && !target.startsWith(ICON_DIR + path.sep)) throw new I18nError("server.invalidPath");
  return target;
}
async function ensureRoot() { await fs.mkdir(ICON_DIR, { recursive: true }); }
async function walk(dir, prefix = "") {
  const result = [], subdirs = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) { if (!entry.name.toLowerCase().startsWith(".icon-shelf-")) subdirs.push(walk(path.join(dir, entry.name), rel)); }
    else if (entry.isFile() && /\.(svg|png|ico|eps|ai|psd|webp|jpe?g|jxl|xml)$/i.test(entry.name)) result.push(rel);
  }
  for (const sub of await Promise.all(subdirs)) result.push(...sub);
  return result;
}
function errorStatus(error) {
  return error.code === "ENOENT" ? 404 : 400;
}

app.get("/api/icons", async (req, res) => {
  try {
    const withTitles = req.query.includeTitles === "1";
    const key = (withTitles ? "t" : "n") + (req.allowed ? "|" + req.allowed.join("\n") : ""); // restricted accounts get their own cached copy
    let entry = listCache.get(key);
    if (!entry) {
      const items = req.allowed ? iconIndex.files.filter(item => inAllowed(req.allowed, item.name)) : iconIndex.files;
      const files = items.map(item => item.name);
      const folders = [...new Set(files.map(f => f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : ""))].sort();
      const versions = {}, sizes = {};
      for (const item of items) { versions[item.name] = Math.round(item.mtimeMs || 0); sizes[item.name] = item.size || 0; }
      const titles = withTitles ? Object.fromEntries(items.filter(item => item.title).map(item => [item.name, item.title])) : undefined;
      const collections = (iconIndex.collections || []).filter(f => folderAllowed(req.allowed, f));
      const raw = Buffer.from(JSON.stringify({ files, folders, collections, versions, sizes, ...(titles ? { titles } : {}) }));
      entry = { raw, gz: raw.length > 1024 ? zlib.gzipSync(raw) : null };
      listCache.set(key, entry);
    }
    res.set("Cache-Control", "no-store").type("application/json");
    if (entry.gz && /\bgzip\b/.test(req.headers["accept-encoding"] || "")) res.set("Content-Encoding", "gzip").set("Vary", "Accept-Encoding").send(entry.gz);
    else res.send(entry.raw);
  } catch (error) { res.status(500).json(errBody(error)); }
});


// Force an immediate full re-scan of the icons folder (used by the Refresh button) and report what changed on disk.
app.post("/api/icons/rescan", async (req, res) => {
  try {
    const before = new Map(iconIndex.files.map(item => [item.name, `${item.size}:${item.mtimeMs}`]));
    const foldersBefore = new Set(iconIndex.collections || []);
    await refreshIconIndex();
    let added = 0, changed = 0, removed = 0;
    const seen = new Set();
    for (const item of iconIndex.files) {
      seen.add(item.name);
      if (!before.has(item.name)) added++;
      else if (before.get(item.name) !== `${item.size}:${item.mtimeMs}`) changed++;
    }
    for (const name of before.keys()) if (!seen.has(name)) removed++;
    const folders = (iconIndex.collections || []).filter(c => !foldersBefore.has(c)).length + [...foldersBefore].filter(c => !(iconIndex.collections || []).includes(c)).length;
    if (req.allowed) return res.set("Cache-Control", "no-store").json({ ok: true, added: 0, changed: 0, removed: 0, folders: 0, total: iconIndex.files.filter(item => inAllowed(req.allowed, item.name)).length }); // restricted accounts learn nothing about hidden icons
    res.set("Cache-Control", "no-store").json({ ok: true, added, changed, removed, folders, total: iconIndex.files.length });
  } catch (error) { res.status(500).json(errBody(error)); }
});


function collectionName(input) {
  const name = (Array.isArray(input) ? input.join("/") : String(input ?? "")).trim().replaceAll("\\", "/");
  const parts = name.split("/");
  if (!name || name.length > 180 || parts.some(part => !part.trim() || part === "." || part === ".." || part.length > 80 || /[\0]/.test(part))) throw new I18nError("server.invalidFolder");
  if (parts[0].toLowerCase().startsWith(".icon-shelf-")) throw new I18nError("server.reservedName");
  return parts.join("/");
}
async function walkDirectories(dir, prefix = "") {
  const result = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.toLowerCase().startsWith(".icon-shelf-")) continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    result.push(rel, ...await walkDirectories(path.join(dir, entry.name), rel));
  }
  return result;
}
async function folderExists(name) {
  try { return (await fs.stat(path.join(ICON_DIR, name))).isDirectory(); }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
}
app.post("/api/collections", async (req, res) => {
  try {
    await ensureRoot();
    const name = collectionName(req.body?.name);
    if (await folderExists(name)) throw new I18nError("server.collectionExists");
    await fs.mkdir(path.join(ICON_DIR, name), { recursive: true });
    await refreshIconIndex();
    res.status(201).json({ name });
  } catch (error) { res.status(400).json(errBody(error)); }
});
app.put("/api/collections/{*folderpath}", async (req, res) => {
  try {
    const oldName = collectionName(req.params.folderpath), newName = collectionName(req.body?.name);
    if (!(await folderExists(oldName))) throw new I18nError("server.collectionNotFound");
    if (oldName !== newName && await folderExists(newName)) throw new I18nError("server.collectionExists");
    if (oldName !== newName) { await fs.rename(path.join(ICON_DIR, oldName), path.join(ICON_DIR, newName)); await renameShares(oldName, newName); await renameUserCollections(oldName, newName); }
    await refreshIconIndex();
    res.json({ name: newName });
  } catch (error) { res.status(error.code === "ENOENT" ? 404 : 400).json(errBody(error)); }
});
app.delete("/api/collections/{*folderpath}", async (req, res) => {
  try {
    const name = collectionName(req.params.folderpath), folder = path.join(ICON_DIR, name);
    if (!(await folderExists(name))) throw new I18nError("server.collectionNotFound");
    // Preserve every icon: move files out to the library root before removing the folder.
    const files = await walk(folder);
    for (const rel of files) {
      const source = path.join(folder, rel);
      const base = path.basename(rel);
      const ext = path.extname(base), stem = path.basename(base, ext);
      let targetName = base, target = path.join(ICON_DIR, targetName), suffix = 1;
      while (true) {
        try { await fs.access(target); targetName = `${stem} (${suffix++})${ext}`; target = path.join(ICON_DIR, targetName); }
        catch (error) { if (error.code === "ENOENT") break; throw error; }
      }
      await fs.rename(source, target);
      await renameShares(`${name}/${rel}`, targetName);
    }
    await fs.rm(folder, { recursive: true, force: true });
    await dropUserCollections(name);
    await refreshIconIndex();
    res.status(204).end();
  } catch (error) { res.status(error.code === "ENOENT" ? 404 : 400).json(errBody(error)); }
});

// Express 5 requires a named wildcard parameter. It can be a string or path segment array.
function titleFromSvg(svg) {
  const match = svg.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
  if (!match) return "";
  return match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"').replace(/&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16))).trim();
}
async function loadCachedIndex() {
  try {
    const parsed = JSON.parse(await fs.readFile(INDEX_FILE, "utf8"));
    if (parsed?.version === 1 && Array.isArray(parsed.files)) {
      iconIndex = { version: 1, files: parsed.files.filter(item => item && typeof item.name === "string"), collections: Array.isArray(parsed.collections) ? parsed.collections : [] };
      return true;
    }
  } catch {}
  return false;
}
async function refreshIconIndex() {
  const run = async () => {
    await ensureRoot();
    const names = (await walk(ICON_DIR)).sort(NAME_SORT);
    const previous = new Map(iconIndex.files.map(item => [item.name, item]));
    const files = [];
    const inspect = async name => {
      try {
        const stat = await fs.stat(absolute(name));
        const old = previous.get(name);
        if (old && old.size === stat.size && old.mtimeMs === stat.mtimeMs && old.ctimeMs === stat.ctimeMs) return old;
        const title = name.toLowerCase().endsWith(".svg") ? titleFromSvg(await fs.readFile(absolute(name), "utf8")) : "";
        return { name, title, size: stat.size, mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs };
      } catch (error) { if (error.code !== "ENOENT") throw error; return null; }
    };
    for (let i = 0; i < names.length; i += 64) {
      const batch = await Promise.all(names.slice(i, i + 64).map(inspect));
      for (const item of batch) if (item) files.push(item);
    }
    const collections = (await walkDirectories(ICON_DIR)).sort(NAME_SORT);
    const unchanged = files.length === iconIndex.files.length && files.every((f, i) => f === iconIndex.files[i])
      && JSON.stringify(collections) === JSON.stringify(iconIndex.collections || []);
    if (unchanged) return;
    iconIndex = { version: 1, updatedAt: new Date().toISOString(), files, collections };
    listCache.clear();
    const temp = `${INDEX_FILE}.${process.pid}.tmp`;
    await fs.writeFile(temp, JSON.stringify(iconIndex), "utf8");
    await fs.rename(temp, INDEX_FILE);
  };
  indexRefresh = indexRefresh.then(run, run);
  return indexRefresh;
}
// Fast incremental index updates for uploads/deletes: touch only the changed files instead of re-scanning the whole library.
const NAME_SORT = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;
let indexSaveTimer;
function persistIndexSoon() {
  clearTimeout(indexSaveTimer);
  indexSaveTimer = setTimeout(async () => {
    try {
      const temp = `${INDEX_FILE}.${process.pid}.tmp`;
      await fs.writeFile(temp, JSON.stringify(iconIndex), "utf8");
      await fs.rename(temp, INDEX_FILE);
    } catch (error) { console.error("Icon index save failed:", error.message); }
  }, 600);
}
function indexUpsert(names) {
  const run = async () => {
    const map = new Map(iconIndex.files.map(item => [item.name, item]));
    await Promise.all(names.map(async name => {
      try {
        const stat = await fs.stat(absolute(name));
        const title = name.toLowerCase().endsWith(".svg") ? titleFromSvg(await fs.readFile(absolute(name), "utf8")) : "";
        map.set(name, { name, title, size: stat.size, mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs });
      } catch {}
    }));
    const cols = new Set(iconIndex.collections || []);
    for (const n of names) { const parts = n.split("/"); for (let i = 1; i < parts.length; i++) cols.add(parts.slice(0, i).join("/")); }
    iconIndex = { version: 1, updatedAt: new Date().toISOString(), files: [...map.values()].sort((a, b) => NAME_SORT(a.name, b.name)), collections: [...cols].sort(NAME_SORT) };
    listCache.clear(); persistIndexSoon();
  };
  indexRefresh = indexRefresh.then(run, run);
  return indexRefresh;
}
function indexMove(moved, destination) {
  const run = async () => {
    const byName = new Map(iconIndex.files.map(item => [item.name, item]));
    await Promise.all(moved.map(async ({ from, to }) => {
      const old = byName.get(from);
      byName.delete(from);
      try {
        const stat = await fs.stat(absolute(to));
        byName.set(to, { name: to, title: old?.title || "", size: stat.size, mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs });
      } catch {}
    }));
    const cols = new Set(iconIndex.collections || []);
    if (destination) { const parts = destination.split("/"); for (let i = 1; i <= parts.length; i++) cols.add(parts.slice(0, i).join("/")); }
    iconIndex = { version: 1, updatedAt: new Date().toISOString(), files: [...byName.values()].sort((a, b) => NAME_SORT(a.name, b.name)), collections: [...cols].sort(NAME_SORT) };
    listCache.clear(); persistIndexSoon();
  };
  indexRefresh = indexRefresh.then(run, run);
  return indexRefresh;
}
function indexRemove(names) {
  const run = async () => {
    const gone = new Set(names);
    iconIndex = { ...iconIndex, updatedAt: new Date().toISOString(), files: iconIndex.files.filter(item => !gone.has(item.name)) };
    listCache.clear(); persistIndexSoon();
  };
  indexRefresh = indexRefresh.then(run, run);
  return indexRefresh;
}
let entryMap = null, entryMapSrc = null;
function entryFor(name) { if (entryMapSrc !== iconIndex.files) { entryMap = new Map(iconIndex.files.map(f => [f.name, f])); entryMapSrc = iconIndex.files; } const item = entryMap.get(name); return { name, version: item ? Math.round(item.mtimeMs || 0) : 0, size: item ? item.size || 0 : 0 }; }
function scheduleIndexRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => { refreshIconIndex().catch(error => console.error("Icon index refresh failed:", error)); }, 150);
}
function watchIconLibrary() {
  try {
    const watcher = fsSync.watch(ICON_DIR, { recursive: true }, (_event, filename) => {
      const changed = filename == null ? "" : filename.toString();
      if (changed.startsWith(".icon-shelf-")) return;
      if (Date.now() < watchQuietUntil) return;
      scheduleIndexRefresh();
    });
    watcher.on("error", error => console.error("Icon library watcher error:", error.message));
  } catch (error) {
    console.warn("Recursive icon watcher unavailable; periodic index refresh will be used:", error.message);
  }
  // Safety net for files changed by external tools or file managers.
  // Interval is configurable: ICON_SHELF_RESCAN_SECONDS (default 300, minimum 30, 0 = rely on the watcher only).
  const rescanSeconds = Number(process.env.ICON_SHELF_RESCAN_SECONDS ?? 300);
  if (rescanSeconds !== 0) setInterval(() => refreshIconIndex().catch(error => console.error("Icon index refresh failed:", error)), Math.max(30, Number.isFinite(rescanSeconds) ? rescanSeconds : 300) * 1000).unref();
}

function titleFilename(title) {
  return title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 100);
}
app.post("/api/icons/rename-from-titles", async (req, res) => {
  const staged = [];
  try {
    await ensureRoot();
    const requested = Array.isArray(req.body?.files) ? req.body.files.filter(n => String(n).toLowerCase().endsWith(".svg")).map(svgPath) : (await walk(ICON_DIR)).filter(n => n.toLowerCase().endsWith(".svg"));
    const unique = [...new Set(requested)];
    const existing = new Set(await walk(ICON_DIR));
    const moves = [], conflicts = [];
    for (const oldName of unique) {
      const svg = await fs.readFile(absolute(oldName), "utf8");
      const title = titleFromSvg(svg), stem = titleFilename(title);
      if (!stem) continue;
      const folder = path.posix.dirname(oldName) === "." ? "" : path.posix.dirname(oldName);
      const candidate = `${folder ? folder + "/" : ""}${stem}.svg`;
      if (candidate === oldName) continue;
      moves.push({ oldName, newName: candidate });
    }
    // A destination is available only if it is not occupied by an icon that will remain in place.
    const movingOldNames = new Set(moves.map(move => move.oldName));
    const eligible = [];
    for (const move of moves) {
      if (existing.has(move.newName) && !movingOldNames.has(move.newName)) conflicts.push(move.oldName);
      else eligible.push(move);
    }
    moves.splice(0, moves.length, ...eligible);
    // Resolve duplicate titles deterministically without overwriting any existing library file.
    const reserved = new Set([...existing].filter(name => !movingOldNames.has(name)));
    const chosen = new Set();
    for (const move of moves) {
      const folder = path.posix.dirname(move.newName) === "." ? "" : path.posix.dirname(move.newName);
      const ext = ".svg", stem = path.posix.basename(move.newName, ext);
      let candidate = move.newName, suffix = 2;
      while (reserved.has(candidate) || chosen.has(candidate)) candidate = `${folder ? folder + "/" : ""}${stem}-${suffix++}${ext}`;
      move.newName = candidate; chosen.add(candidate);
    }
    // Move to temporary names first so swaps and cycles are safe.
    for (let i = 0; i < moves.length; i++) {
      const move = moves[i], tempName = `${move.oldName}.icon-shelf-rename-${process.pid}-${i}.tmp.svg`;
      await fs.rename(absolute(move.oldName), absolute(tempName)); staged.push({ ...move, tempName });
    }
    for (const item of staged) await fs.rename(absolute(item.tempName), absolute(item.newName));
    if (staged.length) { // snapshot-based so swaps/cycles can't chain
      const mapping = new Map(staged.map(item => [item.oldName, item.newName]));
      for (const [token, n] of Object.entries(shares)) if (mapping.has(n)) shares[token] = mapping.get(n);
      await saveShares();
      for (const b of Object.values(bundles)) b.files = b.files.map(n => mapping.get(n) || n);
      await saveBundles();
    }
    await refreshIconIndex();
    res.json({ renamed: moves.length, skipped: unique.length - moves.length, conflicts });
  } catch (error) {
    for (const item of staged.reverse()) {
      try { await fs.rename(absolute(item.tempName), absolute(item.oldName)); } catch {}
    }
    res.status(error.code === "ENOENT" ? 404 : 400).json(errBody(error));
  }
});

// ---- Preview rendering: rendered PNGs are cached on disk, with small thumbnails for the grid and a larger image for the inspector ----
const CACHE_DIR = path.resolve(process.env.CACHE_DIR || path.join(os.tmpdir(), "icon-shelf-cache"));
const CACHE_MAX_BYTES = Math.max(32, Number(process.env.CACHE_MAX_MB) || 512) * 1024 * 1024;
const MAX_RENDERS = Math.max(1, Number(process.env.MAX_RENDERS) || 3); // renders running at the same time
const RENDER_VERSION = 2; // bump when rendering changes so old cached previews are ignored
const THUMB_PX = 320, FULL_PX = 1024;
let cacheWrites = 0;
const previewKey = (name, st, variant) => crypto.createHash("sha1").update(`${RENDER_VERSION}|${name}|${st.mtimeMs}|${st.size}|${variant}`).digest("hex").slice(0, 32);
const cacheFile = key => path.join(CACHE_DIR, `${key}.png`);
async function readCache(key) {
  try { const file = cacheFile(key), data = await fs.readFile(file); const now = new Date(); fs.utimes(file, now, now).catch(() => {}); return data; } catch { return null; }
}
async function writeCache(key, data) {
  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    const tmp = `${cacheFile(key)}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await fs.writeFile(tmp, data); await fs.rename(tmp, cacheFile(key));
    if (++cacheWrites % 50 === 0) pruneCache();
  } catch {}
}
async function pruneCache() {
  try {
    const items = []; let total = 0;
    for (const n of await fs.readdir(CACHE_DIR)) {
      try { const st = await fs.stat(path.join(CACHE_DIR, n)); if (st.isFile()) { items.push({ n, size: st.size, t: st.mtimeMs }); total += st.size; } } catch {}
    }
    if (total <= CACHE_MAX_BYTES) return;
    items.sort((a, b) => a.t - b.t); // oldest first
    for (const it of items) { if (total <= CACHE_MAX_BYTES * 0.8) break; await fs.rm(path.join(CACHE_DIR, it.n), { force: true }); total -= it.size; }
  } catch {}
}
// Limit how many external converters run at once so a big grid cannot overload the server.
let activeRenders = 0; const renderQueue = [];
async function withSlot(fn) {
  if (activeRenders >= MAX_RENDERS) await new Promise(resolve => renderQueue.push(resolve)); else activeRenders++;
  try { return await fn(); }
  finally { const next = renderQueue.shift(); if (next) next(); else activeRenders--; }
}
// ImageMagick (Photoshop files, thumbnails). Input goes in on stdin so unusual filenames never reach the command line.
const MAGICK_LIMITS = ["-limit", "memory", "512MiB", "-limit", "map", "1GiB"];
async function runMagick(args, input) {
  for (const cmd of ["magick", "convert"]) {
    try {
      const run = execFileAsync(cmd, [...MAGICK_LIMITS, ...args], { encoding: "buffer", maxBuffer: 64 * 1024 * 1024, timeout: 60000 });
      run.child.stdin.on("error", () => {});
      run.child.stdin.end(input);
      return (await run).stdout;
    } catch (error) { if (error.code === "ENOENT" && cmd === "magick") continue; throw error; }
  }
}
// ICC profiles used to convert CMYK (and tagged RGB) artwork to sRGB. Ghostscript ships suitable ones; override with CMYK_PROFILE / RGB_PROFILE.
let iccCache = null;
async function iccProfiles() {
  if (iccCache) return iccCache;
  const found = { cmyk: process.env.CMYK_PROFILE || "", srgb: process.env.RGB_PROFILE || "" };
  const dirs = [];
  try { for (const v of await fs.readdir("/usr/share/ghostscript")) dirs.push(path.join("/usr/share/ghostscript", v, "iccprofiles")); } catch {}
  dirs.push("/usr/share/ghostscript/iccprofiles", "/usr/share/color/icc", "/usr/share/color/icc/colord");
  const first = async names => { for (const d of dirs) for (const n of names) { const f = path.join(d, n); try { await fs.access(f); return f; } catch {} } return ""; };
  if (!found.cmyk) found.cmyk = await first(["default_cmyk.icc"]);
  if (!found.srgb) found.srgb = await first(["srgb.icc", "default_rgb.icc", "sRGB.icc"]);
  return (iccCache = found);
}
async function renderPsd(abs) {
  // [0] is the flattened composite Photoshop stores when "Maximize Compatibility" is on.
  const data = await fs.readFile(abs), mode = psdMode(data), icc = await iccProfiles();
  let colour = [];
  if (mode === 4) colour = icc.cmyk && icc.srgb ? ["-profile", icc.cmyk, "-profile", icc.srgb] : ["-colorspace", "sRGB"];
  else if (mode === 3 && icc.srgb) colour = ["-profile", icc.srgb]; // converts Adobe RGB / ProPhoto etc. to sRGB
  else if (mode === 9) colour = ["-colorspace", "sRGB"];
  const build = extra => ["psd:-[0]", "-background", "none", ...extra, "-strip", "-resize", `${FULL_PX}x${FULL_PX}>`, "png:-"];
  try { return await runMagick(build(colour), data); }
  catch (error) { // a missing or unreadable profile should not break the preview
    if (!colour.length || error.code === "ENOENT") throw error;
    return runMagick(build(mode === 4 ? ["-colorspace", "sRGB"] : []), data);
  }
}
async function renderGs(ext, abs) {
  let args = ["-q", "-dSAFER", "-dBATCH", "-dNOPAUSE", "-sDEVICE=pngalpha", "-r160", "-dEPSCrop", "-sOutputFile=-", abs];
  if (ext === ".ai") {
    const head = Buffer.alloc(8), fh = await fs.open(abs, "r");
    try { await fh.read(head, 0, 8, 0); } finally { await fh.close(); }
    if (isPdfBased(head)) {
      // PDF-compatible Illustrator file: first page, the same box that is reported in the details panel, rendered at exactly the preview size.
      const pb = await pdfBox(abs);
      const boxFlag = !pb ? ["-dUseCropBox", "-dUseArtBox"] : pb.box === "ArtBox" ? ["-dUseArtBox"] : pb.box === "CropBox" ? ["-dUseCropBox"] : [];
      const size = pb ? [`-r${Math.min(4800, 72 * FULL_PX / Math.max(pb.width, pb.height)).toFixed(2)}`] : ["-dPDFFitPage", `-g${FULL_PX}x${FULL_PX}`];
      args = ["-q", "-dSAFER", "-dBATCH", "-dNOPAUSE", "-sDEVICE=pngalpha", "-dFirstPage=1", "-dLastPage=1", ...boxFlag, ...size, "-dTextAlphaBits=4", "-dGraphicsAlphaBits=4", "-sOutputFile=-", abs];
    }
  }
  let { stdout } = await execFileAsync("gs", args, { encoding: "buffer", maxBuffer: 64 * 1024 * 1024, timeout: 60000 });
  if (!stdout.length) throw new I18nError(ext === ".ai" ? "server.aiNoPreview" : "server.noPreview");
  const dims = pngSize(stdout);
  if (dims && Math.max(dims.width, dims.height) > FULL_PX) { try { stdout = await runMagick(["png:-", "-resize", `${FULL_PX}x${FULL_PX}>`, "png:-"], stdout); } catch {} }
  return stdout;
}
async function renderFull(ext, abs) {
  if (ext === ".psd") return renderPsd(abs);
  if (ext === ".jxl") {
    // Most browsers cannot display JPEG XL yet, so previews are rendered to PNG with djxl (libjxl).
    const tmp = path.join(os.tmpdir(), `icon-shelf-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.png`);
    try { await execFileAsync("djxl", [abs, tmp, "--quiet"], { maxBuffer: 8 * 1024 * 1024 }); return await fs.readFile(tmp); }
    finally { fs.rm(tmp, { force: true }).catch(() => {}); }
  }
  return renderGs(ext, abs);
}
async function makeThumb(full) {
  try { return await runMagick(["png:-", "-resize", `${THUMB_PX}x${THUMB_PX}>`, "png:-"], full); }
  catch (error) { if (error.code === "ENOENT") return full; throw error; } // no ImageMagick: serve the full preview
}
const inflight = new Map(); // identical requests share one render
function getPreview(name, ext, abs, st, variant) {
  const key = previewKey(name, st, variant);
  if (inflight.has(key)) return inflight.get(key);
  const work = (async () => {
    const cached = await readCache(key);
    if (cached) return { png: cached, key };
    let png;
    if (variant === "thumb") { const full = (await getPreview(name, ext, abs, st, "full")).png; png = await withSlot(() => makeThumb(full)); }
    else png = await withSlot(() => renderFull(ext, abs));
    await writeCache(key, png);
    return { png, key };
  })().finally(() => inflight.delete(key));
  inflight.set(key, work);
  return work;
}
const PREVIEW_EXTS = new Set([".eps", ".ai", ".psd", ".jxl", ".xml"]);
app.get("/api/icons-preview/{*filepath}", async (req, res) => {
  try {
    const name = iconPath(req.params.filepath), ext = path.extname(name).toLowerCase();
    if (!canSee(req, name)) return res.status(404).json(errBody("server.iconNotFound"));
    if (!PREVIEW_EXTS.has(ext)) return res.redirect(`/api/icons/${name.split("/").map(encodeURIComponent).join("/")}`);
    const abs = absolute(name), st = await fs.stat(abs), variant = req.query.size === "thumb" ? "thumb" : "full";
    const key = previewKey(name, st, variant), etag = `"${key}"`;
    const cacheControl = req.query.v ? "private, max-age=31536000, immutable" : "private, max-age=600";
    if (ext === ".xml") { // Android VectorDrawable: converted to SVG on the fly (cheap, so no render cache or worker slot)
      if (req.headers["if-none-match"] === etag) return res.status(304).set({ ETag: etag, "Cache-Control": cacheControl }).end();
      const data = await fs.readFile(abs);
      if (!isVectorDrawable(data)) throw new I18nError("server.xmlNotVector", { name: path.posix.basename(name) });
      let svg; try { svg = vectorDrawableToSvg(data.toString("utf8")); } catch { throw new I18nError("server.xmlNotVector", { name: path.posix.basename(name) }); }
      return res.type("image/svg+xml").set({ ETag: etag, "Cache-Control": cacheControl, "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox", "X-Content-Type-Options": "nosniff" }).send(svg);
    }
    if (req.headers["if-none-match"] === etag) return res.status(304).set({ ETag: etag, "Cache-Control": cacheControl }).end();
    const { png } = await getPreview(name, ext, abs, st, variant);
    res.type("png").set({ ETag: etag, "Cache-Control": cacheControl }).send(png);
  } catch (error) {
    const ext = path.extname(String(req.params.filepath)).toLowerCase();
    const missing = error.code === "ENOENT" && error.syscall;
    const tool = ext === ".jxl" ? errBody("server.needDjxl")
      : ext === ".psd" ? errBody("server.needImageMagick")
      : errBody("server.needGhostscript", { format: ext === ".ai" ? "AI" : "EPS" });
    res.status(errorStatus(error)).json(missing ? tool : errBody(error));
  }
});
app.get("/api/icon-info/{*filepath}", async (req, res) => {
  try {
    const name = iconPath(req.params.filepath);
    if (!canSee(req, name)) return res.status(404).json(errBody("server.iconNotFound"));
    const stat = await fs.stat(absolute(name));
    const info = { name, size: stat.size, updatedAt: stat.mtime.toISOString(), format: (RASTER[path.extname(name).toLowerCase()]?.label || path.extname(name).slice(1).toUpperCase()) };
    const raster = RASTER[path.extname(name).toLowerCase()];
    if (raster) {
      const fh = await fs.open(absolute(name), "r");
      try {
        const head = Buffer.alloc(Math.min(stat.size, 1024 * 1024)); const { bytesRead } = await fh.read(head, 0, head.length, 0);
        const dims = raster.size(head.subarray(0, bytesRead)); if (dims) Object.assign(info, dims);
      } finally { await fh.close(); }
    }
    const extn = path.extname(name).toLowerCase();
    if (extn === ".psd" || extn === ".ai") Object.assign(info, await adobeInfo(absolute(name), extn)); // size, colour mode, bit depth, resolution, layers
    res.json(info);
  }
  catch (error) { res.status(errorStatus(error)).json(errBody(error)); }
});
const gzipAsync = promisify(zlib.gzip);
const svgGzCache = new Map(); // "name|mtime|size" -> gzipped SVG
app.get("/api/icons/{*filepath}", async (req, res) => {
  try {
    const name = iconPath(req.params.filepath), ext = path.extname(name).toLowerCase();
    if (!canSee(req, name)) return res.status(404).json(errBody("server.iconNotFound"));
    if (DOWNLOAD_ONLY.has(ext)) { res.type(downloadType(ext)).set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(name))}`).send(await fs.readFile(absolute(name))); return; }
    const cacheControl = req.query.v ? "private, max-age=31536000, immutable" : "private, max-age=600";
    if (ext === ".svg") {
      // Text compresses well, and plain-HTTP setups have no proxy to do it. Compressed copies are kept in a small cache.
      res.set("Vary", "Accept-Encoding");
      if (/\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
        const abs = absolute(name), st = await fs.stat(abs);
        if (st.size > 1024) {
          const key = `${name}|${st.mtimeMs}|${st.size}`;
          let gz = svgGzCache.get(key);
          if (!gz) {
            gz = await gzipAsync(await fs.readFile(abs));
            if (svgGzCache.size >= 500) svgGzCache.delete(svgGzCache.keys().next().value);
            svgGzCache.set(key, gz);
          }
          return res.type(mimeFor(ext)).set({ "Cache-Control": cacheControl, "Content-Encoding": "gzip" }).send(gz);
        }
      }
    }
    res.type(mimeFor(ext)).set("Cache-Control", cacheControl).send(await fs.readFile(absolute(name)));
  } catch (error) { res.status(errorStatus(error)).json(errBody(error)); }
});
app.post("/api/icons/titles", async (req, res) => {
  try {
    const requested = Array.isArray(req.body?.files) ? new Set(req.body.files.map(svgPath)) : null;
    const titles = Object.fromEntries(iconIndex.files.filter(item => item.title && inAllowed(req.allowed, item.name) && (!requested || requested.has(item.name))).map(item => [item.name, item.title]));
    res.json({ titles });
  } catch (error) { res.status(400).json(errBody(error)); }
});
app.get("/api/icons-source/{*filepath}", async (req, res) => {
  try {
    const name = svgPath(req.params.filepath);
    if (!canSee(req, name)) return res.status(404).json(errBody("server.iconNotFound"));
    res.json({ name, svg: await fs.readFile(absolute(name), "utf8") });
  } catch (error) { res.status(errorStatus(error)).json(errBody(error)); }
});
app.post("/api/icons-upload", async (req, res) => {
  try {
    const files = Array.isArray(req.body?.files) ? req.body.files : [];
    if (!files.length) throw new I18nError("server.noSupportedFiles");
    const added = [];
    for (const item of files) {
      const name = iconPath(item.name), data = Buffer.from(String(item.data || ""), "base64");
      if (!data.length) continue;
      const raster = RASTER[path.extname(name).toLowerCase()];
      if (raster && !raster.valid(data)) throw new I18nError("server.fileInvalid", { name: path.posix.basename(name), format: raster.label });
      const target = absolute(name); await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, data); added.push(name);
    }
    await indexUpsert(added); res.status(201).json({ added, entries: added.map(entryFor) });
  } catch (error) { res.status(400).json(errBody(error)); }
});
// Android VectorDrawable -> SVG. The XML stays; the SVG is added beside it under a free name.
app.post("/api/icons-convert-xml", async (req, res) => {
  try {
    const name = iconPath(req.body?.name);
    if (!name.toLowerCase().endsWith(".xml")) throw new I18nError("server.xmlNotVector", { name: path.posix.basename(name) });
    const data = await fs.readFile(absolute(name));
    if (!isVectorDrawable(data)) throw new I18nError("server.xmlNotVector", { name: path.posix.basename(name) });
    let svg; try { svg = vectorDrawableToSvg(data.toString("utf8")); } catch { throw new I18nError("server.xmlNotVector", { name: path.posix.basename(name) }); }
    const stem = name.slice(0, -4);
    let out = `${stem}.svg`;
    for (let i = 2; await fs.access(absolute(out)).then(() => true, () => false); i++) out = `${stem}-${i}.svg`;
    await fs.writeFile(absolute(out), svg, "utf8");
    await indexUpsert([out]);
    res.status(201).json({ name: out, entries: [entryFor(out)] });
  } catch (error) { res.status(400).json(errBody(error)); }
});
app.post("/api/icons", async (req, res) => {
  try {
    const name = svgPath(req.body?.name);
    const svg = String(req.body?.svg || "");
    if (!/<svg\b/i.test(svg)) throw new I18nError("server.notSvg");
    const target = absolute(name);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, svg, "utf8");
    await indexUpsert([name]);
    res.status(201).json({ name, entries: [entryFor(name)] });
  } catch (error) { res.status(400).json(errBody(error)); }
});
// Bulk move: { files: [...], destination: "" (main library) | "Collection/sub" }
app.post("/api/icons-move", async (req, res) => {
  quietWatcher(5000);
  try {
    const files = Array.isArray(req.body?.files) ? [...new Set(req.body.files.map(iconPath))] : [];
    if (!files.length) throw new I18nError("server.noIconsSelected");
    const rawDest = String(req.body?.destination ?? "").trim();
    const destination = rawDest ? collectionName(rawDest) : "";
    if (destination) await fs.mkdir(path.join(ICON_DIR, destination), { recursive: true });
    const moved = [], conflicts = [], missing = [];
    let unchanged = 0, failure = null;
    const claimed = new Set(), jobs = [];
    for (const from of files) {
      const to = (destination ? destination + "/" : "") + path.posix.basename(from);
      if (to === from) { unchanged++; continue; }
      if (claimed.has(to)) { conflicts.push(from); continue; } // two files with the same name going to one place: only the first moves
      claimed.add(to); jobs.push({ from, to });
    }
    await pmap(jobs, async ({ from, to }) => {
      try {
        if (await fs.access(absolute(to)).then(() => true, () => false)) { conflicts.push(from); return; }
        await fs.rename(absolute(from), absolute(to));
        moved.push({ from, to });
      } catch (error) { if (error.code === "ENOENT") missing.push(from); else failure ||= error; }
    });
    if (moved.length) { await renameSharesMany(moved); await indexMove(moved, destination); }
    if (failure) throw failure;
    res.json({ moved, conflicts, missing, unchanged });
  } catch (error) { res.status(errorStatus(error)).json(errBody(error)); }
  finally { quietWatcher(1500); }
});
// ---- Bin: deleted icons are kept here until restored, deleted for good, or older than the auto-delete period ----
let bin = { items: [] }; // { id, name (original path), deleted (ISO date), size }
const BIN_ID = /^[a-f0-9]{16}$/;
const binFile = item => path.join(BIN_DIR, item.id + path.extname(item.name).toLowerCase());
async function loadBin() {
  try {
    const parsed = JSON.parse(await fs.readFile(BIN_FILE, "utf8"));
    bin.items = (Array.isArray(parsed?.items) ? parsed.items : []).filter(i => i && BIN_ID.test(String(i.id)) && typeof i.name === "string" && Number.isFinite(Date.parse(i.deleted))).map(i => ({ id: i.id, name: i.name, deleted: i.deleted, size: Number(i.size) || 0 }));
  } catch {}
}
let binWrite = Promise.resolve();
function saveBin() {
  const run = async () => {
    if (!bin.items.length) { await fs.rm(BIN_FILE, { force: true }); return; }
    const temp = `${BIN_FILE}.${process.pid}.tmp`;
    await fs.writeFile(temp, JSON.stringify(bin), "utf8");
    await fs.rename(temp, BIN_FILE);
  };
  binWrite = binWrite.then(run, run);
  return binWrite;
}
// Moves one icon into the bin (or deletes it at once when the bin is switched off). Call saveBin() after a batch.
async function discardIcon(name, binReady = false) {
  const abs = absolute(name);
  if (settings.binDays === 0) { await fs.unlink(abs); return; }
  const st = await fs.stat(abs);
  if (!st.isFile()) throw new Error("not a file");
  const item = { id: crypto.randomBytes(8).toString("hex"), name, deleted: new Date().toISOString(), size: st.size };
  if (!binReady) await fs.mkdir(BIN_DIR, { recursive: true });
  await fs.rename(abs, binFile(item));
  bin.items.push(item);
}
const binExpires = item => settings.binDays > 0 ? new Date(Date.parse(item.deleted) + settings.binDays * 86400000).toISOString() : null;
async function purgeBin() {
  const cutoff = settings.binDays > 0 ? Date.now() - settings.binDays * 86400000 : null;
  const flags = await pmap(bin.items, async item => {
    let gone = cutoff !== null && Date.parse(item.deleted) < cutoff;
    if (!gone) { try { await fs.access(binFile(item)); } catch { gone = true; } } // file vanished: drop the entry
    if (gone) await fs.rm(binFile(item), { force: true });
    return gone;
  });
  const keep = bin.items.filter((_, i) => !flags[i]);
  if (keep.length !== bin.items.length) { bin.items = keep; await saveBin(); }
}
const binIds = body => Array.isArray(body?.ids) ? [...new Set(body.ids.map(String).filter(id => BIN_ID.test(id)))] : [];
const noViewer = (req, res) => req.role === "viewer" ? (res.status(403).json(errBody("server.readOnly")), true) : false;
app.get("/api/bin", (req, res) => {
  if (noViewer(req, res)) return;
  res.json({ days: settings.binDays, items: bin.items.map(i => ({ id: i.id, name: i.name, deleted: i.deleted, size: i.size, expires: binExpires(i) })).sort((a, b) => b.deleted.localeCompare(a.deleted)) });
});
app.get("/api/bin/file/:id", async (req, res) => {
  try {
    if (noViewer(req, res)) return;
    const item = bin.items.find(i => i.id === req.params.id); if (!item) return res.status(404).end();
    const ext = path.extname(item.name).toLowerCase();
    const headers = { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=60" };
    if (ext === ".xml") {
      const data = await fs.readFile(binFile(item));
      if (!isVectorDrawable(data)) return res.status(404).end();
      return res.type("image/svg+xml").set(headers).send(vectorDrawableToSvg(data.toString("utf8")));
    }
    if (![".svg", ".png", ".jpg", ".jpeg", ".webp", ".ico"].includes(ext)) return res.status(404).end(); // browsers cannot show the rest
    res.type(mimeFor(ext)).set(headers).send(await fs.readFile(binFile(item)));
  } catch { res.status(404).end(); }
});
app.post("/api/bin/restore", async (req, res) => {
  quietWatcher(5000);
  try {
    if (noViewer(req, res)) return;
    const ids = binIds(req.body); if (!ids.length) throw new I18nError("server.noIconsSelected");
    const byId = new Map(bin.items.map(i => [i.id, i]));
    const restored = [], failed = [], jobs = [], claimed = new Set();
    // Step 1 (in order): pick a free name for each icon, so two icons with the same name never collide.
    for (const id of ids) {
      const item = byId.get(id); if (!item) { failed.push(id); continue; }
      try {
        const ext = path.extname(item.name), stem = item.name.slice(0, item.name.length - ext.length);
        let name = item.name;
        for (let n = 2; claimed.has(name) || await fs.access(absolute(name)).then(() => true, () => false); n++) name = `${stem} (${n})${ext}`;
        claimed.add(name); jobs.push({ id, item, name });
      } catch { failed.push(id); }
    }
    // Step 2 (in parallel): create the folders and move the files back.
    const dirs = [...new Set(jobs.map(j => path.dirname(absolute(j.name))))];
    await pmap(dirs, dir => fs.mkdir(dir, { recursive: true }).catch(() => {}));
    await pmap(jobs, async ({ id, item, name }) => {
      try { await fs.rename(binFile(item), absolute(name)); restored.push({ id, name }); } catch { failed.push(id); }
    });
    if (restored.length) { const back = new Set(restored.map(r => r.id)); bin.items = bin.items.filter(i => !back.has(i.id)); }
    await saveBin();
    if (restored.length) await indexUpsert(restored.map(r => r.name));
    res.json({ restored, failed });
  } catch (error) { res.status(400).json(errBody(error)); }
  finally { quietWatcher(1500); }
});
// { ids: [...] } deletes those for good; { all: true } empties the bin.
app.post("/api/bin/delete", async (req, res) => {
  try {
    if (noViewer(req, res)) return;
    const ids = req.body?.all === true ? bin.items.map(i => i.id) : binIds(req.body);
    if (!ids.length) throw new I18nError("server.noIconsSelected");
    const set = new Set(ids), removed = bin.items.filter(i => set.has(i.id));
    await pmap(removed, item => fs.rm(binFile(item), { force: true }));
    bin.items = bin.items.filter(i => !set.has(i.id));
    await saveBin();
    res.json({ deleted: removed.map(i => i.id) });
  } catch (error) { res.status(400).json(errBody(error)); }
});
// Bulk delete: { files: [...] }
app.post("/api/icons-delete", async (req, res) => {
  quietWatcher(5000);
  try {
    const files = Array.isArray(req.body?.files) ? [...new Set(req.body.files.map(iconPath))] : [];
    if (!files.length) throw new I18nError("server.noIconsSelected");
    const deleted = [], failed = [];
    if (settings.binDays !== 0) await fs.mkdir(BIN_DIR, { recursive: true });
    await pmap(files, async name => {
      try { await discardIcon(name, true); deleted.push(name); } catch (error) { failed.push(name); }
    });
    await saveBin();
    const gone = new Set(deleted);
    await removeShares(n => gone.has(n));
    await indexRemove(deleted);
    res.json({ deleted, failed });
  } catch (error) { res.status(errorStatus(error)).json(errBody(error)); }
  finally { quietWatcher(1500); }
});
app.put("/api/icons/{*filepath}", async (req, res) => {
  quietWatcher(3000);
  try {
    const oldName = iconPath(req.params.filepath);
    const newName = iconPath(req.body?.name);
    const target = absolute(newName);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.rename(absolute(oldName), target);
    await renameShares(oldName, newName);
    const dir = path.posix.dirname(newName);
    await indexMove([{ from: oldName, to: newName }], dir === "." ? "" : dir);
    res.json({ name: newName });
  } catch (error) { res.status(errorStatus(error)).json(errBody(error)); }
});
app.delete("/api/icons/{*filepath}", async (req, res) => {
  quietWatcher(3000);
  try {
    const name = iconPath(req.params.filepath);
    await discardIcon(name);
    await saveBin();
    await removeShares(n => n === name);
    await indexRemove([name]);
    res.status(204).end();
  } catch (error) { res.status(errorStatus(error)).json(errBody(error)); }
});
app.use((_req, res) => res.sendFile(path.join(PUBLIC_DIR, "index.html")));

if (!ACCESS_PASSWORD || ACCESS_PASSWORD.length < 12) {
  console.error("Set ICON_SHELF_PASSWORD to a password of at least 12 characters in docker-compose.yml before starting Icon Shelf.");
  process.exit(1);
}
await ensureRoot();
await loadShares();
await loadBundles();
await loadTrusted();
await loadTwofa();
await loadSettings();
await loadBin();
await loadUsers();
pruneCache(); setInterval(pruneCache, 60 * 60 * 1000).unref();
purgeBin().catch(() => {}); setInterval(() => purgeBin().catch(() => {}), 60 * 60 * 1000).unref();
const hasCachedIndex = await loadCachedIndex();
if (!hasCachedIndex) await refreshIconIndex();
app.listen(PORT, () => console.log(`Icon Shelf Web v3 listening on ${PORT}; library: ${ICON_DIR}; index: ${INDEX_FILE}`));
watchIconLibrary();
if (hasCachedIndex) refreshIconIndex().catch(error => console.error("Initial icon index refresh failed:", error));
