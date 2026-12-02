// Shared pieces for Worship mode: the lyric screen, lyric splitting, and the
// saved service plan. Used by the control screen and the projector window.
import { SceneRunner } from './scenes.js';
import { FONTS, PALETTES, SCENE_LIST, ANIMS, animFrames, cleanBg } from './config.js';

export const CHANNEL = 'kairos-live';
const PLAN_KEY = 'kairos.service.v1';
export const PLAN_LIMITS = { items: 60, title: 80, text: 6000 };

const el = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };

// ---------------------------------------------------------------- lyric splitting
// A blank line starts a new slide. Long verses are cut into pieces of up to
// `maxLines` lines. A line like "Chorus" or "[Verse 2]" becomes the slide's label.
const LABEL = /^\[?\s*(verse|chorus|refrain|bridge|pre[- ]?chorus|tag|intro|outro|ending|interlude|vamp)\b[^\]]{0,12}\]?\s*:?$/i;

export function splitSlides(text, maxLines = 4) {
  const out = [];
  const blocks = String(text || '').replace(/\r/g, '').split(/\n\s*\n/);
  let label = '';
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    if (LABEL.test(lines[0])) { label = lines.shift().replace(/[[\]:]/g, '').trim(); }
    if (!lines.length) continue;
    // Split evenly, so 6 lines become 3 + 3 instead of 4 + 2.
    const parts = Math.ceil(lines.length / maxLines);
    const per = Math.ceil(lines.length / parts);
    for (let i = 0; i < lines.length; i += per) out.push({ label, text: lines.slice(i, i + per).join('\n') });
    label = '';
  }
  return out;
}

export function slidesFor(item) {
  if (!item) return [];
  return splitSlides(item.text, item.type === 'song' ? 4 : 99);
}

// ---------------------------------------------------------------- saved plan
export function defaultLook() {
  const p = PALETTES.find((x) => x.id === 'midnight');
  return { scene: 'aurora', palette: p.id, base: p.base, c1: p.c1, c2: p.c2, c3: p.c3, speed: 0.6, amount: 50, dim: 35, build: false, clear: false, font: 'outfit', upper: false, anim: 'fade' };
}

let idn = 0;
export const itemId = () => 'i' + Date.now().toString(36) + (idn++).toString(36);

export function samplePlan() {
  return {
    v: 1,
    items: [
      { id: itemId(), type: 'text', title: 'Welcome', text: 'Welcome!\nWe are glad you are here.' },
      {
        id: itemId(), type: 'song', title: 'Amazing Grace (public domain)',
        text: 'Verse 1\nAmazing grace! How sweet the sound\nThat saved a wretch like me!\nI once was lost, but now am found;\nWas blind, but now I see.\n\nVerse 2\n’Twas grace that taught my heart to fear,\nAnd grace my fears relieved;\nHow precious did that grace appear\nThe hour I first believed.',
      },
    ],
    look: defaultLook(),
  };
}

const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '').slice(0, max) : '');
const hex = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d);
const num = (v, d, a, b) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d);

// Clean anything read from storage or a backup file.
export function cleanPlan(input) {
  const d = defaultLook();
  const c = input && typeof input === 'object' ? input : {};
  const items = Array.isArray(c.items) ? c.items : [];
  const look = c.look && typeof c.look === 'object' ? c.look : {};
  return {
    v: 1,
    items: items.slice(0, PLAN_LIMITS.items).filter((x) => x && typeof x === 'object').map((x) => ({
      id: typeof x.id === 'string' && /^[a-z0-9]{1,24}$/i.test(x.id) ? x.id : itemId(),
      type: x.type === 'song' ? 'song' : 'text',
      title: str(x.title, PLAN_LIMITS.title),
      text: str(x.text, PLAN_LIMITS.text),
      bg: cleanBg(x.bg),
    })),
    look: {
      scene: SCENE_LIST.some((s) => s.id === look.scene) ? look.scene : d.scene,
      palette: typeof look.palette === 'string' && /^[a-z]{1,16}$/.test(look.palette) ? look.palette : 'custom',
      base: hex(look.base, d.base), c1: hex(look.c1, d.c1), c2: hex(look.c2, d.c2), c3: hex(look.c3, d.c3),
      speed: num(look.speed, d.speed, 0.2, 3),
      amount: num(look.amount, d.amount, 0, 100),
      dim: num(look.dim, d.dim, 0, 85),
      build: false,
      clear: look.clear === true,
      font: Object.keys(FONTS).includes(look.font) ? look.font : d.font,
      upper: look.upper === true,
      anim: ANIMS.some((a) => a.id === look.anim) ? look.anim : d.anim,
    },
  };
}

