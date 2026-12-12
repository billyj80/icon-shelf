#!/usr/bin/env node
// Checks the translation files.  Usage:  node scripts/i18n-check.mjs [lang ...]
//
//  * every key used in the code exists in English (public/locales/en/messages.json)
//  * for each other language: keys still missing (shown in English at runtime), keys that no
//    longer exist, and translations whose {placeholders} differ from English
//  * whether the help pages (guide.html, shortcuts.html, indesign.html) have been translated
// Exits with status 1 if the code uses a key that English does not define.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const localesDir = path.join(root, "public", "locales");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

const PLURAL_FORMS = new Set(["zero", "one", "two", "few", "many", "other"]);
function flatten(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    const isPlural = v && typeof v === "object" && "other" in v && Object.keys(v).every(k => PLURAL_FORMS.has(k));
    if (v && typeof v === "object" && !isPlural) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}
const placeholders = v => new Set((typeof v === "string" ? [v] : Object.values(v || {})).flatMap(s => String(s).match(/\{\w+\}/g) || []));
const tags = v => (typeof v === "string" ? [v] : Object.values(v || {})).join(" ").match(/<\/?[a-z]+/gi)?.sort().join() || "";

// keys used by the code
const used = new Set();
const page = read("public/index.html");
for (const m of page.matchAll(/\bT[ha]?\(\s*["']([\w.]+)["']/g)) used.add(m[1]);
for (const m of page.matchAll(/data-i18n(?:-html)?="([\w.]+)"/g)) used.add(m[1]);
for (const m of page.matchAll(/data-i18n-attr="([^"]+)"/g)) for (const pair of m[1].split(";")) used.add(pair.split(":")[1]);
for (const file of fs.readdirSync(path.join(root, "server")).filter(f => f.endsWith(".js"))) {
  const src = read(`server/${file}`);
  for (const m of src.matchAll(/["'`]((?:server|login)\.\w+)["'`]/g)) used.add(m[1]);
}

const en = flatten(JSON.parse(fs.readFileSync(path.join(localesDir, "en", "messages.json"), "utf8")));
const dynamic = key => key.startsWith("categories.") || key.startsWith("meta.");
const undefinedKeys = [...used].filter(k => !k.endsWith(".") && !(k in en));
const unusedKeys = Object.keys(en).filter(k => !used.has(k) && !dynamic(k));

let failed = false;
console.log(`English: ${Object.keys(en).length} messages, ${used.size} used by the code.`);
if (undefinedKeys.length) { failed = true; console.log(`\n✗ Used in the code but missing from en/messages.json:\n  ${undefinedKeys.join("\n  ")}`); }
if (unusedKeys.length) console.log(`\n• In en/messages.json but not used by the code (safe to delete?):\n  ${unusedKeys.join("\n  ")}`);

const wanted = process.argv.slice(2);
const langs = fs.readdirSync(localesDir, { withFileTypes: true }).filter(d => d.isDirectory() && d.name !== "en").map(d => d.name)
  .filter(l => !wanted.length || wanted.includes(l));
for (const lang of langs) {
  let messages;
  try { messages = flatten(JSON.parse(fs.readFileSync(path.join(localesDir, lang, "messages.json"), "utf8"))); }
  catch (e) { failed = true; console.log(`\n✗ ${lang}: messages.json cannot be read: ${e.message}`); continue; }
  const missing = Object.keys(en).filter(k => !(k in messages) && k !== "meta.dir");
  const extra = Object.keys(messages).filter(k => !(k in en) && !k.startsWith("meta."));
  const badVars = Object.keys(messages).filter(k => k in en).filter(k => {
    const a = placeholders(en[k]), b = placeholders(messages[k]);
    return [...b].some(x => !a.has(x)) || [...a].some(x => !b.has(x));
  });
  const badTags = Object.keys(messages).filter(k => k in en && tags(en[k]) !== tags(messages[k]));
  const done = Object.keys(en).length - missing.length;
  console.log(`\n${lang} (${messages["meta.name"] || "no meta.name"}): ${done}/${Object.keys(en).length} translated (${Math.floor(done / Object.keys(en).length * 100)}%)`);
  if (missing.length) console.log(`  missing (English is shown):\n    ${missing.join("\n    ")}`);
  if (extra.length) console.log(`  not in English any more:\n    ${extra.join("\n    ")}`);
  if (badVars.length) console.log(`  {placeholders} differ from English:\n    ${badVars.join("\n    ")}`);
  if (badTags.length) console.log(`  HTML tags differ from English (check these):\n    ${badTags.join("\n    ")}`);
  for (const doc of ["guide", "shortcuts", "indesign"]) if (!fs.existsSync(path.join(localesDir, lang, `${doc}.html`))) console.log(`  ${doc}.html not translated (English is shown)`);
}
process.exit(failed ? 1 : 0);
