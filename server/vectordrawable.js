// Android VectorDrawable (.xml) support: detection, size and conversion to SVG.
// Dependency-free on purpose. The converter never copies raw text into the output:
// every number, colour and path is validated and every attribute value is escaped.

const num = v => { const n = parseFloat(String(v ?? "").replace(/(dp|dip|px|sp|pt|in|mm)$/i, "")); return Number.isFinite(n) ? n : null; };
const fmt = n => String(Math.round(n * 1e4) / 1e4);
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function decode(s) {
  return String(s).replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
    const k = e.toLowerCase();
    if (k === "amp") return "&"; if (k === "lt") return "<"; if (k === "gt") return ">";
    if (k === "quot") return '"'; if (k === "apos") return "'";
    const cp = k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
  });
}

// Minimal XML reader: elements and attributes only (text is irrelevant for vector drawables).
function parseXml(text) {
  const root = { name: "#root", attrs: {}, children: [] }, stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE[^>]*>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[2] === undefined) continue;
    if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
    const attrs = {};
    for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decode(a[2] ?? a[3] ?? "");
    const node = { name: m[2], attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!m[4]) stack.push(node);
    if (stack.length > 64) throw new Error("XML nested too deeply");
  }
  return root;
}

const stripProlog = text => String(text).replace(/^\uFEFF/, "").replace(/^(?:\s|<\?[\s\S]*?\?>|<!--[\s\S]*?-->)*/, "");
export const isVectorDrawable = buf => /^<vector[\s>]/.test(stripProlog(buf.toString("utf8", 0, Math.min(buf.length, 8192))));

