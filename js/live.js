// Shared pieces for Worship mode: the lyric screen, lyric splitting, and the
// saved service plan. Used by the control screen and the projector window.
import { SceneRunner } from './scenes.js?v=2.15.3';
import { mediaUrl } from './media.js?v=2.15.3';
import { FONTS, PALETTES, SCENE_LIST, ANIMS, animFrames, cleanBg, mediaId } from './config.js?v=2.15.3';
import { parseRef, refLabel } from './bible.js?v=2.15.3';

export const CHANNEL = 'kairos-live';
const PLAN_KEY = 'kairos.service.v1';
export const PLAN_LIMITS = { items: 60, title: 80, text: 6000 };

const el = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };

// ---------------------------------------------------------------- lyric splitting
// A blank line starts a new slide. Long verses are cut into pieces of up to
// `maxLines` lines. A line like "Chorus" or "[Verse 2]" becomes the slide's label.
const LABEL = /^\[?\s*(verse|chorus|refrain|bridge|pre[- ]?chorus|tag|intro|outro|ending|interlude|vamp)\b[^\]]{0,12}\]?\s*:?$/i;

export function splitSlides(text, maxLines = 4) {
  // Each slide remembers which lines of the original text it came from
  // (start and end), so a quick fix on one slide can be written back.
  const out = [];
  const all = String(text || '').replace(/\r/g, '').split('\n');
  const blocks = [];
  let cur = null;
  all.forEach((raw, n) => {
    if (!raw.trim()) { cur = null; return; }
    if (!cur) { cur = []; blocks.push(cur); }
    cur.push({ t: raw.trim(), n });
  });
  for (const lines of blocks) {
    let label = '';
    if (LABEL.test(lines[0].t)) label = lines.shift().t.replace(/[[\]:]/g, '').trim();
    if (!lines.length) continue;
    // Split evenly, so 6 lines become 3 + 3 instead of 4 + 2.
    const parts = Math.ceil(lines.length / maxLines);
    const per = Math.ceil(lines.length / parts);
    for (let i = 0; i < lines.length; i += per) {
      const part = lines.slice(i, i + per);
      out.push({ label, text: part.map((x) => x.t).join('\n'), start: part[0].n, end: part[part.length - 1].n });
    }
  }
  return out;
}

// Put new words in place of one slide's lines, keeping the rest of the text as it was.
export function replaceSlideText(text, slide, words) {
  const all = String(text || '').replace(/\r/g, '').split('\n');
  const lines = String(words || '').replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (!slide || !(slide.start >= 0) || slide.end >= all.length) return text;
  all.splice(slide.start, slide.end - slide.start + 1, ...lines);
  return all.join('\n');
}

// ---------------------------------------------------------------- song library
// Songs are typed in once and kept here. A service plan only points to them.
const LIB_KEY = 'kairos.library.v1';
export const LIB_LIMITS = { songs: 1000, title: 100, meta: 200, text: 8000, license: 20 };
let LIB = null;

export function cleanSong(x) {
  if (!x || typeof x !== 'object') return null;
  return {
    id: typeof x.id === 'string' && /^[a-z0-9]{1,24}$/i.test(x.id) ? x.id : itemId(),
    title: str(x.title, LIB_LIMITS.title),
    author: str(x.author, LIB_LIMITS.meta),
    artist: str(x.artist, LIB_LIMITS.meta),
    titleSlide: x.titleSlide !== false,
    bg: cleanBg(x.bg),
    copyright: str(x.copyright, LIB_LIMITS.meta),
    ccli: str(x.ccli, 20).replace(/[^0-9]/g, ''),
    text: str(x.text, LIB_LIMITS.text),
    split: x.split === 'manual' ? 'manual' : 'auto',
    lines: Math.round(num(x.lines, 2, 1, 8)),
  };
}

