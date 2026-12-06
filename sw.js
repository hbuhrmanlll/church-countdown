// Jericho's update keeper. It keeps whole versions of Jericho saved on this computer
// and always opens the one you picked. A new version is only used after someone presses
// Update now (or Use this version) in Settings → Updates. Nothing changes by itself.
//
// This file has no app version in it on purpose. Browsers re-download this file on their
// own, so it must stay the same from release to release. Change it only to fix the keeper.
const ENGINE = 1;
const PREFIX = 'jericho-v-';       // one saved copy per version: jericho-v-2.14.0
const META = 'jericho-meta';       // which version is in use, plus data snapshots
const PIN = 'meta/pinned';
const DONE = 'meta/complete';      // marks a saved copy as whole
const KEEP = 4;                    // versions kept on this computer, including the one in use
const ONLINE = 'https://raw.githubusercontent.com/hbuhrmanlll/church-countdown/';
const TYPES = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', webmanifest: 'application/manifest+json',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2', ttf: 'font/ttf', webm: 'video/webm', mp4: 'video/mp4',
};
const okVersion = (v) => typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v);
const scoped = (path) => new URL(path, self.registration.scope).href;
const cmp = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let j = 0; j < 3; j++) if (x[j] !== y[j]) return x[j] - y[j];
  return 0;
};

let pinned = null; // memory copy of the version in use

async function getPinned() {
  if (pinned) return pinned;
  const r = await (await caches.open(META)).match(PIN);
  const v = r ? (await r.json()).version : null;
  pinned = okVersion(v) ? v : null;
  return pinned;
}

async function setPinned(v) {
  await (await caches.open(META)).put(PIN, new Response(JSON.stringify({ version: v, at: Date.now() }), { headers: { 'Content-Type': 'application/json' } }));
  pinned = v;
}

async function savedVersions() {
  const out = [];
  for (const k of await caches.keys()) {
    if (!k.startsWith(PREFIX)) continue;
    const c = await caches.open(k);
    const d = await c.match(DONE);
    if (d) out.push({ version: k.slice(PREFIX.length), ...(await d.json()) });
  }
  return out.sort((a, b) => cmp(b.version, a.version));
}

// Download every file of one version, check it's really that version, then save it all at once.
// from 'live' = this website (always the newest). from 'online' = the saved copy of that version on GitHub.
async function download(version, from, progress) {
  const base = from === 'online' ? ONLINE + 'v' + version + '/' : self.registration.scope;
  const get = async (path) => {
    const url = new URL(path, base).href + (from === 'live' ? (path.includes('?') ? '&' : '?') + 'live=1&t=' + Date.now() : '');
    const res = await fetch(url, { cache: 'no-store', mode: 'cors', credentials: 'omit' });
    if (!res.ok) throw new Error('missing ' + path);
    return res;
  };
  const vj = await (await get('version.json')).json();
  if (vj.version !== version) throw new Error(from === 'live' ? 'moved' : 'notfound');
  const files = Array.isArray(vj.files) ? vj.files.filter((f) => typeof f === 'string' && /^[\w./-]+$/.test(f) && !f.includes('..')) : [];
  if (!files.includes('index.html')) throw new Error('nolist');
  const got = [];
  let n = 0;
  // A few at a time, so a church laptop on slow Wi-Fi isn't swamped.
  const queue = files.slice();
  const worker = async () => {
    while (queue.length) {
      const f = queue.shift();
      const res = await get(f);
      const ext = (f.split('.').pop() || '').toLowerCase();
      const body = await res.blob();
      got.push([f, new Response(body, { headers: { 'Content-Type': TYPES[ext] || res.headers.get('Content-Type') || 'application/octet-stream' } })]);
      progress(++n, files.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  // The page must point at this version's files, or the website was changing mid-download.
  const page = await got.find(([f]) => f === 'index.html')[1].clone().text();
  if (!page.includes('?v=' + version + '"')) throw new Error('moved');
  const home = got.find(([f]) => f === 'index.html')[1].clone();
  const c = await caches.open(PREFIX + version);
  for (const [f, res] of got) await c.put(scoped(f), res);
  await c.put(scoped('./'), home);
  await c.put(DONE, new Response(JSON.stringify({ savedAt: Date.now(), from }), { headers: { 'Content-Type': 'application/json' } }));
}

// Keep the version in use plus the newest few others. Older copies are removed to save space.
async function prune() {
  const cur = await getPinned();
  const list = await savedVersions();
  const others = list.filter((x) => x.version !== cur);
  for (const x of others.slice(KEEP - 1)) await caches.delete(PREFIX + x.version);
  // Half-finished downloads.
  for (const k of await caches.keys()) {
    if (k.startsWith(PREFIX) && !list.some((x) => PREFIX + x.version === k)) await caches.delete(k);
  }
}

// First time on this computer (or moving over from the old keeper): save the version on the website now.
let saving = null;
function firstSave() {
  saving = saving || firstSaveNow().finally(() => { saving = null; });
  return saving;
}
async function firstSaveNow() {
  if (await getPinned()) return;
  const r = await fetch(scoped('version.json') + '?live=1&t=' + Date.now(), { cache: 'no-store' });
  const v = (await r.json()).version;
  if (!okVersion(v)) throw new Error('bad version');
  await download(v, 'live', () => {});
  await setPinned(v);
}

self.addEventListener('install', (e) => {
  // Best effort. If the internet is down, Jericho works like a normal website until it can save a copy.
  e.waitUntil(firstSave().catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('kairos-')).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  // Update checks always ask the website.
  if (url.searchParams.has('live')) return;
  e.respondWith(serve(req, url));
});

async function serve(req, url) {
  const cur = await getPinned();
  if (!cur) {
    // Nothing saved yet: use the website, and try to save a copy for next time.
    firstSave().catch(() => {});
    return fetch(req);
  }
  // A window still running an older version asks for its own files (?v=2.14.0). Give it those if we have them.
  const asked = url.searchParams.get('v');
  const want = okVersion(asked) && asked !== cur && (await caches.has(PREFIX + asked)) ? asked : cur;
  const c = await caches.open(PREFIX + want);
  const hit = await c.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await c.match(scoped('./')) : null);
  if (hit) return hit;
  // Not part of the saved copy (it should be, but just in case): try the website.
  try { return await fetch(req); } catch { return Response.error(); }
}

// Messages from the Jericho page (Settings → Updates).
self.addEventListener('message', (e) => {
  const port = e.ports[0];
  const msg = e.data || {};
  const reply = (x) => { try { port?.postMessage(x); } catch { /* page closed */ } };
  const run = async () => {
    if (msg.type === 'status') {
      return { engine: ENGINE, pinned: await getPinned(), saved: await savedVersions() };
    }
    if (msg.type === 'get' && okVersion(msg.version)) {
      if (!(await caches.open(PREFIX + msg.version).then((c) => c.match(DONE)))) {
        await download(msg.version, msg.from === 'online' ? 'online' : 'live', (n, of) => reply({ type: 'progress', n, of }));
      }
      return { ok: true };
    }
    if (msg.type === 'use' && okVersion(msg.version)) {
      const c = await caches.open(PREFIX + msg.version);
      if (!(await c.match(DONE))) throw new Error('not saved');
      await setPinned(msg.version);
      await prune();
      return { ok: true };
    }
    if (msg.type === 'save-first') { await firstSave(); return { ok: true, pinned: await getPinned() }; }
    throw new Error('unknown');
  };
  const job = run().then((x) => reply({ type: 'done', ...x }), (err) => reply({ type: 'error', error: String(err?.message || err) }));
  e.waitUntil?.(job);
});
