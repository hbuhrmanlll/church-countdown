// Keeps Jericho working when the internet drops.
// Online: always grab the newest files (and keep a copy).
// Offline: use the saved copy, so the church screen never goes blank.
const VERSION = '2.11.0';
const CACHE = 'kairos-' + VERSION;
const FILES = [
    './',
    'assets/apple-touch-icon.png',
    'assets/studio-logo.png',
    'assets/studio-logo-anim.webm',
    'assets/icon-192.png',
    'assets/icon-512.png',
    'assets/icon-maskable-512.png',
    'assets/icon.svg',
    'css/app.css',
    'css/fonts.css',
    'fonts/bebas-neue-latin-400-normal.woff2',
    'fonts/cormorant-garamond-latin-500-normal.woff2',
    'fonts/cormorant-garamond-latin-700-normal.woff2',
    'fonts/dm-serif-display-latin-400-normal.woff2',
    'fonts/figtree-latin-wght-normal.woff2',
    'fonts/fraunces-latin-wght-normal.woff2',
    'fonts/great-vibes-latin-400-normal.woff2',
    'fonts/montserrat-latin-wght-normal.woff2',
    'fonts/oswald-latin-wght-normal.woff2',
    'fonts/outfit-latin-wght-normal.woff2',
    'fonts/playfair-display-latin-400-normal.woff2',
    'fonts/playfair-display-latin-700-normal.woff2',
    'fonts/space-grotesk-latin-wght-normal.woff2',
    'index.html',
    'js/config.js',
    'js/bible.js',
    'js/editor.js',
    'js/findsong.js',
    'js/help.js',
  'js/helpdocs.js',
    'js/live.js',
    'js/lowerthird.js',
    'js/media.js',
    'js/mediaui.js',
    'js/pdfslides.js',
    'js/pptx.js',
    'js/main.js',
    'js/present.js',
    'js/render.js',
    'js/richtext.js',
    'js/scenes.js',
    'js/slideimport.js',
    'js/songlog.js',
    'js/songparts.js',
    'js/schedules.js',
    'js/sunday.js',
    'js/stagescreen.js',
    'js/templates.js',
    'js/ui.js',
    'js/vendor/pdfjs/pdf.min.mjs',
    'js/vendor/pdfjs/pdf.worker.min.mjs',
    'js/vendor/qrcode.js',
    'js/zip.js',
    'manifest.webmanifest',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('kairos-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  // The update check must always ask the server.
  if (url.pathname.endsWith('/version.json')) return;
  e.respondWith(fromNetwork(req).catch(() => fromCache(req)));
});

function fromNetwork(req) {
  return new Promise((resolve, reject) => {
    // A slow church network counts as offline after a few seconds.
    const timer = setTimeout(() => reject(new Error('slow')), 4000);
    fetch(req, { cache: 'no-cache' }).then((res) => {
      clearTimeout(timer);
      if (!res.ok) { reject(new Error('bad')); return; }
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      resolve(res);
    }, (err) => { clearTimeout(timer); reject(err); });
  });
}

async function fromCache(req) {
  const hit = await caches.match(req, { ignoreSearch: true });
  if (hit) return hit;
  if (req.mode === 'navigate') {
    const page = await caches.match('./');
    if (page) return page;
  }
  return Response.error();
}
