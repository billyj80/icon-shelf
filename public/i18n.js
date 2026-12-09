/* Icon Shelf — tiny i18n runtime (no dependencies).
 *
 * Messages live in /locales/<lang>/messages.json. The server injects the active
 * language and its messages into the page as window.__ICON_SHELF_I18N__, so
 * everything here is synchronous and the page never flashes untranslated text.
 *
 *   T("toast.copied")                         -> plain text
 *   T("select.count", { count: 3 })           -> plural form chosen with Intl.PluralRules
 *   Th("users.intro", { name })               -> HTML from the translation; params are HTML-escaped
 *   Ta("share.hint")                          -> plain text, HTML-escaped (for attribute values in templates)
 *
 * Static markup is translated with attributes:
 *   data-i18n="key"                   textContent
 *   data-i18n-html="key"              innerHTML (the translation may contain simple tags)
 *   data-i18n-attr="title:key;aria-label:key2"
 */
(function () {
  "use strict";
  const COOKIE = "icon_shelf_lang";
  let boot = window.__ICON_SHELF_I18N__;
  if (!boot) {
    // Page opened without the server injecting messages (e.g. during development): load English synchronously.
    boot = { lang: "en", messages: {}, fallback: null, languages: [{ code: "en", name: "English" }] };
    try {
      const xhr = new XMLHttpRequest();
      xhr.open("GET", "/locales/en/messages.json", false);
      xhr.send();
      if (xhr.status === 200) boot.messages = JSON.parse(xhr.responseText);
    } catch {}
  }
  const lang = boot.lang || "en";
  const messages = boot.messages || {};
  const fallback = boot.fallback || null;
  const meta = messages.meta || {};
  const locale = meta.locale || lang;
  const dir = meta.dir === "rtl" ? "rtl" : "ltr";
  let pluralRules, numberFormat;
  try { pluralRules = new Intl.PluralRules(locale); } catch { pluralRules = new Intl.PluralRules("en"); }
  try { numberFormat = new Intl.NumberFormat(locale); } catch { numberFormat = new Intl.NumberFormat("en"); }

  const missing = new Set();
  function lookup(dict, key) {
    let node = dict;
    for (const part of key.split(".")) {
      if (node == null || typeof node !== "object" || !(part in node)) return undefined;
      node = node[part];
    }
    return node;
  }
  function resolve(key, params) {
    let value = lookup(messages, key);
    let rules = pluralRules;
    if (value === undefined && fallback) { value = lookup(fallback, key); rules = new Intl.PluralRules("en"); }
    if (value === undefined) {
      if (!missing.has(key)) { missing.add(key); console.warn(`[i18n] missing message: ${key}`); }
      return key;
    }
    if (value && typeof value === "object") {
      const n = params && typeof params.count === "number" ? params.count : NaN;
      const form = Number.isFinite(n) ? (n === 0 && "zero" in value ? "zero" : rules.select(n)) : "other";
      value = value[form] ?? value.other ?? "";
    }
    return String(value);
  }
  const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  function formatParam(v) { return typeof v === "number" ? numberFormat.format(v) : v == null ? "" : String(v); }
  function interpolate(template, params, html) {
    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, (m, name) => {
      if (!(name in params)) return m;
      const v = params[name];
      if (html) return v && typeof v === "object" && "__html" in v ? v.__html : escapeHtml(formatParam(v));
      return v && typeof v === "object" && "__html" in v ? v.__html : formatParam(v);
    });
  }
  /** Plain-text translation. Safe for textContent/title/etc.; escape it before putting it into innerHTML. */
  function t(key, params) { return interpolate(resolve(key, params), params, false); }
  /** HTML translation: the message itself may contain markup; every parameter is escaped unless wrapped with raw(). */
  function th(key, params) { return interpolate(resolve(key, params), params, true); }
  /** Mark a parameter as already-safe HTML for th(). */
  /** Translation escaped for use inside an HTML attribute value or text node. */
  function ta(key, params) { return escapeHtml(t(key, params)); }
  function raw(html) { return { __html: String(html) }; }

  function apply(root) {
    const scope = root || document;
    scope.querySelectorAll("[data-i18n]").forEach(el => { el.textContent = t(el.dataset.i18n); });
    scope.querySelectorAll("[data-i18n-html]").forEach(el => { el.innerHTML = th(el.dataset.i18nHtml); });
    scope.querySelectorAll("[data-i18n-attr]").forEach(el => {
      for (const pair of el.dataset.i18nAttr.split(";")) {
        const i = pair.indexOf(":");
        if (i > 0) el.setAttribute(pair.slice(0, i).trim(), t(pair.slice(i + 1).trim()));
      }
    });
  }

  function setLanguage(code) {
    if (code) document.cookie = `${COOKIE}=${encodeURIComponent(code)}; Path=/; Max-Age=31536000; SameSite=Lax`;
    else document.cookie = `${COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
    location.reload();
  }
  function chosenLanguage() {
    const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]*)`));
    return m ? decodeURIComponent(m[1]) : "";
  }

  const formatNumber = n => numberFormat.format(n);
  const formatDate = (d, options) => { try { return new Date(d).toLocaleDateString(locale, options); } catch { return new Date(d).toLocaleDateString(undefined, options); } };
  /** URL of a translated help document, falling back to English when this language has none. */
  const docUrl = name => `/locales/${encodeURIComponent((boot.docs || []).includes(name) ? lang : "en")}/${name}.html`;

  document.documentElement.lang = locale;
  document.documentElement.dir = dir;

  window.I18N = { lang, locale, dir, languages: boot.languages || [], t, th, ta, raw, apply, setLanguage, chosenLanguage, formatNumber, formatDate, docUrl, escapeHtml, missing };
  // Short global aliases used throughout the app ("t" is avoided: it is a common local variable name).
  window.T = t;
  window.Th = th;
  window.Ta = ta;
})();
