// Turn a PowerPoint file (.pptx) into pictures, one per slide, right in the browser.
// It rebuilds each slide from its words, pictures, shapes, and background.
// Animations don't carry over: each slide shows its finished look.
import { readZip } from './zip.js?v=2.15.1';

const EMU_PT = 12700;

// ---------------------------------------------------------------- XML helpers
const kids = (el, name) => (el ? [...el.children].filter((c) => c.localName === name) : []);
const kid = (el, ...path) => {
  let cur = el;
  for (const n of path) { cur = cur && [...cur.children].find((c) => c.localName === n); if (!cur) return null; }
  return cur || null;
};
const deep = (el, name) => (el ? el.getElementsByTagNameNS('*', name)[0] || null : null);
const attr = (el, name) => (el ? el.getAttribute(name) : null);
const num = (v, d = 0) => { if (v == null || v === '') return d; const n = Number(v); return Number.isFinite(n) ? n : d; };
const rid = (el, name) => el && (el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', name) || el.getAttribute('r:' + name));

function parseXml(text) {
  const doc = new DOMParser().parseFromString(text || '<x/>', 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) return null;
  return doc.documentElement;
}

function resolvePath(base, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/'); parts.pop();
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

async function rels(zip, part) {
  const i = part.lastIndexOf('/');
  const relPath = part.slice(0, i) + '/_rels/' + part.slice(i + 1) + '.rels';
  const root = parseXml(await zip.text(relPath));
  const map = new Map();
  for (const r of kids(root, 'Relationship')) {
    if (attr(r, 'TargetMode') === 'External') continue;
    map.set(attr(r, 'Id'), { type: (attr(r, 'Type') || '').split('/').pop(), path: resolvePath(part, attr(r, 'Target') || '') });
  }
  return map;
}
const relOfType = (map, type) => [...map.values()].find((r) => r.type === type);

// ---------------------------------------------------------------- colors
const toLin = (x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
const fromLin = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
function hexToRgb(h) { const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  let h = 0, s = 0; const l = (mx + mn) / 2;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}
function hslToRgb([h, s, l]) {
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}
const PRESET = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080' };

// Read a color element (srgbClr, schemeClr, ...) into { rgb, a } or null.
function readColor(c, ctx, ph) {
  if (!c) return null;
  let rgb;
  const t = c.localName;
  if (t === 'srgbClr') rgb = hexToRgb(attr(c, 'val') || '000000');
  else if (t === 'sysClr') rgb = hexToRgb(attr(c, 'lastClr') || (attr(c, 'val') === 'window' ? 'FFFFFF' : '000000'));
  else if (t === 'prstClr') rgb = hexToRgb(PRESET[attr(c, 'val')] || '000000');
  else if (t === 'scrgbClr') rgb = ['r', 'g', 'b'].map((k) => num(attr(c, k)) / 100000 * 255);
  else if (t === 'hslClr') rgb = hslToRgb([num(attr(c, 'hue')) / 21600000, num(attr(c, 'sat')) / 100000, num(attr(c, 'lum')) / 100000]);
  else if (t === 'schemeClr') {
    let v = attr(c, 'val');
    if (v === 'phClr') { if (!ph) return null; rgb = ph.rgb.slice(); }
    else {
      v = ctx.clrMap[v] || v;
      rgb = hexToRgb(ctx.scheme[v] || '000000');
    }
  } else return null;
  let a = 1;
  for (const m of c.children) {
    const v = num(attr(m, 'val')) / 100000;
    switch (m.localName) {
      case 'alpha': a = v; break;
      case 'lumMod': { const hsl = rgbToHsl(rgb); hsl[2] *= v; rgb = hslToRgb(hsl); break; }
      case 'lumOff': { const hsl = rgbToHsl(rgb); hsl[2] = Math.min(1, hsl[2] + v); rgb = hslToRgb(hsl); break; }
      // PowerPoint mixes tints and shades in linear light, not plain RGB.
      case 'tint': rgb = rgb.map((x) => fromLin(1 - (1 - toLin(x)) * v)); break;
      case 'shade': rgb = rgb.map((x) => fromLin(toLin(x) * v)); break;
      case 'satMod': { const hsl = rgbToHsl(rgb); hsl[1] = Math.min(1, hsl[1] * v); rgb = hslToRgb(hsl); break; }
      default: break;
    }
  }
  return { rgb, a };
}
const colorOf = (parent, ctx, ph) => parent && readColor(parent.children[0], ctx, ph);
const css = (c) => c ? `rgba(${c.rgb.map((x) => Math.round(Math.max(0, Math.min(255, x)))).join(',')},${c.a})` : 'transparent';

// ---------------------------------------------------------------- fills
// A fill from spPr / bgPr: { kind: 'solid'|'grad'|'pic'|'none', ... } or null if not set.
function readFill(sp, ctx, ph, relMap) {
  if (!sp) return null;
  for (const c of sp.children) {
    switch (c.localName) {
      case 'noFill': return { kind: 'none' };
      case 'solidFill': return { kind: 'solid', color: colorOf(c, ctx, ph) };
      case 'gradFill': {
        const stops = kids(kid(c, 'gsLst'), 'gs').map((g) => ({ pos: num(attr(g, 'pos')) / 100000, color: colorOf(g, ctx, ph) })).filter((s) => s.color);
        if (!stops.length) return null;
        const lin = kid(c, 'lin');
        return { kind: 'grad', stops, ang: lin ? num(attr(lin, 'ang')) / 60000 : 90, path: !!kid(c, 'path') };
      }
      case 'blipFill': {
        const id = rid(kid(c, 'blip'), 'embed');
        const r = id && relMap && relMap.get(id);
        return r ? { kind: 'pic', path: r.path, crop: kid(c, 'srcRect') } : null;
      }
      case 'grpFill': return { kind: 'none' };
      default: break;
    }
  }
  return null;
}

function paint(g, fill, box, path, images) {
  if (!fill || fill.kind === 'none') return;
  if (fill.kind === 'solid') { g.fillStyle = css(fill.color); path ? g.fill(path) : g.fillRect(box.x, box.y, box.w, box.h); return; }
  if (fill.kind === 'grad') {
    let gr;
    if (fill.path) {
      gr = g.createRadialGradient(box.x + box.w / 2, box.y + box.h / 2, 0, box.x + box.w / 2, box.y + box.h / 2, Math.hypot(box.w, box.h) / 2);
    } else {
      const a = fill.ang * Math.PI / 180, cx = box.x + box.w / 2, cy = box.y + box.h / 2;
      const len = Math.abs(box.w * Math.cos(a)) / 2 + Math.abs(box.h * Math.sin(a)) / 2;
      gr = g.createLinearGradient(cx - Math.cos(a) * len, cy - Math.sin(a) * len, cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    }
    for (const s of fill.stops) gr.addColorStop(Math.max(0, Math.min(1, s.pos)), css(s.color));
    g.fillStyle = gr; path ? g.fill(path) : g.fillRect(box.x, box.y, box.w, box.h);
    return;
  }
  if (fill.kind === 'pic') {
    const img = images.get(fill.path);
    if (!img) return;
    g.save();
    if (path) g.clip(path); else { g.beginPath(); g.rect(box.x, box.y, box.w, box.h); g.clip(); }
    drawImage(g, img, box, fill.crop);
    g.restore();
  }
}

function drawImage(g, img, box, crop) {
  const iw = img.width, ih = img.height;
  let sx = 0, sy = 0, sw = iw, sh = ih;
  if (crop) {
    const l = num(attr(crop, 'l')) / 100000, t = num(attr(crop, 't')) / 100000, r = num(attr(crop, 'r')) / 100000, b = num(attr(crop, 'b')) / 100000;
    sx = iw * l; sy = ih * t; sw = iw * (1 - l - r); sh = ih * (1 - t - b);
  }
  if (sw > 0 && sh > 0) g.drawImage(img, sx, sy, sw, sh, box.x, box.y, box.w, box.h);
}

// ---------------------------------------------------------------- shapes
function shapePath(geom, box, custom) {
  const { x, y, w, h } = box;
  const p = new Path2D();
  if (custom) {
    for (const pa of kids(kid(custom, 'pathLst'), 'path')) {
      const pw = num(attr(pa, 'w'), w) || 1, phh = num(attr(pa, 'h'), h) || 1;
      const X = (v) => x + num(v) / pw * w, Y = (v) => y + num(v) / phh * h;
      for (const c of pa.children) {
        const pts = kids(c, 'pt');
        if (c.localName === 'moveTo' && pts[0]) p.moveTo(X(attr(pts[0], 'x')), Y(attr(pts[0], 'y')));
        else if (c.localName === 'lnTo' && pts[0]) p.lineTo(X(attr(pts[0], 'x')), Y(attr(pts[0], 'y')));
        else if (c.localName === 'cubicBezTo' && pts.length === 3) p.bezierCurveTo(...pts.flatMap((q) => [X(attr(q, 'x')), Y(attr(q, 'y'))]));
        else if (c.localName === 'quadBezTo' && pts.length === 2) p.quadraticCurveTo(...pts.flatMap((q) => [X(attr(q, 'x')), Y(attr(q, 'y'))]));
        else if (c.localName === 'close') p.closePath();
      }
    }
    return p;
  }
  const m = Math.min(w, h);
  switch (geom) {
    case 'ellipse': case 'flowChartConnector': p.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); break;
    case 'roundRect': case 'flowChartAlternateProcess': { const r = m * 0.16667; if (p.roundRect) p.roundRect(x, y, w, h, r); else p.rect(x, y, w, h); break; }
    case 'triangle': case 'flowChartExtract': p.moveTo(x + w / 2, y); p.lineTo(x + w, y + h); p.lineTo(x, y + h); p.closePath(); break;
    case 'rtTriangle': p.moveTo(x, y); p.lineTo(x + w, y + h); p.lineTo(x, y + h); p.closePath(); break;
    case 'diamond': case 'flowChartDecision': p.moveTo(x + w / 2, y); p.lineTo(x + w, y + h / 2); p.lineTo(x + w / 2, y + h); p.lineTo(x, y + h / 2); p.closePath(); break;
    case 'parallelogram': { const o = m * 0.25; p.moveTo(x + o, y); p.lineTo(x + w, y); p.lineTo(x + w - o, y + h); p.lineTo(x, y + h); p.closePath(); break; }
    case 'hexagon': { const o = m * 0.25; p.moveTo(x + o, y); p.lineTo(x + w - o, y); p.lineTo(x + w, y + h / 2); p.lineTo(x + w - o, y + h); p.lineTo(x + o, y + h); p.lineTo(x, y + h / 2); p.closePath(); break; }
    case 'homePlate': { const o = m * 0.5; p.moveTo(x, y); p.lineTo(x + w - o, y); p.lineTo(x + w, y + h / 2); p.lineTo(x + w - o, y + h); p.lineTo(x, y + h); p.closePath(); break; }
    case 'chevron': { const o = m * 0.5; p.moveTo(x, y); p.lineTo(x + w - o, y); p.lineTo(x + w, y + h / 2); p.lineTo(x + w - o, y + h); p.lineTo(x, y + h); p.lineTo(x + o, y + h / 2); p.closePath(); break; }
    case 'rightArrow': { const hw = m * 0.5; p.moveTo(x, y + h * 0.25); p.lineTo(x + w - hw, y + h * 0.25); p.lineTo(x + w - hw, y); p.lineTo(x + w, y + h / 2); p.lineTo(x + w - hw, y + h); p.lineTo(x + w - hw, y + h * 0.75); p.lineTo(x, y + h * 0.75); p.closePath(); break; }
    case 'leftArrow': { const hw = m * 0.5; p.moveTo(x + w, y + h * 0.25); p.lineTo(x + hw, y + h * 0.25); p.lineTo(x + hw, y); p.lineTo(x, y + h / 2); p.lineTo(x + hw, y + h); p.lineTo(x + hw, y + h * 0.75); p.lineTo(x + w, y + h * 0.75); p.closePath(); break; }
    case 'line': case 'straightConnector1': p.moveTo(x, y); p.lineTo(x + w, y + h); break;
    case 'bentConnector2': p.moveTo(x, y); p.lineTo(x + w, y); p.lineTo(x + w, y + h); break;
    case 'bentConnector3': case 'curvedConnector3': p.moveTo(x, y); p.lineTo(x + w / 2, y); p.lineTo(x + w / 2, y + h); p.lineTo(x + w, y + h); break;
    default: p.rect(x, y, w, h);
  }
  return p;
}

// ---------------------------------------------------------------- text
const TITLE = new Set(['title', 'ctrTitle']);

function readRunProps(r, ctx, ph) {
  const o = {};
  if (!r) return o;
  if (r.hasAttribute('sz')) o.sz = num(attr(r, 'sz')) / 100;
  if (r.hasAttribute('b')) o.b = attr(r, 'b') === '1' || attr(r, 'b') === 'true';
  if (r.hasAttribute('i')) o.i = attr(r, 'i') === '1' || attr(r, 'i') === 'true';
  if (r.hasAttribute('u')) o.u = attr(r, 'u') !== 'none';
  if (r.hasAttribute('cap')) o.cap = attr(r, 'cap');
  if (r.hasAttribute('baseline')) o.baseline = num(attr(r, 'baseline')) / 100000;
  const f = readFill(r, ctx, ph, null);
  if (f && f.kind === 'solid') o.color = f.color;
  else if (f && f.kind === 'grad') o.color = f.stops[0].color;
  else if (f && f.kind === 'none') o.color = { rgb: [0, 0, 0], a: 0 };
  if (r.hasAttribute('spc')) o.spc = num(attr(r, 'spc')) / 100;
  const hl = kid(r, 'highlight');
  if (hl) o.hl = colorOf(hl, ctx, ph);
  const latin = kid(r, 'latin') || kid(r, 'ea') || kid(r, 'cs');
  if (latin && attr(latin, 'typeface')) o.font = attr(latin, 'typeface');
  return o;
}

function readParaProps(p, ctx, ph) {
  const o = {};
  if (!p) return o;
  if (p.hasAttribute('algn')) o.algn = attr(p, 'algn');
  if (p.hasAttribute('marL')) o.marL = num(attr(p, 'marL'));
  if (p.hasAttribute('indent')) o.indent = num(attr(p, 'indent'));
  const spc = (name) => {
    const s = kid(p, name);
    if (!s) return undefined;
    const pct = kid(s, 'spcPct'), pts = kid(s, 'spcPts');
    return pct ? { pct: num(attr(pct, 'val')) / 100000 } : pts ? { pt: num(attr(pts, 'val')) / 100 } : undefined;
  };
  const ln = spc('lnSpc'), bef = spc('spcBef'), aft = spc('spcAft');
  if (ln) o.lnSpc = ln;
  if (bef) o.spcBef = bef;
  if (aft) o.spcAft = aft;
  if (kid(p, 'buNone')) o.bu = { none: true };
  else if (kid(p, 'buChar')) o.bu = { char: attr(kid(p, 'buChar'), 'char') || '•' };
  else if (kid(p, 'buAutoNum')) o.bu = { auto: attr(kid(p, 'buAutoNum'), 'type') || 'arabicPeriod', start: num(attr(kid(p, 'buAutoNum'), 'startAt'), 1) };
  const buClr = kid(p, 'buClr');
  if (buClr) o.buColor = colorOf(buClr, ctx, ph);
  const buSz = kid(p, 'buSzPct');
  if (buSz) o.buSize = num(attr(buSz, 'val')) / 100000;
  const bf = kid(p, 'buFont');
  if (bf) o.buFont = attr(bf, 'typeface');
  const def = kid(p, 'defRPr');
  if (def) o.run = readRunProps(def, ctx, ph);
  return o;
}

// The props for each level (1-9) from a list-style element (lstStyle, titleStyle, ...).
function readLevels(lst, ctx, ph) {
  const out = [];
  for (let i = 1; i <= 9; i++) out[i] = readParaProps(kid(lst, `lvl${i}pPr`), ctx, ph);
  return out;
}

function mergePara(...list) {
  const o = { run: {} };
  for (const p of list) {
    if (!p) continue;
    for (const [k, v] of Object.entries(p)) {
      if (k === 'run') Object.assign(o.run, v);
      else if (v !== undefined) o[k] = v;
    }
  }
  return o;
}

function fontName(name, ctx) {
  if (!name) return ctx.fonts.minor;
  if (name.startsWith('+mj')) return ctx.fonts.major;
  if (name.startsWith('+mn')) return ctx.fonts.minor;
  return name;
}
function cssFont(run, px, ctx) {
  const face = fontName(run.font, ctx).replace(/"/g, '');
  return `${run.i ? 'italic ' : ''}${run.b ? 'bold ' : ''}${px.toFixed(2)}px "${face}", Calibri, Carlito, "Segoe UI", Arial, sans-serif`;
}

function setFont(g, rp, px, ctx) {
  g.font = cssFont(rp, px, ctx);
  if ('letterSpacing' in g) g.letterSpacing = rp.spc ? (rp.spc * px / ((rp.sz || 18) || 1) * (rp.sz ? 1 : 1)).toFixed(2) + 'px' : '0px';
}

function autoNum(type, n) {
  const roman = (v) => { let s = ''; for (const [a, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (v >= a) { s += r; v -= a; } return s; };
  const alpha = (v) => String.fromCharCode(96 + ((v - 1) % 26) + 1);
  let core = String(n);
  if (/^alphaL/.test(type)) core = alpha(n);
  else if (/^alphaU/.test(type)) core = alpha(n).toUpperCase();
  else if (/^romanL/.test(type)) core = roman(n);
  else if (/^romanU/.test(type)) core = roman(n).toUpperCase();
  if (/ParenBoth$/.test(type)) return `(${core})`;
  if (/ParenR$/.test(type)) return `${core})`;
  if (/Plain$/.test(type)) return core;
  return core + '.';
}

// Lay out and draw a text body inside box. styles: { levels (base), extra lists [...] }
function drawText(g, body, box, base, ctx, scale) {
  if (!body) return;
  const paras = kids(body, 'p');
  if (!paras.some((p) => (p.textContent || '').trim())) return;
  const bp = base.bodyPr;
  const ins = (k, d) => num(bp[k], d) * scale;
  const inner = { x: box.x + ins('lIns', 91440), y: box.y + ins('tIns', 45720), w: box.w - ins('lIns', 91440) - ins('rIns', 91440), h: box.h - ins('tIns', 45720) - ins('bIns', 45720) };
  const wrap = bp.wrap !== 'none';
  let fontScale = bp.fontScale || 1;
  const lnRed = bp.lnSpcReduction || 0;

  const layout = (fs) => {
    const lines = [];
    let autoCount = {};
    let totalH = 0;
    paras.forEach((p, pi) => {
      const own = readParaProps(kid(p, 'pPr'), ctx, base.ph);
      const lvl = Math.min(9, Math.max(1, num(attr(kid(p, 'pPr'), 'lvl'), 0) + 1));
      const pp = mergePara(...base.levels.map((L) => L && L[lvl]), own);
      const runs = [];
      for (const c of p.children) {
        if (c.localName === 'r' || c.localName === 'fld') {
          const rp = { ...pp.run, ...readRunProps(kid(c, 'rPr'), ctx, base.ph) };
          let t = (kid(c, 't') || {}).textContent || '';
          if (rp.cap === 'all') t = t.toUpperCase();
          runs.push({ text: t, rp });
        } else if (c.localName === 'br') runs.push({ br: true, rp: { ...pp.run, ...readRunProps(kid(c, 'rPr'), ctx, base.ph) } });
      }
      const endRp = { ...pp.run, ...readRunProps(kid(p, 'endParaRPr'), ctx, base.ph) };
      const sizePt = (rp) => (rp.sz || 18) * fs;
      const px = (pt) => pt * EMU_PT * scale;
      const marL = num(pp.marL) * scale, indent = num(pp.indent) * scale;
      const hasText = runs.some((r) => r.text && r.text.trim());
      let bullet = null;
      if (hasText && pp.bu && !pp.bu.none) {
        const key = lvl;
        if (pp.bu.auto) { autoCount[key] = (autoCount[key] || pp.bu.start - 1) + 1; bullet = autoNum(pp.bu.auto, autoCount[key]); }
        else bullet = pp.bu.char;
      } else if (!pp.bu || pp.bu.none) autoCount = {};
      // Break into words with their styles.
      const words = [];
      for (const r of runs) {
        if (r.br) { words.push({ br: true, rp: r.rp }); continue; }
        for (const part of r.text.split(/(\s+)/)) if (part) words.push({ text: part, rp: r.rp, space: /^\s+$/.test(part) });
      }
      const maxW = inner.w - marL;
      const plines = [];
      let cur = { items: [], w: 0, maxPt: 0 };
      const push = () => { plines.push(cur); cur = { items: [], w: 0, maxPt: 0 }; };
      for (const wd of words) {
        if (wd.br) { cur.maxPt = Math.max(cur.maxPt, sizePt(wd.rp)); push(); continue; }
        const pt = sizePt(wd.rp);
        setFont(g, wd.rp, px(pt), ctx);
        const ww = g.measureText(wd.text).width;
        if (wrap && !wd.space && cur.items.some((x) => !x.space) && cur.w + ww > maxW - (plines.length === 0 ? Math.max(0, indent) : 0) + 0.5) {
          while (cur.items.length && cur.items[cur.items.length - 1].space) cur.w -= cur.items.pop().w;
          push();
        }
        if (wd.space && !cur.items.length && plines.length) continue;
        // A single word wider than the box: break it by letters.
        if (wrap && !wd.space && ww > maxW && maxW > 0) {
          let chunk = '';
          for (const ch of wd.text) {
            const cw = g.measureText(chunk + ch).width;
            if (cw > maxW && chunk) { cur.items.push({ text: chunk, rp: wd.rp, w: g.measureText(chunk).width, pt }); cur.maxPt = Math.max(cur.maxPt, pt); push(); chunk = ch; }
            else chunk += ch;
          }
          if (chunk) { const cw = g.measureText(chunk).width; cur.items.push({ text: chunk, rp: wd.rp, w: cw, pt }); cur.w += cw; cur.maxPt = Math.max(cur.maxPt, pt); }
          continue;
        }
        cur.items.push({ text: wd.text, rp: wd.rp, w: ww, pt, space: wd.space });
        cur.w += ww;
        cur.maxPt = Math.max(cur.maxPt, pt);
      }
      if (!cur.maxPt) cur.maxPt = sizePt(endRp);
      push();
      const lnSpc = pp.lnSpc;
      const spB = pp.spcBef ? (pp.spcBef.pt != null ? px(pp.spcBef.pt) : px(sizePt(pp.run) * pp.spcBef.pct * 1.2)) : 0;
      const spA = pp.spcAft ? (pp.spcAft.pt != null ? px(pp.spcAft.pt) : px(sizePt(pp.run) * pp.spcAft.pct * 1.2)) : 0;
      if (pi > 0) totalH += spB;
      plines.forEach((ln, li) => {
        let lh = lnSpc && lnSpc.pt != null ? px(lnSpc.pt) : px(ln.maxPt) * 1.2 * ((lnSpc ? lnSpc.pct : 1) - lnRed);
        lh = Math.max(lh, px(ln.maxPt) * 0.6);
        lines.push({ ...ln, y: totalH, lh, asc: px(ln.maxPt) * 0.95, algn: pp.algn || 'l', marL, indent: li === 0 ? indent : 0, bullet: li === 0 ? bullet : null, pp, firstRp: (runs.find((r) => r.text) || { rp: pp.run }).rp, fs });
        totalH += lh;
      });
      totalH += spA;
    });
    return { lines, totalH };
  };

  let lay = layout(fontScale);
  // Shrink text that is set to fit its box but doesn't.
  if (bp.autofit && lay.totalH > inner.h) {
    for (let i = 0; i < 12 && lay.totalH > inner.h && fontScale > 0.3; i++) { fontScale *= 0.92; lay = layout(fontScale); }
  }
  const anchor = bp.anchor || 't';
  const offY = anchor === 'ctr' ? (inner.h - lay.totalH) / 2 : anchor === 'b' ? inner.h - lay.totalH : 0;
  g.textBaseline = 'alphabetic';
  for (const ln of lay.lines) {
    const content = ln.items.reduce((s, x) => s + x.w, 0) - (ln.items.length && ln.items[ln.items.length - 1].space ? ln.items[ln.items.length - 1].w : 0);
    let start = inner.x + ln.marL + (ln.bullet ? 0 : Math.max(0, ln.indent));
    if (ln.bullet && ln.indent >= 0) {
      g.font = cssFont(ln.firstRp, (ln.firstRp.sz || 18) * ln.fs * EMU_PT * scale, ctx);
      start += ln.indent + g.measureText(ln.bullet + '  ').width;
    }
    const avail = inner.w - (start - inner.x);
    let x = start;
    if (ln.algn === 'ctr') x = start + (avail - content) / 2;
    else if (ln.algn === 'r') x = start + avail - content;
    const baseY = inner.y + offY + ln.y + (ln.lh - ln.asc * 1.2 / 0.95 * 0.95) / 2 + ln.asc;
    if (ln.bullet) {
      const rp = { ...ln.firstRp, font: ln.pp.buFont && !/^\+/.test(ln.pp.buFont) && !/Wingdings|Symbol/i.test(ln.pp.buFont) ? ln.pp.buFont : ln.firstRp.font, b: false, i: false };
      const pt = (ln.firstRp.sz || 18) * ln.fs * (ln.pp.buSize || 1);
      g.font = cssFont(rp, pt * EMU_PT * scale, ctx);
      g.fillStyle = css(ln.pp.buColor || ln.firstRp.color || ctx.text);
      const ch = /Wingdings|Symbol/i.test(ln.pp.buFont || '') ? '•' : ln.bullet;
      g.fillText(ch, inner.x + ln.marL + ln.indent, baseY);
    }
    for (const it of ln.items) {
      if (it.rp.hl) { g.fillStyle = css(it.rp.hl); g.fillRect(x, baseY - ln.asc, it.w, ln.asc * 1.25); }
      if (!it.space) {
        setFont(g, it.rp, it.pt * EMU_PT * scale, ctx);
        g.fillStyle = css(it.rp.color || ctx.text);
        const shift = it.rp.baseline ? -it.rp.baseline * it.pt * EMU_PT * scale : 0;
        g.fillText(it.text, x, baseY + shift);
        if (it.rp.u) g.fillRect(x, baseY + it.pt * EMU_PT * scale * 0.1, it.w, Math.max(1, it.pt * EMU_PT * scale * 0.06));
      }
      x += it.w;
    }
  }
}

// ---------------------------------------------------------------- one deck
export async function openPptx(file) {
  const zip = await readZip(file);
  const pres = parseXml(await zip.text('ppt/presentation.xml'));
  if (!pres) throw Object.assign(new Error('That doesn’t look like a PowerPoint (.pptx) file. Old .ppt files need to be saved as .pptx first.'), { friendly: true });
  const presRels = await rels(zip, 'ppt/presentation.xml');
  const sz = kid(pres, 'sldSz');
  const cx = num(attr(sz, 'cx'), 12192000), cy = num(attr(sz, 'cy'), 6858000);
  const slides = kids(kid(pres, 'sldIdLst'), 'sldId').map((s) => presRels.get(rid(s, 'id'))).filter(Boolean).map((r) => r.path);
  const defaultLevels = (ctx) => readLevels(kid(pres, 'defaultTextStyle'), ctx, null);
  const cache = new Map();
  const images = new Map();
  const notes = [];

  async function loadPart(path) {
    if (cache.has(path)) return cache.get(path);
    const p = (async () => ({ root: parseXml(await zip.text(path)), rels: await rels(zip, path), path }))();
    cache.set(path, p);
    return p;
  }

  async function loadImage(path) {
    if (images.has(path)) return images.get(path);
    const ext = (path.split('.').pop() || '').toLowerCase();
    const type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp', tif: 'image/tiff', tiff: 'image/tiff' }[ext];
    let img = null;
    if (type) {
      const b = await zip.bytes(path);
      if (b) {
        try {
          const blob = new Blob([b], { type });
          if (type === 'image/svg+xml') {
            const url = URL.createObjectURL(blob);
            img = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = url; });
          } else img = await createImageBitmap(blob);
        } catch { img = null; }
      }
    }
    images.set(path, img);
    return img;
  }

  async function render(index, width = 1920) {
    const slide = await loadPart(slides[index]);
    if (!slide.root) throw new Error(`Slide ${index + 1} couldn’t be read.`);
    const layoutRel = relOfType(slide.rels, 'slideLayout');
    const layout = layoutRel ? await loadPart(layoutRel.path) : { root: null, rels: new Map() };
    const masterRel = relOfType(layout.rels, 'slideMaster');
    const master = masterRel ? await loadPart(masterRel.path) : { root: null, rels: new Map() };
    const themeRel = relOfType(master.rels, 'theme');
    const theme = themeRel ? (await loadPart(themeRel.path)).root : null;

    const scheme = {};
    for (const c of kid(deep(theme, 'themeElements'), 'clrScheme')?.children || []) {
      const v = c.children[0];
      if (v) scheme[c.localName] = v.localName === 'sysClr' ? (attr(v, 'lastClr') || '000000') : (attr(v, 'val') || '000000');
    }
    const clrMap = {};
    const cm = kid(master.root, 'clrMap');
    for (const a of cm ? cm.attributes : []) clrMap[a.name] = a.value;
    const override = deep(kid(slide.root, 'clrMapOvr'), 'overrideClrMapping') || deep(kid(layout.root, 'clrMapOvr'), 'overrideClrMapping');
    for (const a of override ? override.attributes : []) clrMap[a.name] = a.value;
    const fontScheme = deep(theme, 'fontScheme');
    const ctx = {
      scheme, clrMap,
      text: { rgb: hexToRgb(scheme[clrMap.tx1 || 'dk1'] || '000000'), a: 1 },
      fonts: { major: attr(kid(kid(fontScheme, 'majorFont'), 'latin'), 'typeface') || 'Calibri Light', minor: attr(kid(kid(fontScheme, 'minorFont'), 'latin'), 'typeface') || 'Calibri' },
    };
    const fillStyles = [...(deep(theme, 'fillStyleLst')?.children || [])];
    const bgStyles = deep(theme, 'bgFillStyleLst');
    const txStyles = kid(master.root, 'txStyles');
    const masterStyles = {
      title: readLevels(kid(txStyles, 'titleStyle'), ctx, null),
      body: readLevels(kid(txStyles, 'bodyStyle'), ctx, null),
      other: readLevels(kid(txStyles, 'otherStyle'), ctx, null),
    };
    const defLv = defaultLevels(ctx);

    const scale = width / cx;
    const W = width, H = Math.round(cy * scale);
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);

    // Background: slide, then layout, then master.
    let drewBg = false;
    for (const part of [slide, layout, master]) {
      const bg = kid(part.root, 'cSld', 'bg');
      if (!bg) continue;
      const bgPr = kid(bg, 'bgPr'), bgRef = kid(bg, 'bgRef');
      let fill = null;
      if (bgPr) fill = readFill(bgPr, ctx, null, part.rels);
      else if (bgRef) {
        const idx = num(attr(bgRef, 'idx'));
        const phc = readColor(bgRef.children[0], ctx, null);
        const styles = idx >= 1001 ? [...(bgStyles ? bgStyles.children : [])] : fillStyles;
        const st = styles[(idx >= 1001 ? idx - 1001 : idx - 1)];
        fill = st ? readFill({ children: [st] }, ctx, phc, part.rels) : (phc ? { kind: 'solid', color: phc } : null);
        if (!fill && phc) fill = { kind: 'solid', color: phc };
      }
      if (fill) {
        if (fill.kind === 'pic') await loadImage(fill.path);
        paint(g, fill, { x: 0, y: 0, w: W, h: H }, null, images);
        drewBg = true;
        break;
      }
    }
    if (!drewBg && scheme[clrMap.bg1 || 'lt1']) { g.fillStyle = '#' + scheme[clrMap.bg1 || 'lt1']; g.fillRect(0, 0, W, H); }

    // Find the layout/master shape a placeholder takes its place and style from.
    const phInfo = (sp) => {
      const ph = deep(kid(sp, 'nvSpPr') || kid(sp, 'nvPicPr') || kid(sp, 'nvGraphicFramePr') || sp, 'ph');
      return ph ? { type: attr(ph, 'type') || 'body', idx: attr(ph, 'idx') } : null;
    };
    const findPh = (root, info) => {
      if (!root || !info) return null;
      const all = [...root.getElementsByTagNameNS('*', 'sp')];
      const withPh = all.map((s) => ({ s, i: phInfo(s) })).filter((x) => x.i);
      let hit = info.idx != null ? withPh.find((x) => x.i.idx === info.idx) : null;
      if (!hit) {
        const t = TITLE.has(info.type) ? ['title', 'ctrTitle'] : [info.type];
        hit = withPh.find((x) => t.includes(x.i.type));
      }
      if (!hit && !TITLE.has(info.type) && ['body', 'subTitle', 'obj'].includes(info.type)) hit = withPh.find((x) => x.i.type === 'body');
      return hit ? hit.s : null;
    };

    const xfrmOf = (sp) => kid(kid(sp, 'spPr') || kid(sp, 'grpSpPr'), 'xfrm') || kid(sp, 'xfrm');
    const readXfrm = (x) => {
      if (!x || !kid(x, 'off')) return null;
      return {
        x: num(attr(kid(x, 'off'), 'x')), y: num(attr(kid(x, 'off'), 'y')),
        w: num(attr(kid(x, 'ext'), 'cx')), h: num(attr(kid(x, 'ext'), 'cy')),
        rot: num(attr(x, 'rot')) / 60000, flipH: attr(x, 'flipH') === '1', flipV: attr(x, 'flipV') === '1',
        chX: num(attr(kid(x, 'chOff'), 'x')), chY: num(attr(kid(x, 'chOff'), 'y')),
        chW: num(attr(kid(x, 'chExt'), 'cx')), chH: num(attr(kid(x, 'chExt'), 'cy')),
      };
    };

    const readBodyPr = (el) => {
      const o = {};
      if (!el) return o;
      for (const k of ['lIns', 'tIns', 'rIns', 'bIns', 'anchor', 'wrap']) if (el.hasAttribute(k)) o[k] = attr(el, k);
      const na = kid(el, 'normAutofit');
      if (na) { o.autofit = true; if (na.hasAttribute('fontScale')) o.fontScale = num(attr(na, 'fontScale')) / 100000; if (na.hasAttribute('lnSpcReduction')) o.lnSpcReduction = num(attr(na, 'lnSpcReduction')) / 100000; }
      if (kid(el, 'noAutofit')) { o.autofit = false; }
      return o;
    };

    async function drawShape(sp, part, map, isPh, chain) {
      const name = sp.localName;
      if (name === 'AlternateContent') {
        const pick = kid(sp, 'Fallback') || kid(sp, 'Choice');
        for (const c of pick ? pick.children : []) await drawShape(c, part, map, isPh, chain);
        return;
      }
      if (name === 'grpSp') {
        const x = readXfrm(xfrmOf(sp));
        let inner = map;
        if (x && x.chW && x.chH) {
          const box = map({ x: x.x, y: x.y, w: x.w, h: x.h });
          const sx = box.w / x.chW, sy = box.h / x.chH;
          inner = (r) => ({ x: box.x + (r.x - x.chX) * sx, y: box.y + (r.y - x.chY) * sy, w: r.w * sx, h: r.h * sy });
        }
        for (const c of sp.children) await drawShape(c, part, inner, isPh, chain);
        return;
      }
      if (!['sp', 'pic', 'cxnSp', 'graphicFrame'].includes(name)) return;
      const info = phInfo(sp);
      // Placeholders on the layout and master are only guides (like "Click to add title").
      if (info && part !== slide) return;
      const layoutPh = info ? findPh(layout.root, info) : null;
      const masterPh = info ? findPh(master.root, info) : null;
      const x = readXfrm(xfrmOf(sp)) || readXfrm(xfrmOf(layoutPh)) || readXfrm(xfrmOf(masterPh));
      if (!x) return;
      const box = map({ x: x.x, y: x.y, w: x.w, h: x.h });
      g.save();
      if (x.rot || x.flipH || x.flipV) {
        g.translate(box.x + box.w / 2, box.y + box.h / 2);
        if (x.rot) g.rotate(x.rot * Math.PI / 180);
        g.scale(x.flipH ? -1 : 1, x.flipV ? -1 : 1);
        g.translate(-(box.x + box.w / 2), -(box.y + box.h / 2));
      }
      try {
        if (name === 'pic') {
          if (deep(sp, 'videoFile') || deep(sp, 'audioFile') || deep(sp, 'media')) notes.push({ slide: index + 1, kind: 'video' });
          const blip = deep(kid(sp, 'blipFill'), 'blip');
          const r = blip && part.rels.get(rid(blip, 'embed'));
          if (r) {
            const img = await loadImage(r.path);
            if (img) {
              const geom = attr(deep(kid(sp, 'spPr'), 'prstGeom'), 'prst');
              if (geom && geom !== 'rect') { g.save(); g.clip(shapePath(geom, box)); drawImage(g, img, box, kid(kid(sp, 'blipFill'), 'srcRect')); g.restore(); }
              else drawImage(g, img, box, kid(kid(sp, 'blipFill'), 'srcRect'));
            }
          }
          return;
        }
        if (name === 'graphicFrame') {
          const tbl = deep(sp, 'tbl');
          if (tbl) { drawTable(tbl, box, part); return; }
          notes.push({ slide: index + 1, kind: 'chart' });
          return;
        }
        const spPr = kid(sp, 'spPr');
        const style = kid(sp, 'style');
        const fillRefEl = kid(style, 'fillRef'), lnRefEl = kid(style, 'lnRef'), fontRefEl = kid(style, 'fontRef');
        const refColor = (el) => el && readColor(el.children[0], ctx, null);
        let fill = readFill(spPr, ctx, refColor(fillRefEl), part.rels);
        if (!fill && info) fill = readFill(kid(layoutPh, 'spPr'), ctx, null, layout.rels) || readFill(kid(masterPh, 'spPr'), ctx, null, master.rels);
        if (!fill && fillRefEl && num(attr(fillRefEl, 'idx')) > 0) {
          const st = fillStyles[num(attr(fillRefEl, 'idx')) - 1];
          fill = st ? readFill({ children: [st] }, ctx, refColor(fillRefEl), part.rels) : null;
          if (!fill || fill.kind === 'pic') fill = refColor(fillRefEl) ? { kind: 'solid', color: refColor(fillRefEl) } : null;
        }
        const geomEl = kid(spPr, 'prstGeom');
        const geom = attr(geomEl, 'prst') || (name === 'cxnSp' ? 'line' : 'rect');
        const path = shapePath(geom, box, kid(spPr, 'custGeom'));
        if (fill && fill.kind === 'pic') await loadImage(fill.path);
        if (name !== 'cxnSp' && !/Connector|^line$/.test(geom)) paint(g, fill, box, path, images);
        // Outline
        const ln = kid(spPr, 'ln');
        let lnFill = ln ? readFill(ln, ctx, refColor(lnRefEl), null) : null;
        if (!lnFill && lnRefEl && num(attr(lnRefEl, 'idx')) > 0 && refColor(lnRefEl)) lnFill = { kind: 'solid', color: refColor(lnRefEl) };
        if (lnFill && lnFill.kind === 'solid') {
          const wEmu = ln && ln.hasAttribute('w') ? num(attr(ln, 'w')) : 12700;
          g.lineWidth = Math.max(1, wEmu * scale);
          g.strokeStyle = css(lnFill.color);
          g.stroke(path);
        }
        // Words
        const txBody = kid(sp, 'txBody');
        if (txBody) {
          const kind = info ? (TITLE.has(info.type) ? 'title' : ['body', 'subTitle', 'obj'].includes(info.type) || !info.type ? 'body' : 'other') : 'other';
          const baseLv = info ? masterStyles[kind] : defLv;
          const levels = [baseLv];
          if (!info) levels.unshift(masterStyles.other);
          if (masterPh) levels.push(readLevels(kid(kid(masterPh, 'txBody'), 'lstStyle'), ctx, null));
          if (layoutPh) levels.push(readLevels(kid(kid(layoutPh, 'txBody'), 'lstStyle'), ctx, null));
          const fc = refColor(fontRefEl);
          if (fc) levels.push(Array.from({ length: 10 }, () => ({ run: { color: fc } })));
          levels.push(readLevels(kid(txBody, 'lstStyle'), ctx, null));
          const bodyPr = { ...readBodyPr(kid(kid(masterPh, 'txBody'), 'bodyPr')), ...readBodyPr(kid(kid(layoutPh, 'txBody'), 'bodyPr')), ...readBodyPr(kid(txBody, 'bodyPr')) };
          if (!info && bodyPr.wrap === undefined) bodyPr.wrap = 'square';
          drawText(g, txBody, box, { levels, bodyPr, ph: null }, ctx, scale);
        }
      } finally { g.restore(); }
    }

    function drawTable(tbl, box, part) {
      const cols = kids(kid(tbl, 'tblGrid'), 'gridCol').map((c) => num(attr(c, 'w')) * scale);
      const tblPr = kid(tbl, 'tblPr');
      // Built-in table styles aren't stored in the file. Use the usual default look.
      const styled = !!kid(tblPr, 'tableStyleId') && ![...tbl.getElementsByTagNameNS('*', 'tcPr')].some((t) => kid(t, 'solidFill') || kid(t, 'gradFill'));
      const acc = hexToRgb(ctx.scheme.accent1 || '4472C4');
      const mix = (v) => ({ rgb: acc.map((x) => fromLin(1 - (1 - toLin(x)) * v)), a: 1 });
      let y = box.y;
      kids(tbl, 'tr').forEach((tr, ri) => {
        const head = styled && ri === 0 && attr(tblPr, 'firstRow') === '1';
        const rowFill = !styled ? null : head ? { kind: 'solid', color: { rgb: acc, a: 1 } } : { kind: 'solid', color: mix(attr(tblPr, 'bandRow') === '1' && ri % 2 === 1 ? 0.4 : 0.2) };
        const h = num(attr(tr, 'h')) * scale;
        let x = box.x;
        kids(tr, 'tc').forEach((tc, ci) => {
          const w = cols[ci] || 0;
          const cell = { x, y, w, h };
          const fill = readFill(kid(tc, 'tcPr'), ctx, null, part.rels) || rowFill;
          paint(g, fill, cell, null, images);
          g.strokeStyle = styled ? '#fff' : 'rgba(0,0,0,.35)'; g.lineWidth = Math.max(1, 12700 * scale); g.strokeRect(x, y, w, h);
          const levels = [defLv, masterStyles.other];
          if (head) levels.push(Array.from({ length: 10 }, () => ({ run: { b: true, color: { rgb: [255, 255, 255], a: 1 } } })));
          drawText(g, kid(tc, 'txBody'), cell, { levels, bodyPr: { anchor: attr(kid(tc, 'tcPr'), 'anchor') || 't' }, ph: null }, ctx, scale);
          x += w;
        });
        y += h;
      });
    }

    const ident = (r) => ({ x: r.x * scale, y: r.y * scale, w: r.w * scale, h: r.h * scale });
    const showMaster = (el) => attr(kid(el, 'cSld') ? el : null, 'showMasterSp') !== '0';
    if (showMaster(slide.root) && showMaster(layout.root)) {
      for (const c of kid(master.root, 'cSld', 'spTree')?.children || []) await drawShape(c, master, ident);
    }
    if (showMaster(slide.root)) for (const c of kid(layout.root, 'cSld', 'spTree')?.children || []) await drawShape(c, layout, ident);
    for (const c of kid(slide.root, 'cSld', 'spTree')?.children || []) await drawShape(c, slide, ident);

    if (kid(slide.root, 'timing') && deep(kid(slide.root, 'timing'), 'par')) notes.push({ slide: index + 1, kind: 'anim' });
    const hidden = attr(slide.root, 'show') === '0';
    const blob = canvas.convertToBlob ? await canvas.convertToBlob({ type: 'image/webp', quality: 0.92 }) : await new Promise((res) => canvas.toBlob(res, 'image/webp', 0.92));
    return { blob, hidden, width: W, height: H };
  }

  return { count: slides.length, render, notes, ratio: cx / cy };
}
