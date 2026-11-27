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
import { generateSecret, verifyTotp, otpauthUri, generateRecoveryCodes, hashRecovery, normalizeRecovery } from "./twofa.js";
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
const TRUSTED_FILE = path.join(ICON_DIR, ".icon-shelf-trusted.json");
const SETTINGS_FILE = path.join(ICON_DIR, ".icon-shelf-settings.json");
let settings = { lanNoLogin: false }; // lanNoLogin: skip the sign-in screen for devices on the local network
let shares = {}; // token -> icon path (relative to ICON_DIR)
let iconIndex = { version: 1, files: [] };
const listCache = new Map(); // pre-compressed /api/icons responses, cleared whenever the index changes
let indexRefresh = Promise.resolve();
let refreshTimer;

app.use(express.json({ limit: "64mb" }));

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
function sharesFor(name) { return Object.entries(shares).filter(([, n]) => n === name).map(([token]) => token); }
async function renameShares(oldName, newName) {
  let changed = false;
  for (const [token, n] of Object.entries(shares)) {
    if (n === oldName) { shares[token] = newName; changed = true; }
    else if (n.startsWith(oldName + "/")) { shares[token] = newName + n.slice(oldName.length); changed = true; }
  }
  if (changed) await saveShares();
}
async function removeShares(match) {
  let changed = false;
  for (const [token, n] of Object.entries(shares)) if (match(n)) { delete shares[token]; changed = true; }
  if (changed) await saveShares();
}
const MIME_TYPES = { ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".jxl": "image/jxl" };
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