// The look for one item: the plan's look, with the item's own background if it has one.
export function lookFor(plan, item) {
  return item && item.bg ? { ...plan.look, ...item.bg } : plan.look;
}

export function loadPlan() {
  try {
    const raw = localStorage.getItem(PLAN_KEY);
    if (raw && raw.length < 600000) return cleanPlan(JSON.parse(raw));
  } catch { /* fall through */ }
  return samplePlan();
}

export function savePlan(plan) {
  try { localStorage.setItem(PLAN_KEY, JSON.stringify(plan)); return true; } catch { return false; }
}

// ---------------------------------------------------------------- the lyric screen
// `animate` false = draw the background once (small monitors save power).
export class LiveView {
  constructor(root, { animate = true } = {}) {
    this.root = root;
    this.animate = animate;
    root.classList.add('lv');
    this.canvas = el('canvas', 'lv-bg');
    this.canvas.setAttribute('aria-hidden', 'true');
    this.dim = el('div', 'lv-dim');
    this.textA = el('div', 'lv-text');
    this.textB = el('div', 'lv-text');
    this.black = el('div', 'lv-black');
    root.append(this.canvas, this.dim, this.textA, this.textB, this.black);
    this.cur = this.textA;
    this.scene = new SceneRunner(this.canvas);
    this.shown = null;
    this.ro = new ResizeObserver(() => this.fit(this.cur));
    this.ro.observe(root);
  }

  setLook(look) {
    const prev = this.look;
    this.look = look;
    this.root.classList.toggle('clear-bg', !!look.clear);
    if (look.clear) this.scene.stop();
    const changed = prev && ['scene', 'base', 'c1', 'c2', 'c3'].some((k) => prev[k] !== look[k]);
    if (changed && this.animate && this.canvas.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // A soft dip, so a new background doesn't just pop in.
      this.canvas.animate([{ opacity: 1 }, { opacity: 0.1, offset: 0.4 }, { opacity: 1 }], { duration: 900, easing: 'ease-in-out' });
      clearTimeout(this.lookT);
      this.lookT = setTimeout(() => this.scene.set(this.look), 360);
    } else this.scene.set(look);
    if (!look.clear && this.animate) this.scene.start();
    this.dim.style.background = `rgba(0,0,0,${look.dim / 100})`;
    for (const t of [this.textA, this.textB]) {
      t.style.fontFamily = FONTS[look.font].css;
      t.style.textTransform = look.upper ? 'uppercase' : 'none';
    }
    this.fit(this.cur);
  }

  // state: { text, black, clear }
  show(state) {
    const text = state.clear ? '' : (state.text || '');
    this.root.classList.toggle('is-black', !!state.black);
    if (text === this.shown) return;
    this.shown = text;
    const next = this.cur === this.textA ? this.textB : this.textA;
    next.textContent = text;
    next.classList.add('on');
    this.cur.classList.remove('on');
    this.cur = next;
    this.fit(next);
    if (this.animate && text && next.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      next.animate(animFrames((this.look && this.look.anim) || 'fade', 'translate(-50%, -50%)'), { duration: 650, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
  }

  // Make the words as big as they can be while still fitting.
  fit(t) {
    if (!t || !t.textContent) return;
    const W = this.root.clientWidth, H = this.root.clientHeight;
    if (!W || !H) return;
    const fits = () => t.scrollHeight <= H * 0.86 && t.scrollWidth <= W * 0.9;
    // First try to keep each line whole. Only wrap lines if they would get too small.
    t.style.maxWidth = 'none';
    t.style.whiteSpace = 'pre';
    let size = H * 0.1;
    t.style.fontSize = size + 'px';
    for (let i = 0; i < 40 && !fits() && size > H * 0.05; i++) { size *= 0.94; t.style.fontSize = size + 'px'; }
    if (fits()) return;
    t.style.whiteSpace = 'pre-line';
    t.style.maxWidth = W * 0.9 + 'px';
    for (let i = 0; i < 30 && !fits(); i++) { size *= 0.92; t.style.fontSize = size + 'px'; }
  }

  stop() { this.scene.stop(); }
  start() { if (this.animate && this.look && !this.look.clear) this.scene.start(); }
}
