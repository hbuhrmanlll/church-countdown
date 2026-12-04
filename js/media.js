// Your own pictures and videos, saved on this computer (IndexedDB).
// Nothing is uploaded anywhere. Share links only carry the file's id, so
// another computer without the file falls back to a plain color background.

const DB_NAME = 'kairos-media';
const STORE = 'files';
export const MEDIA_LIMITS = { image: 40 * 1024 * 1024, video: 1500 * 1024 * 1024, count: 300, slides: 3000 };
export const GROUP_ID = /^[a-z0-9]{1,24}$/i;
export const MEDIA_ID = /^m[a-z0-9]{6,30}$/;

let dbP = null;
function db() {
  if (!dbP) {
    dbP = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('This browser cannot save pictures.')); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbP;
}

function tx(mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let out;
    Promise.resolve(fn(store)).then((v) => { out = v; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Not saved.'));
  }));
}

const reqP = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

const listeners = new Set();
export function onMediaChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const changed = () => listeners.forEach((fn) => { try { fn(); } catch { /* ignore */ } });

// Other tabs (the projector, the countdown maker) learn about new files too.
const bc = 'BroadcastChannel' in window ? new BroadcastChannel('kairos-media') : null;
if (bc) bc.onmessage = () => { metaCache = null; changed(); };

export function kindOf(type) {
  if (/^image\/(png|jpe?g|webp|gif|avif|bmp)$/.test(type)) return 'image';
  if (/^video\/(mp4|webm|ogg|quicktime)$/.test(type)) return 'video';
  return null;
}

// Add a picture or video file. Returns its id.
// `group` marks pictures made from an imported deck (PowerPoint or PDF). They stay
// out of the picture lists and are cleaned up when their deck leaves the Schedule.
export async function addMedia(file, { group = '' } = {}) {
  const kind = kindOf(file.type);
  if (!kind) throw Object.assign(new Error('Pick a picture (JPG, PNG, WebP, GIF) or a video (MP4 or WebM).'), { friendly: true });
  if (file.size > MEDIA_LIMITS[kind]) throw Object.assign(new Error(kind === 'image' ? 'That picture is too big (40 MB max).' : 'That video is too big (1.5 GB max).'), { friendly: true });
  group = GROUP_ID.test(group) ? group : '';
  const list = await listMedia({ all: true });
  if (group) {
    if (list.filter((m) => m.group).length >= MEDIA_LIMITS.slides) throw Object.assign(new Error('Jericho is holding too many imported slides. Remove an old deck from the Schedule first.'), { friendly: true });
  } else if (list.filter((m) => !m.group).length >= MEDIA_LIMITS.count) throw Object.assign(new Error(`You can keep up to ${MEDIA_LIMITS.count} pictures and videos. Delete some you no longer use.`), { friendly: true });
  try {
    const est = await navigator.storage?.estimate?.();
    if (est && est.quota && est.usage + file.size > est.quota * 0.95) throw Object.assign(new Error('This computer is out of room for saved files.'), { friendly: true });
  } catch (e) { if (e instanceof Error && /out of room/.test(e.message)) throw e; }
  navigator.storage?.persist?.().catch(() => {});
  const id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const name = String(file.name || (kind === 'image' ? 'Picture' : 'Video')).replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 80);
  await tx('readwrite', (s) => s.put({ id, kind, name, type: file.type, size: file.size, added: Date.now(), blob: file, ...(group ? { group } : {}) }));
  metaCache = null;
  bc?.postMessage('add');
  changed();
  return id;
}

let metaCache = null;
// Every saved file, newest first, without loading the files themselves.
// Imported deck slides are left out unless you ask for { all: true }.
export async function listMedia({ all = false } = {}) {
  if (!metaCache) {
    try {
      const recs = await tx('readonly', (s) => reqP(s.getAll()));
      metaCache = recs.map(({ id, kind, name, size, added, group }) => ({ id, kind, name, size, added, group: group || '' })).sort((a, b) => b.added - a.added);
    } catch { metaCache = []; }
  }
  return all ? metaCache : metaCache.filter((m) => !m.group);
}

// Delete every picture made for one imported deck.
export async function deleteGroup(group) {
  const gone = (await listMedia({ all: true })).filter((m) => m.group && m.group === group);
  if (!gone.length) return;
  await tx('readwrite', (s) => { for (const m of gone) s.delete(m.id); });
  for (const m of gone) { if (urls.has(m.id)) { URL.revokeObjectURL(urls.get(m.id)); urls.delete(m.id); } els.delete(m.id); }
  metaCache = null;
  bc?.postMessage('delete');
  changed();
}