export function cleanLibrary(input) {
  const c = input && typeof input === 'object' ? input : {};
  const st = c.settings && typeof c.settings === 'object' ? c.settings : {};
  const seen = new Set();
  return {
    v: 1,
    songs: (Array.isArray(c.songs) ? c.songs : []).slice(0, LIB_LIMITS.songs).map(cleanSong).filter((x) => x && !seen.has(x.id) && seen.add(x.id)),
    settings: {
      license: str(st.license, LIB_LIMITS.license).replace(/[^0-9A-Za-z-]/g, ''),
      credits: ['first', 'last', 'off'].includes(st.credits) ? st.credits : 'first',
      lastBackup: num(st.lastBackup, 0, 0, 8.64e15),
      church: str(st.church, 80),
      logo: mediaId(st.logo),
      bibleKey: str(st.bibleKey, 100).replace(/[^A-Za-z0-9_-]/g, ''),
      bibleDefault: str(st.bibleDefault, 60),
      ytKey: str(st.ytKey, 100).replace(/[^A-Za-z0-9_-]/g, ''),
      bibleList: (Array.isArray(st.bibleList) ? st.bibleList : []).slice(0, 60).filter((b) => b && typeof b === 'object' && /^[\w-]{3,40}$/.test(b.id || ''))
        .map((b) => ({ id: b.id, abbr: str(b.abbr, 20), name: str(b.name, 100) })),
      v2: st.v2 === true,
    },
  };
}

export function library() {
  if (!LIB) {
    try {
      const raw = localStorage.getItem(LIB_KEY);
      LIB = cleanLibrary(raw && raw.length < 9000000 ? JSON.parse(raw) : null);
    } catch { LIB = cleanLibrary(null); }
    // Version 2: songs read best with 2 lines on each slide. Songs that still
    // use the old automatic 4 lines move to 2, one time only.
    if (!LIB.settings.v2) {
      for (const sg of LIB.songs) if (sg.split === 'auto' && sg.lines === 4) sg.lines = 2;
      LIB.settings.v2 = true;
      saveLibrary();
    }
  }
  return LIB;
}
export function setLibrary(lib) { LIB = cleanLibrary(lib); saveLibrary(); }
export function saveLibrary() {
  try { localStorage.setItem(LIB_KEY, JSON.stringify(library())); return true; } catch { return false; }
}
export function songById(id) { return library().songs.find((s) => s.id === id) || null; }
export function songFor(item) { return item && item.type === 'song' ? songById(item.songId) : null; }
export function itemTitle(item) {
  if (!item) return '';
  if (item.type === 'song') { const s = songFor(item); return s ? (s.title || 'Untitled song') : 'Song not in library'; }
  if (item.type === 'video') return item.title || 'Video';
  if (item.type === 'timer') return 'Timer & Announcements';
  if (item.type === 'verse') return item.title || refLabel(parseRef(item.ref)) || 'Bible verse';
  if (item.type === 'youtube') return item.title || 'YouTube video';
  if (item.type === 'deck') return item.title || 'Slides';
  return item.title || 'Untitled words';
}

// Pull the 11-letter video id out of any YouTube link (or a bare id).
export function youtubeId(raw) {
  const t = String(raw || '').trim();
  if (/^[\w-]{11}$/.test(t)) return t;
  let u;
  try { u = new URL(/^https?:/i.test(t) ? t : 'https://' + t); } catch { return ''; }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id = '';
  if (host === 'youtu.be') id = u.pathname.slice(1, 12);
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = u.searchParams.get('v') || (u.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/) || [])[1] || '';
  }
  return /^[\w-]{11}$/.test(id) ? id : '';
}

// Where in the video to start, from a link like ...?t=90 or &t=1m30s.
export function youtubeStart(raw) {
  try {
    const t = new URL(/^https?:/i.test(raw) ? raw : 'https://' + raw).searchParams.get('t') || '';
    const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
    return m ? (Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)) : 0;
  } catch { return 0; }
}

export const isVideoItem = (it) => !!it && (it.type === 'video' || it.type === 'youtube');