function rootAttrs(buf) {
  const m = stripProlog(buf.toString("utf8", 0, Math.min(buf.length, 1024 * 1024))).match(/^<vector((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)/);
  if (!m) return null;
  const a = {};
  for (const x of m[1].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[x[1]] = x[2] ?? x[3] ?? "";
  return a;
}
export function vectorDrawableSize(buf) {
  const a = rootAttrs(buf); if (!a) return null;
  const width = num(a["android:viewportWidth"]) ?? num(a["android:width"]), height = num(a["android:viewportHeight"]) ?? num(a["android:height"]);
  return width > 0 && height > 0 ? { width: Math.round(width * 100) / 100, height: Math.round(height * 100) / 100 } : null;
}

// "#AARRGGBB" | "#RRGGBB" | "#ARGB" | "#RGB" -> { hex, opacity }. Resource and theme references cannot be resolved.
function colour(value) {
  const m = String(value || "").trim().match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (!m) return null;
  let h = m[1].toLowerCase();
  if (h.length <= 4) h = [...h].map(c => c + c).join("");
  const a = h.length === 8 ? parseInt(h.slice(0, 2), 16) / 255 : 1, rgb = h.slice(-6);
  return { hex: "#" + rgb, opacity: a };
}
const FALLBACK = { hex: "#000000", opacity: 1 }; // @color/…, ?attr/… : shown black, like an untinted drawable

const PATH_OK = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]*$/;
const pathData = v => { const d = String(v || "").trim(); return d && PATH_OK.test(d) ? d : ""; };

export function vectorDrawableToSvg(source) {
  const text = stripProlog(String(source));
  if (!/^<vector[\s>]/.test(text)) throw new Error("Not an Android vector drawable");
  const doc = parseXml(text), vec = doc.children.find(n => n.name === "vector");
  if (!vec) throw new Error("Not an Android vector drawable");
  const A = vec.attrs;
  const vw = num(A["android:viewportWidth"]) ?? num(A["android:width"]) ?? 24, vh = num(A["android:viewportHeight"]) ?? num(A["android:height"]) ?? 24;
  if (!(vw > 0 && vh > 0)) throw new Error("Invalid viewport");
  const defs = []; let uid = 0;

  function gradient(node) {
    const g = node.children.find(c => c.name === "gradient"); if (!g) return null;
    const a = g.attrs, id = `g${uid++}`, type = (a["android:type"] || "linear").toLowerCase();
    let stops = g.children.filter(c => c.name === "item").map(c => ({ o: Math.min(1, Math.max(0, num(c.attrs["android:offset"]) ?? 0)), c: colour(c.attrs["android:color"]) || FALLBACK }));
    if (!stops.length) {
      const s = colour(a["android:startColor"]), c = colour(a["android:centerColor"]), e = colour(a["android:endColor"]);
      if (s) stops.push({ o: 0, c: s }); if (c) stops.push({ o: 0.5, c }); if (e) stops.push({ o: 1, c: e });
    }
    if (!stops.length) return null;
    const spread = { repeat: "repeat", mirror: "reflect" }[(a["android:tileMode"] || "").toLowerCase()] || "pad";
    const stopXml = stops.map(s => `<stop offset="${fmt(s.o)}" stop-color="${s.c.hex}"${s.c.opacity < 1 ? ` stop-opacity="${fmt(s.c.opacity)}"` : ""}/>`).join("");
    if (type === "radial") {
      const r = num(a["android:gradientRadius"]) ?? 0; if (!(r > 0)) return { solid: stops[0].c };
      defs.push(`<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${fmt(num(a["android:centerX"]) ?? 0)}" cy="${fmt(num(a["android:centerY"]) ?? 0)}" r="${fmt(r)}" spreadMethod="${spread}">${stopXml}</radialGradient>`);
    } else if (type === "sweep") {
      return { solid: stops[Math.floor(stops.length / 2)].c }; // SVG has no angular gradient: use the middle colour
    } else {
      defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${fmt(num(a["android:startX"]) ?? 0)}" y1="${fmt(num(a["android:startY"]) ?? 0)}" x2="${fmt(num(a["android:endX"]) ?? 0)}" y2="${fmt(num(a["android:endY"]) ?? 0)}" spreadMethod="${spread}">${stopXml}</linearGradient>`);
    }
    return { ref: `url(#${id})` };
  }
  // Fill/stroke can be a plain attribute or a nested <aapt:attr name="android:fillColor"><gradient/></aapt:attr>.
  function paint(node, attr) {
    const nested = node.children.find(c => c.name === "aapt:attr" && c.attrs.name === `android:${attr}`);
    if (nested) { const g = gradient(nested); if (g) return g.ref ? { value: g.ref, opacity: 1 } : { value: g.solid.hex, opacity: g.solid.opacity }; }
    const raw = node.attrs[`android:${attr}`];
    if (raw === undefined) return null;
    const c = colour(raw) || (/^[@?]/.test(raw.trim()) ? FALLBACK : null);
    return c ? { value: c.hex, opacity: c.opacity } : null;
  }

  function pathEl(node) {
    const a = node.attrs, d = pathData(a["android:pathData"]); if (!d) return "";
    const fill = paint(node, "fillColor"), stroke = paint(node, "strokeColor");
    const at = [`d="${esc(d)}"`];
    if (fill && !(fill.opacity === 0 && !fill.value.startsWith("url"))) {
      at.push(`fill="${esc(fill.value)}"`);
      const fa = (fill.opacity ?? 1) * (num(a["android:fillAlpha"]) ?? 1); if (fa < 1) at.push(`fill-opacity="${fmt(fa)}"`);
    } else at.push('fill="none"');
    if ((a["android:fillType"] || "").toLowerCase() === "evenodd") at.push('fill-rule="evenodd"');
    if (stroke) {
      at.push(`stroke="${esc(stroke.value)}"`);
      const sw = num(a["android:strokeWidth"]) ?? 0; at.push(`stroke-width="${fmt(sw)}"`);
      const sa = (stroke.opacity ?? 1) * (num(a["android:strokeAlpha"]) ?? 1); if (sa < 1) at.push(`stroke-opacity="${fmt(sa)}"`);
      const cap = (a["android:strokeLineCap"] || "").toLowerCase(); if (cap === "round" || cap === "square") at.push(`stroke-linecap="${cap}"`);
      const join = (a["android:strokeLineJoin"] || "").toLowerCase(); if (join === "round" || join === "bevel") at.push(`stroke-linejoin="${join}"`);
      const ml = num(a["android:strokeMiterLimit"]); if (ml && ml !== 4) at.push(`stroke-miterlimit="${fmt(ml)}"`);
    }
    return `<path ${at.join(" ")}/>`;
  }

  function groupTransform(a) {
    const tx = num(a["android:translateX"]) ?? 0, ty = num(a["android:translateY"]) ?? 0, px = num(a["android:pivotX"]) ?? 0, py = num(a["android:pivotY"]) ?? 0;
    const r = num(a["android:rotation"]) ?? 0, sx = num(a["android:scaleX"]) ?? 1, sy = num(a["android:scaleY"]) ?? 1;
    const t = [];
    if (tx || ty) t.push(`translate(${fmt(tx)} ${fmt(ty)})`);
    if (r || sx !== 1 || sy !== 1) {
      t.push(`translate(${fmt(px)} ${fmt(py)})`);
      if (r) t.push(`rotate(${fmt(r)})`);
      if (sx !== 1 || sy !== 1) t.push(`scale(${fmt(sx)} ${fmt(sy)})`);
      t.push(`translate(${fmt(-px)} ${fmt(-py)})`);
    }
    return t.join(" ");
  }

  // A <clip-path> clips every sibling that follows it inside the same group.
  function renderChildren(children) {
    let out = "", closers = 0;
    for (const c of children) {
      if (c.name === "path") out += pathEl(c);
      else if (c.name === "group") {
        const t = groupTransform(c.attrs);
        out += `<g${t ? ` transform="${esc(t)}"` : ""}>${renderChildren(c.children)}</g>`;
      } else if (c.name === "clip-path") {
        const d = pathData(c.attrs["android:pathData"]); if (!d) continue;
        const id = `c${uid++}`;
        defs.push(`<clipPath id="${id}"><path d="${esc(d)}"/></clipPath>`);
        out += `<g clip-path="url(#${id})">`; closers++;
      }
    }
    return out + "</g>".repeat(closers);
  }

  const body = renderChildren(vec.children);
  const alpha = num(A["android:alpha"]) ?? 1, dw = num(A["android:width"]), dh = num(A["android:height"]);
  const size = dw > 0 && dh > 0 ? ` width="${fmt(dw)}" height="${fmt(dh)}"` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(vw)} ${fmt(vh)}"${size}>` +
    (defs.length ? `<defs>${defs.join("")}</defs>` : "") +
    (alpha < 1 ? `<g opacity="${fmt(alpha)}">${body}</g>` : body) + "</svg>";
}