// Delete imported deck slides whose deck isn't in `keep` (a Set of deck ids).
export async function cleanGroups(keep) {
  const gone = (await listMedia({ all: true })).filter((m) => m.group && !keep.has(m.group));
  if (!gone.length) return 0;
  await tx('readwrite', (s) => { for (const m of gone) s.delete(m.id); });
  for (const m of gone) { if (urls.has(m.id)) { URL.revokeObjectURL(urls.get(m.id)); urls.delete(m.id); } els.delete(m.id); }
  metaCache = null;
  bc?.postMessage('delete');
  changed();
  return gone.length;
}

export async function mediaInfo(id) {
  return (await listMedia({ all: true })).find((m) => m.id === id) || null;
}

const urls = new Map();
// A blob: URL for a saved file, or null if it's not on this computer.
export async function mediaUrl(id) {
  if (!MEDIA_ID.test(id || '')) return null;
  if (urls.has(id)) return urls.get(id);
  try {
    const rec = await tx('readonly', (s) => reqP(s.get(id)));
    if (!rec) return null;
    const u = URL.createObjectURL(rec.blob);
    urls.set(id, u);
    return u;
  } catch { return null; }
}

export async function deleteMedia(id) {
  await tx('readwrite', (s) => s.delete(id));
  if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); }
  els.delete(id);
  metaCache = null;
  bc?.postMessage('delete');
  changed();
}

// One shared, muted, looping element per file, used for backgrounds.
const els = new Map();
export function bgElement(id) {
  if (els.has(id)) return els.get(id);
  const entry = { el: null, kind: null, ready: false, missing: false, waiters: new Set() };
  els.set(id, entry);
  (async () => {
    const info = await mediaInfo(id);
    const url = info && await mediaUrl(id);
    if (!url) { entry.missing = true; entry.waiters.forEach((f) => f()); return; }
    entry.kind = info.kind;
    if (info.kind === 'image') {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => { entry.ready = true; entry.waiters.forEach((f) => f()); };
      img.src = url;
      entry.el = img;
    } else {
      const v = document.createElement('video');
      v.muted = true; v.loop = true; v.playsInline = true; v.autoplay = true; v.preload = 'auto';
      v.onloadeddata = () => { entry.ready = true; entry.waiters.forEach((f) => f()); };
      v.src = url;
      v.play().catch(() => {});
      entry.el = v;
    }
  })();
  return entry;
}

export function formatSize(n) {
  return n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n > 1e6 ? Math.round(n / 1e6) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
}

// ---------------------------------------------------------------- backup file support
// Every saved file with its bytes as a data: URL, for the backup file.
// `kinds` picks which ones (pictures are small, videos can be huge).
export async function exportMedia(kinds = ['image']) {
  const out = [];
  let all = [];
  try { all = await tx('readonly', (s) => reqP(s.getAll())); } catch { return out; }
  for (const r of all) {
    if (!kinds.includes(r.kind) || !(r.blob instanceof Blob)) continue;
    const data = await new Promise((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => resolve('');
      fr.readAsDataURL(r.blob);
    });
    if (data) out.push({ id: r.id, kind: r.kind, name: r.name, type: r.type, added: r.added, data, ...(r.group ? { group: r.group } : {}) });
  }
  return out;
}

// Put files from a backup back, keeping their ids so everything that uses them still works.
export async function importMedia(list) {
  let n = 0;
  if (!Array.isArray(list)) return n;
  const have = new Set((await listMedia({ all: true })).map((m) => m.id));
  for (const m of list.slice(0, MEDIA_LIMITS.count + MEDIA_LIMITS.slides)) {
    if (!m || !MEDIA_ID.test(m.id || '') || have.has(m.id) || typeof m.data !== 'string') continue;
    const match = /^data:([\w/+.-]+);base64,/.exec(m.data);
    const kind = match && kindOf(match[1]);
    if (!kind) continue;
    try {
      // Decode by hand: the page's safety rules don't let fetch() read data: links.
      const bin = atob(m.data.slice(match[0].length));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: match[1] });
      if (blob.size > MEDIA_LIMITS[kind]) continue;
      const name = String(m.name || '').slice(0, 80);
      const group = GROUP_ID.test(m.group || '') ? m.group : '';
      await tx('readwrite', (s) => s.put({ id: m.id, kind, name, type: match[1], size: blob.size, added: Number(m.added) || Date.now(), blob, ...(group ? { group } : {}) }));
      n++;
    } catch { /* skip a broken file */ }
  }
  metaCache = null;
  bc?.postMessage('add');
  changed();
  return n;
}