// The small credit line your CCLI license asks for.
export function creditFor(song, settings = library().settings) {
  if (!song || settings.credits === 'off') return '';
  const parts = [];
  parts.push([song.title, song.author].filter(Boolean).join(' · '));
  if (song.copyright) parts.push(/^(©|\(c\)|copyright)/i.test(song.copyright) ? song.copyright : '© ' + song.copyright);
  const nums = [song.ccli ? 'CCLI Song # ' + song.ccli : '', settings.license ? 'CCLI License # ' + settings.license : ''].filter(Boolean).join(' · ');
  if (nums) parts.push(nums);
  if (!song.author && !song.copyright && !nums) return '';
  return parts.filter(Boolean).join('\n');
}

// The first slide of every song: "Song: name" with "Artist: name" under it, smaller.
export function titleSlide(song) {
  const t = (song.title || '').trim();
  if (!t) return null;
  const a = (song.artist || '').trim();
  return { label: 'Title', text: 'Song: ' + t, sub: a ? 'Artist: ' + a : '', title: true };
}

export function songSlides(song) {
  if (!song) return [];
  const slides = splitSlides(song.text, song.split === 'manual' ? 999 : song.lines);
  const ts = song.titleSlide !== false ? titleSlide(song) : null;
  if (ts) slides.unshift(ts);
  const credit = creditFor(song);
  if (credit && slides.length) {
    const at = library().settings.credits === 'last' ? slides.length - 1 : 0;
    slides[at] = { ...slides[at], credit };
  }
  return slides;
}

// Bible verse slides: each slide is labeled with its reference, like "John 3:16",
// and carries a small credit line with the reference and version.
function verseSlides(item) {
  const r = parseRef(item.ref);
  const slides = splitSlides(item.text, 99);
  const base = r ? (r.code === 'PSA' ? 'Psalm' : r.name) + ' ' + r.ch : '';
  const credit = [r ? refLabel(r) : item.ref, item.ver ? '(' + item.ver + ')' : ''].filter(Boolean).join(' ') + (item.credit ? '\n' + item.credit : '');
  return slides.map((s) => {
    const n = /^(\d{1,3})\s/.exec(s.text);
    return { ...s, label: s.label || (base && n ? base + ':' + n[1] : 'Verse'), credit: credit.trim() };
  });
}

export function slidesFor(item) {
  if (!item) return [];
  if (item.type === 'song') return songSlides(songFor(item));
  if (item.type === 'timer') return [{ text: '', label: 'Timer & Announcements', timer: true }];
  if (item.type === 'verse') return verseSlides(item);
  if (isVideoItem(item)) return [{ text: '', label: item.type === 'youtube' ? 'YouTube' : 'Video', video: true }];
  if (item.type === 'deck') return item.pics.map((pic) => ({ text: '', label: 'Slide', pic }));
  return splitSlides(item.text, 99);
}

