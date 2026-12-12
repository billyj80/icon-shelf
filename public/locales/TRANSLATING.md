# Translating Icon Shelf

Every language is one folder in `public/locales/`:

```
public/locales/
  en/                  English (the source; always the fallback)
    messages.json      all interface text, server messages and the sign-in page
    guide.html         the User guide dialog
    shortcuts.html     the Keyboard shortcuts dialog
    indesign.html      the InDesign dialog (Settings → Information → InDesign)
  de/                  your new language (folder name = language code, e.g. de, fr, pt-BR)
```

## Add a language

1. Copy `en/` to a new folder named with the language code (`de`, `fr`, `pt-BR`, …).
2. In `messages.json`, set the `meta` block:
   ```json
   "meta": { "name": "Deutsch", "locale": "de", "dir": "ltr" }
   ```
   `name` is what appears in Settings → Display → Language. Use `"dir": "rtl"` for right-to-left languages.
3. Translate the **values** (never the keys). Untranslated keys fall back to English, so partial translations work.
4. Optional: translate `guide.html`, `shortcuts.html` and `indesign.html`. Missing files fall back to English.
5. Reload the page. No restart or rebuild is needed; the server re-reads changed files.
   The language is picked from the Language setting (a cookie), otherwise from the browser's language.
6. Run `node scripts/i18n-check.mjs <code>` to see missing keys, wrong `{placeholders}` and changed HTML tags.

## Rules for messages.json

- **`{name}` placeholders** must be kept exactly (`"Delete collection “{name}”?"`). You may move them.
- **Plurals** are objects. Provide the forms your language needs (`zero`, `one`, `two`, `few`, `many`, `other`;
  see the CLDR plural rules). `other` is required. `{count}` is the number.
  ```json
  "iconsCount": { "one": "{count} icon", "other": "{count} icons" }
  ```
- **HTML in messages** (`<b>`, `<br>`) appears only where the English text has it. Keep the tags; translate the text between them.
- **Keys starting with `server.`** are API error messages and **`login.`** is the sign-in page.
- `\n` is a line break in dialog text.
- Folder, file and collection names are your data and are never translated.
  Only the built-in categories (`categories.*`) and "Unsorted" are.

## Adding or changing text in the code

- Static markup: add `data-i18n="section.key"` (text), `data-i18n-html="…"` (text with tags) or
  `data-i18n-attr="title:section.key;aria-label:section.other"` (attributes).
- JavaScript: `T("section.key", {param})` for plain text, `Th(…)` where the result goes into `innerHTML`
  (parameters are escaped), `Ta(…)` for attribute values inside HTML templates.
- Server: `new I18nError("server.key", {param})` or `errBody("server.key")`; the response is translated automatically.
- Add the English text to `en/messages.json`, then run `node scripts/i18n-check.mjs`.
  It fails if the code uses a key that English does not define.
