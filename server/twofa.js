import crypto from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const STEP_SECONDS = 30;

export function base32Encode(buf) {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(text) {
  const clean = String(text).toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, value = 0; const out = [];
  for (const ch of clean) {
    value = (value << 5) | ALPHABET.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
export function generateSecret() { return base32Encode(crypto.randomBytes(20)); }

export function hotp(secret, counter, digits = 6) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac("sha1", base32Decode(secret)).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 15;
  const bin = ((hmac[offset] & 127) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
}
export function currentStep(now = Date.now()) { return Math.floor(now / 1000 / STEP_SECONDS); }

// Returns the matched time step (> lastStep, to block replays) or 0 if the code is wrong.
export function verifyTotp(secret, input, lastStep = 0, now = Date.now(), window = 1) {
  const code = String(input || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) return 0;
  const base = currentStep(now);
  let matched = 0;
  for (let w = -window; w <= window; w++) {
    const step = base + w;
    const expected = Buffer.from(hotp(secret, step)), supplied = Buffer.from(code);
    if (crypto.timingSafeEqual(expected, supplied) && step > lastStep && step > matched) matched = step;
  }
  return matched;
}
export function otpauthUri(secret, issuer = "Icon Shelf", account = "admin") {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;
}

export function generateRecoveryCodes(count = 8) {
  return Array.from({ length: count }, () => { const h = crypto.randomBytes(5).toString("hex"); return `${h.slice(0, 5)}-${h.slice(5)}`; });
}
export function normalizeRecovery(input) { return String(input || "").toLowerCase().replace(/[^a-f0-9]/g, ""); }
export function hashRecovery(input) { return crypto.createHash("sha256").update(normalizeRecovery(input)).digest("hex"); }