// Pull song details out of pasted text (for example from SongSelect), so only
// the words are left. Returns what it found.
export function parsePasted(raw) {
  const lines = String(raw || '').replace(/\r/g, '').split('\n');
  const found = { author: '', copyright: '', ccli: '', license: '', title: '' };
  const keep = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    let m;
    if ((m = /^CCLI\s*Song\s*(?:#|No\.?|Number)?\s*:?\s*(\d+)/i.exec(l))) {
      found.ccli = m[1];
      const nxt = (lines[i + 1] || '').trim();
      if (nxt && !/^(©|\(c\)|copyright|ccli|for use solely)/i.test(nxt)) { found.author = nxt.split(/\s*\|\s*/).join(', '); i++; }
      continue;
    }
    if ((m = /^CCLI\s*Licen[cs]e\s*(?:#|No\.?|Number)?\s*:?\s*([0-9A-Za-z-]+)/i.exec(l))) { found.license = m[1]; continue; }
    if (/^(©|\(c\)\s|copyright\b)/i.test(l)) { found.copyright = found.copyright ? found.copyright + '; ' + l : l; continue; }
    if (/^(for use solely with|note: reproduction|www\.ccli\.com|songselect)/i.test(l)) continue;
    keep.push(lines[i]);
  }
  // A single short first line followed by a blank line is usually the song name.
  while (keep.length && !keep[0].trim()) keep.shift();
  if (keep.length > 2 && keep[0].trim().length < 60 && !keep[1].trim() && !LABEL.test(keep[0].trim())) {
    found.title = keep.shift().trim();
  }
  while (keep.length && !keep[keep.length - 1].trim()) keep.pop();
  found.text = keep.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return found;
}

// ---------------------------------------------------------------- saved plan
export function defaultLook() {
  const p = PALETTES.find((x) => x.id === 'midnight');
  return { scene: 'aurora', palette: p.id, base: p.base, c1: p.c1, c2: p.c2, c3: p.c3, speed: 0.6, amount: 50, dim: 35, build: false, clear: false, font: 'outfit', upper: false, anim: 'fade' };
}

let idn = 0;
export const itemId = () => 'i' + Date.now().toString(36) + (idn++).toString(36);

export const timerItem = () => ({ id: itemId(), type: 'timer', title: '', text: '' });

export function samplePlan() {
  return {
    v: 2,
    items: [
      timerItem(),
      { id: itemId(), type: 'text', title: 'Welcome', text: 'Welcome!\nWe are glad you are here.' },
      {
        id: itemId(), type: 'song', title: 'Amazing Grace',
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
    v: 2,
    items: items.slice(0, PLAN_LIMITS.items).filter((x) => x && typeof x === 'object').map((x) => ({
      id: typeof x.id === 'string' && /^[a-z0-9]{1,24}$/i.test(x.id) ? x.id : itemId(),
      type: ['song', 'video', 'youtube', 'timer', 'verse', 'deck'].includes(x.type) ? x.type : 'text',
      pics: Array.isArray(x.pics) ? x.pics.slice(0, 400).map(mediaId).filter(Boolean) : [],
      ref: str(x.ref, 60),
      ver: str(x.ver, 60),
      verKey: str(x.verKey, 60),
      credit: str(x.credit, 300),
      per: Math.round(num(x.per, 1, 1, 4)),
      title: str(x.title, PLAN_LIMITS.title),
      text: str(x.text, PLAN_LIMITS.text),
      songId: typeof x.songId === 'string' && /^[a-z0-9]{1,24}$/i.test(x.songId) ? x.songId : '',
      bg: cleanBg(x.bg),
      media: mediaId(x.media),
      yt: typeof x.yt === 'string' && /^[\w-]{11}$/.test(x.yt) ? x.yt : '',
      start: num(x.start, 0, 0, 86400),
      loop: x.loop === true,
      // Videos: when one ends, go on to the next item by itself, unless this is turned on.
      stay: x.stay === true,
    })),
    // When the countdown hits zero, go on to the next item (like the first song) by itself.
    autoNext: c.autoNext !== false,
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
      media: mediaId(look.media),
      anim: ANIMS.some((a) => a.id === look.anim) ? look.anim : d.anim,
    },
  };
}

// The look for one item: the plan's look, with the item's own background if it has one.
export function lookFor(plan, item) {
  if (item && item.bg) return { ...plan.look, ...item.bg };
  const song = songFor(item);
  return song && song.bg ? { ...plan.look, ...song.bg } : plan.look;
}

// Older plans kept song words inside the plan. Move them into the library.
export function migratePlan(plan) {
  const lib = library();
  let changed = false;
  for (const it of plan.items) {
    if (it.type !== 'song' || (it.songId && songById(it.songId))) continue;
    if (!it.text && !it.title) continue;
    let song = lib.songs.find((s) => s.title === it.title && s.text === it.text);
    if (!song) {
      song = cleanSong({ title: it.title, text: it.text, author: it.title === 'Amazing Grace' ? 'John Newton' : '', copyright: it.title === 'Amazing Grace' ? 'Public domain' : '' });
      lib.songs.push(song);
    }
    it.songId = song.id;
    it.title = '';
    it.text = '';
    changed = true;
  }
  if (changed) saveLibrary();
  return changed;
}

export function loadPlan() {
  try {
    const raw = localStorage.getItem(PLAN_KEY);
    if (raw && raw.length < 600000) {
      const data = JSON.parse(raw);
      const plan = cleanPlan(data);
      // Version 2: the Timer & Announcements show is part of the Schedule. Add it at the top once.
      if (!(data && data.v >= 2) && !plan.items.some((x) => x.type === 'timer')) plan.items.unshift(timerItem());
      return plan;
    }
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
    this.credit = el('div', 'lv-credit');
    this.black = el('div', 'lv-black');
    this.logo = el('img', 'lv-logo');
    this.logo.alt = '';
    // Imported slides (PowerPoint or PDF pages) are pictures. Two layers so they cross-fade.
    this.picA = el('img', 'lv-pic');
    this.picB = el('img', 'lv-pic');
    this.picA.alt = ''; this.picB.alt = '';
    this.picCur = this.picA;
    this.picId = '';
    root.append(this.canvas, this.dim, this.textA, this.textB, this.picA, this.picB, this.credit, this.logo, this.black);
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

  // A picture (like the church logo) shown over the background when Logo is on.
  setLogo(url) {
    if (url) this.logo.src = url; else this.logo.removeAttribute('src');
    this.hasLogo = !!url;
    this.root.classList.toggle('logo-on', !!(this.logoOn && this.hasLogo));
  }

  async showPic(id) {
    if (id === this.picId) return;
    this.picId = id;
    if (!id) { this.picA.classList.remove('on'); this.picB.classList.remove('on'); return; }
    const url = await mediaUrl(id);
    if (this.picId !== id) return;
    const next = this.picCur === this.picA ? this.picB : this.picA;
    if (!url) { this.picCur.classList.remove('on'); return; }
    next.src = url;
    try { await next.decode(); } catch { /* show it anyway */ }
    if (this.picId !== id) return;
    next.classList.add('on');
    this.picCur.classList.remove('on');
    this.picCur = next;
  }

  // state: { text, sub, credit, black, clear, logo, pic }
  show(state) {
    this.logoOn = !!state.logo;
    this.root.classList.toggle('logo-on', !!(this.logoOn && this.hasLogo));
    const hide = state.clear || this.logoOn;
    this.showPic(hide ? '' : (state.pic || ''));
    const text = hide ? '' : (state.text || '');
    const sub = text && state.sub ? state.sub : '';
    this.root.classList.toggle('is-black', !!state.black);
    const credit = text && state.credit ? state.credit : '';
    if (this.credit.textContent !== credit) this.credit.textContent = credit;
    this.credit.classList.toggle('on', !!credit);
    this.credit.style.fontSize = Math.max(7, this.root.clientHeight * 0.021) + 'px';
    const key = text + '\u0000' + sub;
    if (key === this.shown) return;
    this.shown = key;
    const next = this.cur === this.textA ? this.textB : this.textA;
    next.textContent = text;
    if (sub) { const s = el('span', 'lv-sub'); s.textContent = sub; next.append(s); }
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
    // +1 because sizes round to whole pixels; without it, wrapped text could shrink to a tiny size.
    const fits = () => t.scrollHeight <= H * 0.86 + 1 && t.scrollWidth <= Math.floor(W * 0.9) + 1;
    // First try to keep each line whole. Only wrap lines if they would get too small.
    t.style.maxWidth = 'none';
    t.style.whiteSpace = 'pre';
    // Big and easy to read from the back row. Two lines start at 13% of the screen height.
    let size = H * 0.13;
    t.style.fontSize = size + 'px';
    for (let i = 0; i < 40 && !fits() && size > H * 0.075; i++) { size *= 0.94; t.style.fontSize = size + 'px'; }
    if (fits()) return;
    t.style.whiteSpace = 'pre-line';
    t.style.maxWidth = Math.floor(W * 0.9) + 'px';
    for (let i = 0; i < 30 && !fits(); i++) { size *= 0.92; t.style.fontSize = size + 'px'; }
  }

  stop() { this.scene.stop(); }
  start() { if (this.animate && this.look && !this.look.clear) this.scene.start(); }
}