// Per-format check + dimension reader for the raster formats.
const RASTER = {
  ".png": { label: "PNG", valid: isPng, size: pngSize },
  ".jpg": { label: "JPEG", valid: isJpeg, size: jpegSize },
  ".jpeg": { label: "JPEG", valid: isJpeg, size: jpegSize },
  ".webp": { label: "WebP", valid: isWebp, size: webpSize },
  ".jxl": { label: "JPEG XL", valid: isJxl, size: jxlSize },
};
// Registered BEFORE the login gate on purpose: anyone with the link can view/use the icon.
// Only the single icon tied to the token is exposed, and the token is 128 bits of randomness.
app.get("/s/:token{/:filename}", async (req, res) => {
  try {
    const name = shares[req.params.token];
    if (!name || !/^[A-Za-z0-9_-]{16,64}$/.test(req.params.token)) return res.status(404).type("text").send("This link is not available.");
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
    if (ext === ".eps") res.type("application/postscript").set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(name))}`);
    else res.type(mimeFor(ext));
    res.send(data);
  } catch (error) { res.status(404).type("text").send("This link is not available."); }
});

const loginPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Icon Shelf · Sign in</title><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="manifest" href="/manifest.webmanifest"><script>try{document.documentElement.className=localStorage.getItem('theme')==='light'?'light':'dark'}catch(e){document.documentElement.className='dark'}</script><style>
:root{color-scheme:dark;--bg:#191919;--panel:#242422;--line:#2c2c2a;--text:#f2f2ef;--muted:#aaa9a2;--field:#1d1d1b;--field-line:#3a3a38;--accent:#3378ff;--accent-soft:#1e2a42;--danger:#ff7886;--shadow:#00000066}
:root.light{color-scheme:light;--bg:#f5f5f5;--panel:#fff;--line:#e3e3e1;--text:#191918;--muted:#6f6f69;--field:#fcfcfb;--field-line:#d6d6d3;--accent:#0057ff;--accent-soft:#e5eeff;--danger:#d9485a;--shadow:#1920301f}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--text);font:15px system-ui,-apple-system,Segoe UI,sans-serif}.panel{width:min(100%,390px);padding:32px;border:1px solid var(--line);border-radius:22px;background:var(--panel);box-shadow:0 18px 55px var(--shadow)}h1{margin:0 0 8px;font-size:25px;letter-spacing:-.5px}.sub{margin:0 0 25px;color:var(--muted)}.field{display:block;width:100%;height:48px;padding:0 14px;border:1px solid var(--field-line);border-radius:12px;background:var(--field);color:inherit;font:inherit;outline:none}.field::placeholder{color:var(--muted)}#username{margin-bottom:12px}.field:focus{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 22%,transparent)}button{width:100%;height:48px;margin-top:14px;border:0;border-radius:12px;background:var(--accent);color:#fff;font:600 15px system-ui;cursor:pointer}button:disabled{opacity:.65;cursor:wait}.error{min-height:20px;margin:12px 0 0;color:var(--danger);font-size:13px}.brand{display:flex;align-items:center;gap:11px;margin-bottom:26px}.trust{display:flex;align-items:center;gap:9px;margin:14px 2px 0;color:var(--muted);font-size:14px;cursor:pointer;user-select:none}.trust input{width:17px;height:17px;margin:0;accent-color:var(--accent);cursor:pointer}.mark{width:38px;height:38px;border-radius:12px;display:grid;place-items:center;overflow:hidden}.mark img{display:block;width:100%;height:100%}button.themebtn{position:fixed;top:16px;right:16px;width:42px;height:42px;margin:0;padding:0;border:1px solid var(--line);border-radius:50%;background:var(--panel);color:var(--text);font-size:18px;line-height:1}button.themebtn:hover{background:var(--field)}
</style></head><body><button type='button' class='themebtn' id='theme' aria-label='Switch appearance' title='Switch appearance'></button><main class="panel"><div class="brand"><div class="mark"><img src="/favicon.svg" alt="" width="38" height="38"></div><strong>Icon Shelf</strong></div><h1>Welcome back</h1><p class="sub">Sign in to access your icon library.</p><form id="login"><input class="field" id="username" type="text" autocomplete="username" placeholder="Username" required autofocus><input class="field" id="password" type="password" autocomplete="current-password" placeholder="Password" required><label class="trust"><input type="checkbox" id="trust"><span>Trust this device for 48 hours</span></label><button id="submit" type="submit">Unlock Icon Shelf</button><p class="error" id="error" role="alert"></p></form></main><script>const form=document.getElementById('login'),input=document.getElementById('password'),button=document.getElementById('submit'),error=document.getElementById('error'),user=document.getElementById('username'),trust=document.getElementById('trust'),sub=document.querySelector('.sub'),title=document.querySelector('h1');let challenge='';const root=document.documentElement,tb=document.getElementById('theme');function paint(){tb.textContent=root.classList.contains('light')?'\u263e':'\u2600'}paint();tb.onclick=()=>{const l=root.classList.toggle('light');root.classList.toggle('dark',!l);try{localStorage.setItem('theme',l?'light':'dark')}catch(e){}paint()};
async function post(url,body){const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'Unable to sign in');return d}
form.addEventListener('submit',async e=>{e.preventDefault();button.disabled=true;error.textContent='';try{
if(!challenge){const d=await post('/api/login',{username:user.value,password:input.value,trust:trust.checked});if(d.twoFactor){challenge=d.challenge;title.textContent='Two-factor check';sub.textContent='Enter the 6-digit code from your authenticator app, or a recovery code.';user.hidden=true;user.required=false;input.type='text';input.value='';input.placeholder='123456';input.autocomplete='one-time-code';input.focus();button.textContent='Verify';return}location.reload();return}
await post('/api/login/2fa',{challenge:challenge,code:input.value,trust:trust.checked});location.reload()
}catch(err){error.textContent=err.message;if(/expired|start again/i.test(err.message))setTimeout(()=>location.reload(),1500);input.select()}finally{button.disabled=false}});</script></body></html>`;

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
async function loadSettings() {
  try { const parsed = JSON.parse(await fs.readFile(SETTINGS_FILE, "utf8")); if (parsed && typeof parsed === "object") settings.lanNoLogin = parsed.lanNoLogin === true; } catch {}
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
function startSession(req, res) {
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, Date.now() + 7 * 24 * 60 * 60 * 1000);
  res.append("Set-Cookie", `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800${secureCookie(req) ? "; Secure" : ""}`);
}
// App icon + manifest are public so the sign-in page can show them too
app.get("/favicon.svg", (_req, res) => res.type("image/svg+xml").sendFile(path.join(PUBLIC_DIR, "favicon.svg")));
app.get("/favicon.ico", (_req, res) => res.redirect(301, "/favicon.svg"));
app.get("/manifest.webmanifest", (_req, res) => res.type("application/manifest+json").sendFile(path.join(PUBLIC_DIR, "manifest.webmanifest")));
app.post("/api/login", (req, res) => {
  if (!ACCESS_PASSWORD) return res.status(503).json({ error: "Password protection is not configured. Set ICON_SHELF_PASSWORD in docker-compose.yml and restart the container." });
  const key = clientKey(req);
  if (tooMany(key)) return res.status(429).json({ error: "Too many attempts. Please wait 15 minutes before trying again." });
  // Evaluate both checks so timing never reveals which one failed.
  const userOk = usernameMatches(req.body?.username), passOk = passwordMatches(req.body?.password);
  if (!userOk || !passOk) { recordFailure(key); return res.status(401).json({ error: "Incorrect username or password. Please try again." }); }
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
});
app.post("/api/login/2fa", async (req, res) => {
  try {
    const key = clientKey(req);
    if (tooMany(key)) return res.status(429).json({ error: "Too many attempts. Please wait 15 minutes before trying again." });
    const id = String(req.body?.challenge || ""), challenge = challenges.get(id);
    if (!twofa.enabled || !challenge || challenge.expires < Date.now()) { challenges.delete(id); return res.status(401).json({ error: "Sign-in expired. Please start again." }); }
    if (++challenge.tries > 5) { challenges.delete(id); return res.status(401).json({ error: "Too many wrong codes. Please start again." }); }
    if (!(await checkSecondFactor(req.body?.code))) { recordFailure(key); return res.status(401).json({ error: "That code is not valid. Check your authenticator app and try again." }); }
    challenges.delete(id); loginAttempts.delete(key);
    if (challenge.trust || req.body?.trust === true) await trustDevice(req, res);
    startSession(req, res);
    res.json({ ok: true, recoveryRemaining: twofa.recovery.length });
  } catch (error) { res.status(500).json({ error: error.message }); }
});
app.post("/api/logout", (req, res) => {
  const token = getCookie(req, SESSION_COOKIE); if (token) sessions.delete(token);
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secureCookie(req) ? "; Secure" : ""}`);
  res.json({ ok: true });
});
app.use((req, res, next) => {
  if (!ACCESS_PASSWORD) return res.status(503).send("Icon Shelf password protection is not configured. Set ICON_SHELF_PASSWORD in docker-compose.yml and restart the container.");
  const token = getCookie(req, SESSION_COOKIE), expires = sessions.get(token);
  if (expires && expires > Date.now()) { req.signedIn = true; return next(); }
  if (token) sessions.delete(token);
  if (settings.lanNoLogin && isLanRequest(req)) { req.viaLan = true; return next(); }
  if (req.path.startsWith("/api/")) return res.status(401).json({ error: "Please sign in to access Icon Shelf." });
  res.status(200).type("html").send(loginPage);
});
// Serve the (large) app page pre-compressed: ~140 KB -> ~37 KB over the wire, rebuilt only when the file changes.
let pageCache = null;
async function servePage(req, res, next) {
  try {
    const file = path.join(PUBLIC_DIR, "index.html");
    const st = await fs.stat(file);
    if (!pageCache || pageCache.mtime !== st.mtimeMs) {
      const raw = await fs.readFile(file);
      pageCache = { mtime: st.mtimeMs, raw, br: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }), gz: zlib.gzipSync(raw, { level: 9 }), etag: `"${st.mtimeMs}-${st.size}"` };
    }
    res.set({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache", ETag: pageCache.etag, Vary: "Accept-Encoding" });
    if (req.headers["if-none-match"] === pageCache.etag) return res.status(304).end();
    const accept = req.headers["accept-encoding"] || "";
    if (/\bbr\b/.test(accept)) return res.set("Content-Encoding", "br").send(pageCache.br);
    if (/\bgzip\b/.test(accept)) return res.set("Content-Encoding", "gzip").send(pageCache.gz);
    res.send(pageCache.raw);
  } catch (error) { next(error); }
}
app.get(["/", "/index.html"], servePage);
app.use(express.static(PUBLIC_DIR));

app.get("/api/settings", (req, res) => res.json({ lanNoLogin: settings.lanNoLogin, viaLan: Boolean(req.viaLan), signedIn: Boolean(req.signedIn) }));
app.put("/api/settings", async (req, res) => {
  try {
    if (typeof req.body?.lanNoLogin !== "boolean") return res.status(400).json({ error: "lanNoLogin must be true or false." });
    settings.lanNoLogin = req.body.lanNoLogin;
    await saveSettings();
    res.json({ lanNoLogin: settings.lanNoLogin });
  } catch (error) { res.status(500).json({ error: error.message }); }
});
app.get("/api/2fa", (_req, res) => res.json({ enabled: twofa.enabled, recoveryRemaining: twofa.recovery.length, qrAvailable: Boolean(QRCode) }));
app.post("/api/2fa/setup", async (_req, res) => {
  try {
    if (twofa.enabled) return res.status(409).json({ error: "Two-factor authentication is already enabled." });
    const secret = generateSecret(), uri = otpauthUri(secret, "Icon Shelf", ACCESS_USERNAME);
    pending2fa = { secret, expires: Date.now() + 15 * 60 * 1000 };
    const qrSvg = QRCode ? await QRCode.toString(uri, { type: "svg", margin: 1, errorCorrectionLevel: "M" }) : "";
    res.json({ secret, otpauth: uri, qrSvg });
  } catch (error) { res.status(500).json({ error: error.message }); }
});
app.post("/api/2fa/enable", async (req, res) => {
  try {
    const key = clientKey(req);
    if (tooMany(key)) return res.status(429).json({ error: "Too many attempts. Please wait 15 minutes before trying again." });
    if (twofa.enabled) return res.status(409).json({ error: "Two-factor authentication is already enabled." });
    if (!pending2fa || pending2fa.expires < Date.now()) { pending2fa = null; return res.status(400).json({ error: "Setup expired. Start again to get a new QR code." }); }
    const step = verifyTotp(pending2fa.secret, req.body?.code, 0);
    if (!step) { recordFailure(key); return res.status(400).json({ error: "That code is not valid. Check your authenticator app and try again." }); }
    const recoveryCodes = generateRecoveryCodes(8);
    twofa = { enabled: true, secret: pending2fa.secret, lastStep: step, recovery: recoveryCodes.map(hashRecovery) };
    pending2fa = null;
    trusted = {}; await saveTrusted();
    await saveTwofa();
    res.json({ enabled: true, recoveryCodes });
  } catch (error) { res.status(500).json({ error: error.message }); }
});
app.post("/api/2fa/disable", async (req, res) => {
  try {
    const key = clientKey(req);
    if (tooMany(key)) return res.status(429).json({ error: "Too many attempts. Please wait 15 minutes before trying again." });
    if (!twofa.enabled) return res.json({ enabled: false });
    if (!passwordMatches(req.body?.password) || !(await checkSecondFactor(req.body?.code))) { recordFailure(key); return res.status(401).json({ error: "Password or code is incorrect." }); }
    twofa = { enabled: false, secret: "", lastStep: 0, recovery: [] };
    trusted = {}; await saveTrusted();
    await saveTwofa();
    res.json({ enabled: false });
  } catch (error) { res.status(500).json({ error: error.message }); }
});
app.get("/api/shares", (_req, res) => {
  const byIcon = {};
  for (const [token, name] of Object.entries(shares)) byIcon[name] = token;
  res.json({ shares: byIcon });
});
app.post("/api/shares", async (req, res) => {
  try {
    const name = iconPath(req.body?.name);
    await fs.access(absolute(name));
    let token = sharesFor(name)[0];
    if (!token) { token = crypto.randomBytes(18).toString("base64url"); shares[token] = name; await saveShares(); }
    res.status(201).json({ name, token, url: `/s/${token}/${encodeURIComponent(path.basename(name))}` });
  } catch (error) { res.status(errorStatus(error)).json({ error: error.message }); }
});
app.delete("/api/shares/{*filepath}", async (req, res) => {
  try { const name = iconPath(req.params.filepath); await removeShares(n => n === name); res.status(204).end(); }
  catch (error) { res.status(400).json({ error: error.message }); }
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
    shares: { ...shares }
  });
});
app.post("/api/backup/restore", async (req, res) => {
  try {
    const body = req.body || {};
    if (body.app !== "icon-shelf") return res.status(400).json({ error: "This is not an Icon Shelf backup file." });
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
    if (typeof body.server?.lanNoLogin === "boolean") {
      settings.lanNoLogin = body.server.lanNoLogin;
      await saveSettings();
    }
    res.json({ restoredShares: restored, skippedShares: skipped, lanNoLogin: settings.lanNoLogin });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

function cleanPath(input) {
  const raw = Array.isArray(input) ? input.join("/") : String(input ?? "");
  if (!raw.trim()) throw new Error("Invalid path");
  const normalized = raw.replaceAll("\\", "/").replace(/^\/+/, "");
  const parts = normalized.split("/");
  if (parts.some(p => !p || p === "." || p === "..")) throw new Error("Invalid path");
  return normalized;
}
function svgPath(input) {
  const value = cleanPath(input);
  if (!value.toLowerCase().endsWith(".svg")) throw new Error("Only SVG files are supported");
  return value;
}
function iconPath(input) {
  const value = cleanPath(input);
  if (!/\.(svg|png|ico|eps|webp|jpe?g|jxl)$/i.test(value)) throw new Error("Only SVG, PNG, JPEG, WebP, JPEG XL, ICO and EPS files are supported");
  return value;
}
function absolute(input) {
  const target = path.resolve(ICON_DIR, iconPath(input));
  if (target !== ICON_DIR && !target.startsWith(ICON_DIR + path.sep)) throw new Error("Invalid path");
  return target;
}
async function ensureRoot() { await fs.mkdir(ICON_DIR, { recursive: true }); }
async function walk(dir, prefix = "") {
  const result = [], subdirs = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) subdirs.push(walk(path.join(dir, entry.name), rel));
    else if (entry.isFile() && /\.(svg|png|ico|eps|webp|jpe?g|jxl)$/i.test(entry.name)) result.push(rel);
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
    const key = withTitles ? "t" : "n";
    let entry = listCache.get(key);
    if (!entry) {
      const files = iconIndex.files.map(item => item.name);
      const folders = [...new Set(files.map(f => f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : ""))].sort();
      const versions = {}, sizes = {};
      for (const item of iconIndex.files) { versions[item.name] = Math.round(item.mtimeMs || 0); sizes[item.name] = item.size || 0; }
      const titles = withTitles ? Object.fromEntries(iconIndex.files.filter(item => item.title).map(item => [item.name, item.title])) : undefined;
      const raw = Buffer.from(JSON.stringify({ files, folders, collections: iconIndex.collections || [], versions, sizes, ...(titles ? { titles } : {}) }));
      entry = { raw, gz: raw.length > 1024 ? zlib.gzipSync(raw) : null };
      listCache.set(key, entry);
    }
    res.set("Cache-Control", "no-store").type("application/json");
    if (entry.gz && /\bgzip\b/.test(req.headers["accept-encoding"] || "")) res.set("Content-Encoding", "gzip").set("Vary", "Accept-Encoding").send(entry.gz);
    else res.send(entry.raw);
  } catch (error) { res.status(500).json({ error: error.message }); }
});


function collectionName(input) {
  const name = (Array.isArray(input) ? input.join("/") : String(input ?? "")).trim().replaceAll("\\", "/");
  const parts = name.split("/");
  if (!name || name.length > 180 || parts.some(part => !part.trim() || part === "." || part === ".." || part.length > 80 || /[\0]/.test(part))) throw new Error("Enter a valid folder path (up to 180 characters; each level up to 80 characters).");
  return parts.join("/");
}
async function walkDirectories(dir, prefix = "") {
  const result = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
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
    if (await folderExists(name)) throw new Error("A collection with that name already exists.");
    await fs.mkdir(path.join(ICON_DIR, name), { recursive: true });
    await refreshIconIndex();
    res.status(201).json({ name });
  } catch (error) { res.status(400).json({ error: error.message }); }
});
app.put("/api/collections/{*folderpath}", async (req, res) => {
  try {
    const oldName = collectionName(req.params.folderpath), newName = collectionName(req.body?.name);
    if (!(await folderExists(oldName))) throw new Error("Collection not found.");
    if (oldName !== newName && await folderExists(newName)) throw new Error("A collection with that name already exists.");
    if (oldName !== newName) { await fs.rename(path.join(ICON_DIR, oldName), path.join(ICON_DIR, newName)); await renameShares(oldName, newName); }
    await refreshIconIndex();
    res.json({ name: newName });
  } catch (error) { res.status(error.code === "ENOENT" ? 404 : 400).json({ error: error.message }); }
});
app.delete("/api/collections/{*folderpath}", async (req, res) => {
  try {
    const name = collectionName(req.params.folderpath), folder = path.join(ICON_DIR, name);
    if (!(await folderExists(name))) throw new Error("Collection not found.");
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
    await refreshIconIndex();
    res.status(204).end();
  } catch (error) { res.status(error.code === "ENOENT" ? 404 : 400).json({ error: error.message }); }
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
function entryFor(name) { const item = iconIndex.files.find(f => f.name === name); return { name, version: item ? Math.round(item.mtimeMs || 0) : 0, size: item ? item.size || 0 : 0 }; }
function scheduleIndexRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => { refreshIconIndex().catch(error => console.error("Icon index refresh failed:", error)); }, 150);
}
function watchIconLibrary() {
  try {
    const watcher = fsSync.watch(ICON_DIR, { recursive: true }, (_event, filename) => {
      const changed = filename == null ? "" : filename.toString();
      if (changed.startsWith(".icon-shelf-")) return;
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
    }
    await refreshIconIndex();
    res.json({ renamed: moves.length, skipped: unique.length - moves.length, conflicts });
  } catch (error) {
    for (const item of staged.reverse()) {
      try { await fs.rename(absolute(item.tempName), absolute(item.oldName)); } catch {}
    }
    res.status(error.code === "ENOENT" ? 404 : 400).json({ error: error.message });
  }
});

app.get("/api/icons-preview/{*filepath}", async (req, res) => {
  try {
    const name = iconPath(req.params.filepath), ext = path.extname(name).toLowerCase();
    if (ext !== ".eps" && ext !== ".jxl") return res.redirect(`/api/icons/${name.split("/").map(encodeURIComponent).join("/")}`);
    const input = absolute(name);
    if (ext === ".jxl") {
      // Most browsers cannot display JPEG XL yet, so previews are rendered to PNG with djxl (libjxl).
      const tmp = path.join(os.tmpdir(), `icon-shelf-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.png`);
      try {
        await execFileAsync("djxl", [input, tmp, "--quiet"], { maxBuffer: 8 * 1024 * 1024 });
        res.type("png").set("Cache-Control", "private, max-age=600").send(await fs.readFile(tmp));
      } finally { fs.rm(tmp, { force: true }).catch(() => {}); }
      return;
    }
    const { stdout } = await execFileAsync("gs", ["-q", "-dSAFER", "-dBATCH", "-dNOPAUSE", "-sDEVICE=pngalpha", "-r160", "-dEPSCrop", "-sOutputFile=-", input], { encoding: "buffer", maxBuffer: 32 * 1024 * 1024 });
    res.type("png").set("Cache-Control", "public, max-age=3600").send(stdout);
  } catch (error) {
    const missing = error.code === "ENOENT";
    const tool = path.extname(String(req.params.filepath)).toLowerCase() === ".jxl" ? "JPEG XL preview requires djxl (libjxl-tools), which is not available." : "EPS preview requires Ghostscript, which is not available.";
    res.status(errorStatus(error)).json({ error: missing && error.syscall ? tool : error.message });
  }
});
app.get("/api/icon-info/{*filepath}", async (req, res) => {
  try {
    const name = iconPath(req.params.filepath), stat = await fs.stat(absolute(name));
    const info = { name, size: stat.size, updatedAt: stat.mtime.toISOString(), format: (RASTER[path.extname(name).toLowerCase()]?.label || path.extname(name).slice(1).toUpperCase()) };
    const raster = RASTER[path.extname(name).toLowerCase()];
    if (raster) {
      const fh = await fs.open(absolute(name), "r");
      try {
        const head = Buffer.alloc(Math.min(stat.size, 1024 * 1024)); const { bytesRead } = await fh.read(head, 0, head.length, 0);
        const dims = raster.size(head.subarray(0, bytesRead)); if (dims) Object.assign(info, dims);
      } finally { await fh.close(); }
    }
    res.json(info);
  }
  catch (error) { res.status(errorStatus(error)).json({ error: error.message }); }
});
app.get("/api/icons/{*filepath}", async (req, res) => {
  try {
    const name = iconPath(req.params.filepath), ext = path.extname(name).toLowerCase();
    if (ext === ".eps") { res.type("application/postscript").set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(name))}`).send(await fs.readFile(absolute(name))); return; }
    res.type(mimeFor(ext)).set("Cache-Control", req.query.v ? "private, max-age=31536000, immutable" : "private, max-age=600").send(await fs.readFile(absolute(name)));
  } catch (error) { res.status(errorStatus(error)).json({ error: error.message }); }
});
app.post("/api/icons/titles", async (req, res) => {
  try {
    const requested = Array.isArray(req.body?.files) ? new Set(req.body.files.map(svgPath)) : null;
    const titles = Object.fromEntries(iconIndex.files.filter(item => item.title && (!requested || requested.has(item.name))).map(item => [item.name, item.title]));
    res.json({ titles });
  } catch (error) { res.status(400).json({ error: error.message }); }
});
app.get("/api/icons-source/{*filepath}", async (req, res) => {
  try {
    const name = svgPath(req.params.filepath);
    res.json({ name, svg: await fs.readFile(absolute(name), "utf8") });
  } catch (error) { res.status(errorStatus(error)).json({ error: error.message }); }
});
app.post("/api/icons-upload", async (req, res) => {
  try {
    const files = Array.isArray(req.body?.files) ? req.body.files : [];
    if (!files.length) throw new Error("No supported files were supplied.");
    const added = [];
    for (const item of files) {
      const name = iconPath(item.name), data = Buffer.from(String(item.data || ""), "base64");
      if (!data.length) continue;
      const raster = RASTER[path.extname(name).toLowerCase()];
      if (raster && !raster.valid(data)) throw new Error(`${path.posix.basename(name)} is not a valid ${raster.label} file`);
      const target = absolute(name); await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, data); added.push(name);
    }
    await indexUpsert(added); res.status(201).json({ added, entries: added.map(entryFor) });
  } catch (error) { res.status(400).json({ error: error.message }); }
});
app.post("/api/icons", async (req, res) => {
  try {
    const name = svgPath(req.body?.name);
    const svg = String(req.body?.svg || "");
    if (!/<svg\b/i.test(svg)) throw new Error("The uploaded content does not look like SVG");
    const target = absolute(name);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, svg, "utf8");
    await indexUpsert([name]);
    res.status(201).json({ name, entries: [entryFor(name)] });
  } catch (error) { res.status(400).json({ error: error.message }); }
});
// Bulk move: { files: [...], destination: "" (main library) | "Collection/sub" }
app.post("/api/icons-move", async (req, res) => {
  try {
    const files = Array.isArray(req.body?.files) ? [...new Set(req.body.files.map(iconPath))] : [];
    if (!files.length) throw new Error("No icons were selected.");
    const rawDest = String(req.body?.destination ?? "").trim();
    const destination = rawDest ? collectionName(rawDest) : "";
    if (destination) await fs.mkdir(path.join(ICON_DIR, destination), { recursive: true });
    const moved = [], conflicts = [], missing = [];
    let unchanged = 0;
    for (const from of files) {
      const to = (destination ? destination + "/" : "") + path.posix.basename(from);
      if (to === from) { unchanged++; continue; }
      try {
        let exists = true;
        try { await fs.access(absolute(to)); } catch { exists = false; }
        if (exists) { conflicts.push(from); continue; }
        await fs.rename(absolute(from), absolute(to));
        await renameShares(from, to);
        moved.push({ from, to });
      } catch (error) { if (error.code === "ENOENT") missing.push(from); else throw error; }
    }
    if (moved.length) await indexMove(moved, destination);
    res.json({ moved, conflicts, missing, unchanged });
  } catch (error) { res.status(errorStatus(error)).json({ error: error.message }); }
});
// Bulk delete: { files: [...] }
app.post("/api/icons-delete", async (req, res) => {
  try {
    const files = Array.isArray(req.body?.files) ? [...new Set(req.body.files.map(iconPath))] : [];
    if (!files.length) throw new Error("No icons were selected.");
    const deleted = [], failed = [];
    for (const name of files) {
      try { await fs.unlink(absolute(name)); deleted.push(name); } catch (error) { failed.push(name); }
    }
    const gone = new Set(deleted);
    await removeShares(n => gone.has(n));
    await indexRemove(deleted);
    res.json({ deleted, failed });
  } catch (error) { res.status(errorStatus(error)).json({ error: error.message }); }
});
app.put("/api/icons/{*filepath}", async (req, res) => {
  try {
    const oldName = iconPath(req.params.filepath);
    const newName = iconPath(req.body?.name);
    const target = absolute(newName);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.rename(absolute(oldName), target);
    await renameShares(oldName, newName);
    await refreshIconIndex();
    res.json({ name: newName });
  } catch (error) { res.status(errorStatus(error)).json({ error: error.message }); }
});
app.delete("/api/icons/{*filepath}", async (req, res) => {
  try {
    const name = iconPath(req.params.filepath);
    await fs.unlink(absolute(name));
    await removeShares(n => n === name);
    await indexRemove([name]);
    res.status(204).end();
  } catch (error) { res.status(errorStatus(error)).json({ error: error.message }); }
});
app.use((_req, res) => res.sendFile(path.join(PUBLIC_DIR, "index.html")));

if (!ACCESS_PASSWORD || ACCESS_PASSWORD.length < 12) {
  console.error("Set ICON_SHELF_PASSWORD to a password of at least 12 characters in docker-compose.yml before starting Icon Shelf.");
  process.exit(1);
}
await ensureRoot();
await loadShares();
await loadTrusted();
await loadTwofa();
await loadSettings();
const hasCachedIndex = await loadCachedIndex();
if (!hasCachedIndex) await refreshIconIndex();
app.listen(PORT, () => console.log(`Icon Shelf Web v3 listening on ${PORT}; library: ${ICON_DIR}; index: ${INDEX_FILE}`));
watchIconLibrary();
if (hasCachedIndex) refreshIconIndex().catch(error => console.error("Initial icon index refresh failed:", error));
