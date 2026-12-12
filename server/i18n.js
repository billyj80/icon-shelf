// Server side of Icon Shelf's translations.
//
// Every language is one folder: public/locales/<code>/messages.json (+ optional guide.html, shortcuts.html, indesign.html).
// The same messages.json holds the browser strings and, under "server" and "login", the strings sent by
// this server. Files are re-read when they change, so translators can edit them without a restart.
import fsSync from "node:fs";
import path from "node:path";

export const LOCALES_DIR = path.resolve("public", "locales");
export const DEFAULT_LANG = "en";
export const LANG_COOKIE = "icon_shelf_lang";
const DOC_NAMES = ["guide", "shortcuts", "indesign"];
const CODE_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

const cache = new Map(); // code -> { mtime, messages }
let listCache = { at: 0, list: [] };

function readLocale(code) {
  if (!CODE_RE.test(code)) return null;
  const file = path.join(LOCALES_DIR, code, "messages.json");
  let st;
  try { st = fsSync.statSync(file); } catch { cache.delete(code); return null; }
  const hit = cache.get(code);
  if (hit && hit.mtime === st.mtimeMs) return hit;
  try {
    const messages = JSON.parse(fsSync.readFileSync(file, "utf8"));
    const docs = DOC_NAMES.filter(name => fsSync.existsSync(path.join(LOCALES_DIR, code, `${name}.html`)));
    const entry = { mtime: st.mtimeMs, messages, docs };
    cache.set(code, entry);
    return entry;
  } catch (error) {
    console.error(`Could not read translations for "${code}":`, error.message);
    return hit || null;
  }
}

/** All installed languages: [{ code, name }]. The name is taken from meta.name in each messages.json. */
export function languages() {
  if (Date.now() - listCache.at < 5000) return listCache.list;
  let dirs = [];
  try { dirs = fsSync.readdirSync(LOCALES_DIR, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name); } catch {}
  const list = [];
  for (const code of dirs.sort()) {
    const entry = readLocale(code);
    if (entry) list.push({ code, name: entry.messages?.meta?.name || code });
  }
  listCache = { at: Date.now(), list };
  return list;
}

function cookieLang(req) {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === LANG_COOKIE) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return ""; }
    }
  }
  return "";
}

/** Best installed language for a request: the cookie set by the language picker, then Accept-Language. */
export function pickLang(req) {
  const installed = new Set(languages().map(l => l.code));
  const match = code => {
    if (!code) return null;
    if (installed.has(code)) return code;
    const lower = code.toLowerCase();
    for (const c of installed) if (c.toLowerCase() === lower) return c;
    const base = lower.split("-")[0];
    for (const c of installed) if (c.toLowerCase() === base) return c;
    return null;
  };
  const fromCookie = match(cookieLang(req));
  if (fromCookie) return fromCookie;
  const accepted = String(req.headers["accept-language"] || "")
    .split(",")
    .map(part => { const [tag, ...params] = part.trim().split(";"); const q = params.find(p => p.trim().startsWith("q=")); return { tag: tag.trim(), q: q ? Number(q.trim().slice(2)) || 0 : 1 }; })
    .filter(x => x.tag && x.tag !== "*")
    .sort((a, b) => b.q - a.q);
  for (const { tag } of accepted) { const m = match(tag); if (m) return m; }
  return DEFAULT_LANG;
}

function lookup(dict, key) {
  let node = dict;
  for (const part of key.split(".")) {
    if (node == null || typeof node !== "object" || !(part in node)) return undefined;
    node = node[part];
  }
  return node;
}

/** Translate `key` into `lang`, falling back to English and then to the key itself. */
export function tr(lang, key, params = {}) {
  let value = lookup(readLocale(lang)?.messages, key);
  let pluralLang = lang;
  if (value === undefined) { value = lookup(readLocale(DEFAULT_LANG)?.messages, key); pluralLang = DEFAULT_LANG; }
  if (value === undefined) return key;
  if (value && typeof value === "object") {
    let form = "other";
    if (typeof params.count === "number") {
      try { form = params.count === 0 && "zero" in value ? "zero" : new Intl.PluralRules(pluralLang).select(params.count); } catch {}
    }
    value = value[form] ?? value.other ?? "";
  }
  return String(value).replace(/\{(\w+)\}/g, (m, name) => (name in params ? String(params[name]) : m));
}

/** Messages for the page: the active language plus English as fallback, without the server-only sections. */
export function pagePayload(lang) {
  const strip = m => { if (!m) return {}; const { server, login, ...rest } = m; return rest; };
  const active = readLocale(lang) || readLocale(DEFAULT_LANG);
  return {
    lang: active === readLocale(lang) ? lang : DEFAULT_LANG,
    messages: strip(active?.messages),
    fallback: lang === DEFAULT_LANG ? null : strip(readLocale(DEFAULT_LANG)?.messages),
    languages: languages(),
    docs: active?.docs || [],
  };
}

/** Version string that changes whenever a language file changes (used for page caching). */
export function localeVersion(lang) {
  return `${readLocale(lang)?.mtime || 0}-${readLocale(DEFAULT_LANG)?.mtime || 0}-${languages().length}`;
}

/** An error whose message can be translated. `message` is always the English text, for logs. */
export class I18nError extends Error {
  constructor(key, params = {}) {
    super(tr(DEFAULT_LANG, key, params));
    this.i18nKey = key;
    this.i18nParams = params;
  }
}

/** JSON body for an error response. Accepts a message key, an I18nError or any other Error. */
export function errBody(errorOrKey, params = {}) {
  if (typeof errorOrKey === "string") return { error: tr(DEFAULT_LANG, errorOrKey, params), code: errorOrKey, params };
  if (errorOrKey && errorOrKey.i18nKey) return { error: errorOrKey.message, code: errorOrKey.i18nKey, params: errorOrKey.i18nParams };
  return { error: errorOrKey?.message || String(errorOrKey) };
}

/** Express middleware: error bodies made with errBody() are translated into the request's language. */
export function localizeErrors(req, res, next) {
  const json = res.json.bind(res);
  res.json = body => {
    if (body && typeof body === "object" && typeof body.code === "string" && typeof body.error === "string") {
      const lang = pickLang(req);
      if (lang !== DEFAULT_LANG) body = { ...body, error: tr(lang, body.code, body.params || {}) };
    }
    return json(body);
  };
  req.lang = () => pickLang(req);
  next();
}

/** Escape text for HTML. */
export const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
