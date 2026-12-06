// Updates you choose. Jericho keeps whole versions saved on this computer (see sw.js) and only
// moves to a new one when someone presses Update now. Settings → Updates also shows what changed,
// lets you turn the update reminder off, and lets you go back to an earlier version.
import { APP_VERSION } from './config.js?v=2.15.3';
import { h } from './ui.js?v=2.15.3';
import { markReloading } from './windows.js?v=2.15.3';

const NOTIFY = 'jericho.updates.notify';  // '0' = don't tell me about updates
const SEEN = 'jericho.updates.seen';      // last version the What's new note was shown for
const SKIP = 'jericho.updates.skip';      // a version you went back from: don't nag about it
const HUSH = 'jericho.updates.hush';      // (this visit) pressed Not now on the bar
const FIRST_KEEPABLE = '2.14.0';          // the first version that can be saved and gone back to
const META = 'jericho-meta';
// Ways to give, shown in About. Leave a handle empty to hide it.
export const SUPPORT = { cashapp: '', venmo: '' };
const SUPPORTED = 5;                      // older versions past this many newer ones may not be supported
// Where "Tell us why you went back" sends (confirmed by Harry 2026-12-06). Change it here only.
export const FEEDBACK_EMAIL = 'hb3games26@gmail.com';
const SNAP = 'meta/snap/';

const okV = (v) => typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v);
export const cmpV = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let j = 0; j < 3; j++) if (x[j] !== y[j]) return x[j] - y[j];
  return 0;
};
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* ignore */ } },
};
export const notifyOn = () => store.get(NOTIFY) !== '0';
const fmtDay = (d) => { try { return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(d.length === 10 ? d + 'T12:00' : d)); } catch { return String(d); } };
const fmtWhen = (t) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(t));
const isControl = () => !/^#(output|stage|lower|show=)/.test(location.hash);
const chan = 'BroadcastChannel' in window ? new BroadcastChannel('jericho-update') : null;

// ---------------------------------------------------------------- talking to the update keeper (sw.js)
const keeper = () => navigator.serviceWorker?.controller || null;
function ask(msg, onProgress) {
  const sw = keeper();
  if (!sw) return Promise.reject(new Error('nokeeper'));
  return new Promise((resolve, reject) => {
    const ch = new MessageChannel();
    const t = msg.type === 'status' ? setTimeout(() => reject(new Error('timeout')), 5000) : 0;
    ch.port1.onmessage = (e) => {
      const d = e.data || {};
      if (d.type === 'progress') { onProgress?.(d.n, d.of); return; }
      clearTimeout(t);
      if (d.type === 'error') reject(new Error(d.error)); else resolve(d);
    };
    sw.postMessage(msg, [ch.port2]);
  });
}
async function status() {
  try { return await ask({ type: 'status' }); } catch { return null; }
}

// What the website has now. ?live=1 tells the keeper to ask the website, not the saved copy.
async function fetchLive() {
  const get = async (f) => {
    const r = await fetch(f + '?live=1&t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('bad');
    return r.json();
  };
  const [v, log] = await Promise.all([get('version.json'), get('changelog.json').catch(() => [])]);
  if (!okV(v.version)) throw new Error('bad');
  return { latest: v.version, notes: typeof v.notes === 'string' ? v.notes : '', log: cleanLog(log) };
}
// The notes for the version you're using (saved with it, so this works without internet).
async function localLog() {
  try { const r = await fetch('changelog.json'); return cleanLog(await r.json()); } catch { return []; }
}
function cleanLog(log) {
  return (Array.isArray(log) ? log : []).filter((x) => x && okV(x.version)).map((x) => ({
    version: x.version, date: typeof x.date === 'string' ? x.date : '', title: typeof x.title === 'string' ? x.title.slice(0, 120) : '',
    notes: (Array.isArray(x.notes) ? x.notes : []).filter((n) => typeof n === 'string').map((n) => n.slice(0, 400)).slice(0, 12),
  })).sort((a, b) => cmpV(b.version, a.version));
}

// ---------------------------------------------------------------- copies of your songs and settings
// Before every switch, Jericho copies everything it keeps in this browser's storage (songs, Schedules,
// settings, the timer show, the song log). Pictures and videos are left alone: no version changes them.
const isData = (k) => /^(kairos|jericho)\./.test(k) && !k.startsWith('jericho.updates.');
async function snapshot(from, to) {
  const data = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (isData(k)) data[k] = localStorage.getItem(k); }
  const c = await caches.open(META);
  const at = Date.now();
  await c.put(SNAP + at, new Response(JSON.stringify({ at, from, to, data }), { headers: { 'Content-Type': 'application/json' } }));
  const old = (await listSnaps()).slice(6);
  for (const s of old) await c.delete(SNAP + s.at);
}
async function listSnaps() {
  if (!('caches' in window)) return [];
  const c = await caches.open(META);
  const out = [];
  for (const req of await c.keys()) {
    if (!new URL(req.url).pathname.includes(SNAP)) continue;
    try { out.push(await (await c.match(req)).json()); } catch { /* skip */ }
  }
  return out.sort((a, b) => b.at - a.at);
}
function putBack(snap) {
  const drop = [];
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (isData(k)) drop.push(k); }
  drop.forEach((k) => localStorage.removeItem(k));
  for (const [k, v] of Object.entries(snap.data || {})) if (isData(k) && typeof v === 'string') localStorage.setItem(k, v);
}

// Opens the person's own email app with a short note already started. Nothing is sent by Jericho.
export function feedbackLink(left, now = APP_VERSION) {
  const subject = `Jericho: why I went back from ${left || 'a newer version'} to ${now}`;
  const body = [
    'Why are you going back? What didn’t you like about the new version?', '', '', '',
    '---', `Version I went back to: ${now}`, `Version I left: ${left || 'not sure'}`,
    `Browser: ${navigator.userAgent.slice(0, 160)}`,
  ].join('\n');
  return `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
const tellUs = (left) => h('a', { class: 'btn small', href: feedbackLink(left), text: '✉ Tell us why you went back' });

// ---------------------------------------------------------------- switching versions
// from: 'live' = the website's newest version, 'online' = an older copy kept on GitHub, 'saved' = already on this computer.
async function switchTo(version, { from, restore, onProgress }) {
  if (from !== 'saved') await ask({ type: 'get', version, from }, onProgress);
  await snapshot(APP_VERSION, version);
  await ask({ type: 'use', version });
  if (restore) putBack(restore);
  if (cmpV(version, APP_VERSION) < 0) store.set(SKIP, APP_VERSION); else store.set(SKIP, null);
  try { sessionStorage.setItem('jericho.updates.switched', APP_VERSION); } catch { /* ignore */ }
  // The projector, stage, and livestream windows restart on the same version.
  try { chan?.postMessage('reload'); } catch { /* ignore */ }
  markReloading();
  setTimeout(() => location.reload(), 200);
}

const errText = (err) => {
  const m = String(err?.message || err);
  if (m === 'moved') return 'The new version is still being posted. Wait a few minutes and try again.';
  if (m === 'notfound' || m === 'nolist') return 'That version isn’t available to download.';
  if (m === 'nokeeper') return 'Jericho isn’t saved on this computer yet. Open it once with internet, then try again.';
  return 'It didn’t finish. Check the internet and try again. Nothing was changed.';
};

// ---------------------------------------------------------------- the Updates section
// Used in Settings → Updates on the Worship side, and in the Updates window from About.
export function updatesBody() {
  const root = h('div', { class: 'upd' });
  const st = { live: null, checking: false, busy: false, msg: '' };
  let info = null;
  let localNotes = [];
  let snaps = [];

  const render = () => {
    const kept = info?.saved || [];
    const pinned = info?.pinned;
    root.replaceChildren(
      h('div', { class: 'upd-now' },
        h('div', {}, h('b', { text: `You’re using Jericho ${APP_VERSION}` }),
          h('p', { class: 'hint', text: pinned ? 'It’s saved on this computer. Nothing changes until you press Update now.' : 'Jericho can’t save versions in this browser window, so you get the newest one when you refresh. Use Chrome or Edge, or install Jericho as an app.' })),
        h('button', { class: 'btn small', type: 'button', disabled: st.checking || st.busy, text: st.checking ? 'Checking…' : 'Check for updates', onclick: () => check() })),
      newPart(pinned),
      notifyPart(),
      section('What changed in each version', 'whats', historyPart()),
      section('Go back to an earlier version', 'back', backPart(kept, pinned)),
      section('How updates work', 'how', howPart()),
    );
  };

  // Remember which parts are open while this section re-draws.
  const openParts = new Set();
  const section = (title, key, ...kids) => {
    const d = h('details', { class: 'look upd-sec' }, h('summary', { text: title }), ...kids);
    d.open = openParts.has(key);
    d.addEventListener('toggle', () => { if (d.open) openParts.add(key); else openParts.delete(key); });
    return d;
  };

  const newPart = (pinned) => {
    if (st.busy) return h('div', { class: 'upd-card', role: 'status' }, h('b', { text: st.busy }), h('div', { class: 'upd-bar' }, h('span', { style: { width: (st.pct || 0) + '%' } })), h('p', { class: 'hint', text: 'Keep this window open. It takes a moment.' }));
    if (st.msg) return h('p', { class: 'upd-msg', role: 'status', text: st.msg });
    const L = st.live;
    if (!L) return h('p', { class: 'upd-msg', role: 'status' });
    if (cmpV(L.latest, APP_VERSION) <= 0) return h('p', { class: 'upd-msg', role: 'status', text: `✓ You have the newest version.` });
    const coming = L.log.filter((x) => cmpV(x.version, APP_VERSION) > 0 && cmpV(x.version, L.latest) <= 0);
    if (!coming.length) coming.push({ version: L.latest, date: '', title: '', notes: L.notes ? [L.notes] : [] });
    return h('div', { class: 'upd-card new' },
      h('b', { class: 'upd-tag', text: 'NEW VERSION' }),
      h('h3', { text: `Jericho ${L.latest} is ready` }),
      h('p', { class: 'hint', text: 'Here’s what will change:' }),
      ...coming.map((x) => entry(x, coming.length > 1)),
      h('p', { class: 'hint', text: 'Update when nothing important is on the screen. Your songs, Schedules, and pictures stay. The projector and stage windows restart too. If you don’t like it, you can go back.' }),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn small primary', type: 'button', disabled: !pinned, text: 'Update now', onclick: () => go(L.latest, 'live', `Downloading Jericho ${L.latest}…`) }),
        h('button', { class: 'btn small ghost', type: 'button', text: 'Not now', onclick: () => { st.live = null; hushBar(); render(); } })),
      pinned ? null : h('p', { class: 'hint', text: 'This browser window can’t save versions, so refresh the page to get the new version.' }));
  };

  const entry = (x, showVersion = true) => h('div', { class: 'upd-entry' },
    h('div', { class: 'upd-entry-head' },
      showVersion ? h('b', { text: x.version }) : null,
      x.title ? h('span', { text: x.title }) : null,
      x.date ? h('span', { class: 'hint', text: fmtDay(x.date) }) : null),
    h('ul', {}, ...x.notes.map((n) => h('li', { text: n }))));

  const notifyPart = () => {
    const input = h('input', { type: 'checkbox', role: 'switch' });
    input.checked = notifyOn();
    input.addEventListener('change', () => {
      store.set(NOTIFY, input.checked ? null : '0');
      if (!input.checked) document.querySelector('.update-bar')?.remove();
      render();
    });
    return h('div', { class: 'upd-notify' },
      h('label', { class: 'switch' }, h('span', { text: 'Tell me when an update is out' }), input),
      h('p', { class: 'hint', text: notifyOn()
        ? 'A small bar shows at the bottom when there’s a new version. It never updates by itself.'
        : 'Off. Jericho won’t check by itself. Press Check for updates when you want to look.' }));
  };

  const historyPart = () => {
    const list = localNotes.filter((x) => cmpV(x.version, APP_VERSION) <= 0);
    if (!list.length) return h('p', { class: 'hint', text: 'The list of changes isn’t available right now.' });
    // The newest few, so the list stays short. The rest are one click away.
    const shown = st.allHistory ? list : list.slice(0, 5);
    const more = list.length > shown.length
      ? h('button', { class: 'btn small ghost', type: 'button', text: `Show all ${list.length} versions`, onclick: () => { st.allHistory = true; render(); } })
      : null;
    return h('div', { class: 'upd-history' }, ...shown.map((x) => {
      const d = h('details', { class: 'upd-ver' },
        h('summary', {}, h('b', { text: x.version }), ' ', x.title || '', x.version === APP_VERSION ? h('span', { class: 'upd-you', text: 'YOU HAVE THIS' }) : null, x.date ? h('span', { class: 'hint', text: fmtDay(x.date) }) : null),
        h('ul', {}, ...x.notes.map((n) => h('li', { text: n }))));
      d.open = x.version === APP_VERSION;
      return d;
    }), more);
  };

  const backPart = (kept, pinned) => {
    if (!pinned) return h('p', { class: 'hint', text: 'Going back needs Jericho saved on this computer. Open Jericho in Chrome or Edge with internet once, then come back here.' });
    const others = kept.filter((x) => x.version !== APP_VERSION);
    const net = (st.live?.log || []).filter((x) => cmpV(x.version, FIRST_KEEPABLE) >= 0 && x.version !== APP_VERSION && !kept.some((k) => k.version === x.version));
    const allKnown = [...new Set([...(st.live?.log || []), ...localNotes].map((x) => x.version))];
    const tooOld = (v) => allKnown.filter((x) => cmpV(x, v) > 0).length >= SUPPORTED;
    const row = (version, note, from) => h('div', { class: 'upd-row' },
      h('div', {}, h('b', { text: `Jericho ${version}` }), h('span', { class: 'hint', text: note }),
        tooOld(version) ? h('span', { class: 'upd-old', text: 'OLDER: may not be supported' }) : null),
      h('button', { class: 'btn small', type: 'button', disabled: !!st.busy, text: cmpV(version, APP_VERSION) < 0 ? 'Go back to this' : 'Use this version', onclick: () => confirmSwitch(version, from) }));
    return h('div', {},
      h('p', { class: 'hint', text: 'If something in an update doesn’t work for you, go back to the version you had. Your songs, Schedules, and pictures stay. You can come forward again any time.' }),
      others.length
        ? h('div', { class: 'upd-list' }, h('p', { class: 'upd-label', text: 'Saved on this computer (works without internet)' }), ...others.map((x) => row(x.version, ` · saved ${fmtWhen(x.savedAt)}`, 'saved')))
        : h('p', { class: 'hint', text: 'No other versions are saved on this computer yet. After your next update, the version you have now is kept here.' }),
      net.length
        ? h('div', { class: 'upd-list' }, h('p', { class: 'upd-label', text: 'From the internet' }), ...net.map((x) => row(x.version, x.title ? ` · ${x.title}` : '', 'online')))
        : (st.live ? null : h('button', { class: 'btn small ghost', type: 'button', text: 'Look for older versions online', onclick: () => check(true) })),
      h('p', { class: 'hint', text: `Versions before ${FIRST_KEEPABLE} can’t be gone back to, because they don’t have this feature. Versions more than about ${SUPPORTED} versions old may not be supported anymore: if something stops working there, the fix will be in a newer version.` }),
      h('div', { class: 'upd-feedback' },
        h('p', { class: 'hint', text: 'Went back to an older version? Tell us why, and what you didn’t like. It opens your email with the versions filled in. Nothing is sent until you press Send.' }),
        tellUs(store.get(SKIP))),
      snapsPart());
  };

  const snapsPart = () => {
    if (!snaps.length) return null;
    return h('details', { class: 'upd-ver upd-snaps' },
      h('summary', { text: 'Copies of my songs and settings' }),
      h('p', { class: 'hint', text: 'Jericho copies your songs, Schedules, settings, and timer show right before every update or go back. Bring one back only if your songs or settings got mixed up. Anything you changed after that copy would be lost, so save a backup file first if you’re not sure.' }),
      ...snaps.map((s) => h('div', { class: 'upd-row' },
        h('div', {}, h('b', { text: fmtWhen(s.at) }), h('span', { class: 'hint', text: ` · before moving from ${s.from} to ${s.to}` })),
        h('button', { class: 'btn small ghost', type: 'button', text: 'Bring back', onclick: () => {
          if (!confirm(`Bring back your songs, Schedules, and settings from ${fmtWhen(s.at)}? Changes made after that will be lost.`)) return;
          putBack(s);
          markReloading();
          location.reload();
        } }))));
  };

  const howPart = () => h('ul', { class: 'upd-how' },
    h('li', { text: 'Jericho never updates by itself. A new version is only used after you press Update now.' }),
    h('li', { text: 'Each computer has its own version. Updating the church laptop doesn’t change anyone else’s.' }),
    h('li', { text: 'The version you’re using is saved on this computer, so it works without internet. The last few versions are kept too, so you can go back.' }),
    h('li', { text: 'Before every update, Jericho copies your songs and settings. Pictures and videos are never touched.' }),
    h('li', { text: 'If you go back, things you made with a newer feature may not show in the older version. They come back when you update again.' }),
    h('li', { text: 'Clearing your browser’s data, or a computer that’s almost out of space, can remove the saved versions. Then Jericho opens the newest version from the internet. Save a backup file now and then.' }),
    h('li', { text: 'A brand-new computer gets the newest version the first time it opens Jericho. Older versions can be picked from Go back to an earlier version.' }),
    h('li', { text: `Jericho is free and offered as is. Harry makes it in his spare time and does his best to answer questions and fix problems. Versions more than about ${SUPPORTED} versions old may not be supported anymore.` }));

  const confirmSwitch = async (version, from) => {
    const back = cmpV(version, APP_VERSION) < 0;
    const snap = snaps.find((s) => s.from === version);
    const box = h('input', { type: 'checkbox' });
    const dlg = h('dialog', { class: 'dlg upd-confirm' },
      h('div', { class: 'dlg-body' },
        h('h2', { text: back ? `Go back to Jericho ${version}?` : `Use Jericho ${version}?` }),
        h('p', { text: 'Your songs, Schedules, and pictures stay. Jericho restarts, and so do the projector and stage windows. Do this when nothing important is on the screen.' }),
        back ? h('p', { class: 'hint', text: `Jericho won’t remind you about ${APP_VERSION} again. A newer version than that still shows a reminder.` }) : null,
        snap ? h('label', { class: 'upd-check' }, box, h('span', { text: `Also bring back my songs, Schedules, and settings from ${fmtWhen(snap.at)}, right before I left ${version}. Anything changed since then would be lost.` })) : null,
        h('div', { class: 'dlg-actions' },
          h('button', { class: 'btn ghost', type: 'button', text: 'Cancel', onclick: () => dlg.close() }),
          h('button', { class: 'btn primary', type: 'button', text: back ? 'Go back' : 'Use this version', onclick: () => { dlg.close(); go(version, from, back ? `Going back to Jericho ${version}…` : `Getting Jericho ${version}…`, box.checked ? snap : null); } }))));
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
  };

  const go = async (version, from, label, restore) => {
    st.busy = label; st.pct = 0; st.msg = ''; render();
    try {
      await switchTo(version, { from, restore, onProgress: (n, of) => { st.pct = Math.round((n / of) * 100); const bar = root.querySelector('.upd-bar span'); if (bar) bar.style.width = st.pct + '%'; } });
    } catch (err) {
      st.busy = false; st.msg = errText(err); render();
    }
  };

  const check = async (quiet) => {
    st.checking = true; st.msg = ''; render();
    try { st.live = await fetchLive(); } catch { st.live = null; if (!quiet) st.msg = 'Couldn’t check right now. Check the internet and try again.'; }
    st.checking = false; render();
  };

  root.refresh = async (opts = {}) => {
    if (opts.open) openParts.add(opts.open);
    [info, localNotes, snaps] = await Promise.all([status(), localLog(), listSnaps().catch(() => [])]);
    render();
    if (opts.check) check();
  };
  render();
  return root;
}

// Settings → Updates (Worship side).
export function updatesPanel() {
  const body = updatesBody();
  const d = h('details', { class: 'look upd-panel' }, h('summary', { text: 'Updates' }), body);
  d.addEventListener('toggle', () => { if (d.open) body.refresh(); });
  d.openTo = (opts) => { d.open = true; body.refresh(opts); };
  return d;
}

// The Updates window (from About, the update bar, or anywhere else).
let win = null;
export function openUpdates(opts = {}) {
  if (!win) {
    const body = updatesBody();
    win = h('dialog', { class: 'dlg settings-dlg upd-dlg', 'aria-label': 'Updates' },
      h('div', { class: 'dlg-body' },
        h('div', { class: 'dlg-head' }, h('h2', { text: 'Updates' }), h('button', { class: 'btn ghost icon', type: 'button', 'aria-label': 'Close', text: '✕', onclick: () => win.close() })),
        body));
    win.body = body;
    win.addEventListener('click', (e) => { if (e.target === win) win.close(); });
    document.body.append(win);
  }
  document.querySelectorAll('dialog[open]').forEach((d) => { if (d !== win) d.close(); });
  win.showModal();
  win.body.refresh(opts);
}

// ---------------------------------------------------------------- the reminder bar and What's new
function hushBar() {
  try { sessionStorage.setItem(HUSH, '1'); } catch { /* ignore */ }
  document.querySelector('.update-bar')?.remove();
}

export function setupUpdates() {
  // Projector, stage, and livestream windows never show the bar. They restart when the main window switches versions.
  chan?.addEventListener('message', (e) => {
    if (e.data === 'reload' && !isControl()) location.reload();
  });
  // Ask the browser to keep the saved versions, even when space gets low.
  navigator.storage?.persist?.().catch(() => {});
  if (!isControl()) return;

  const check = async () => {
    if (!notifyOn() || !navigator.onLine || !isControl()) return;
    try { if (sessionStorage.getItem(HUSH) === '1') return; } catch { /* ignore */ }
    try {
      const L = await fetchLive();
      if (cmpV(L.latest, APP_VERSION) <= 0 || L.latest === store.get(SKIP) || !notifyOn()) return;
      if (document.querySelector('.update-bar')) return;
      const top = L.log.find((x) => x.version === L.latest);
      const bar = h('div', { class: 'update-bar', role: 'status' },
        h('div', { class: 'update-text' },
          h('b', { text: `Update available: Jericho ${L.latest}${top?.title ? ' · ' + top.title : ''}` }),
          h('span', { text: 'Nothing changes until you choose to update. See what’s new first.' })),
        h('button', { class: 'btn small primary', type: 'button', text: 'See what’s new', onclick: () => { bar.remove(); openUpdates({ check: true }); } }),
        h('button', { class: 'btn small ghost', type: 'button', text: 'Not now', onclick: hushBar }));
      document.body.append(bar);
    } catch { /* offline or blocked: try again later */ }
  };
  setTimeout(check, 5000);
  setInterval(check, 30 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });

  // Right after an update: show what changed, once.
  let seen = store.get(SEEN);
  // Moving over from a version before 2.14.0 (it didn't keep track): show what's new in this one.
  if (!seen && Object.keys(localStorage).some(isData)) seen = '2.13.2';
  store.set(SEEN, APP_VERSION);
  let switched = null;
  try { switched = sessionStorage.getItem('jericho.updates.switched'); sessionStorage.removeItem('jericho.updates.switched'); } catch { /* ignore */ }
  if (!seen || !okV(seen) || seen === APP_VERSION) return;
  const whenReady = (fn) => {
    const s = document.getElementById('splash');
    if (!s || s.hidden) { setTimeout(fn, 600); return; }
    setTimeout(() => whenReady(fn), 400);
  };
  if (cmpV(APP_VERSION, seen) < 0) {
    const left = switched || seen;
    whenReady(() => {
      const dlg = h('dialog', { class: 'dlg upd-confirm', 'aria-label': 'You went back' },
        h('div', { class: 'dlg-body' },
          h('h2', { text: `You’re back on Jericho ${APP_VERSION}` }),
          h('p', { text: `Version ${left} is still saved in Settings → Updates, so you can come forward any time.` }),
          h('p', { class: 'hint', text: 'Would you tell us why you went back, and what you didn’t like? It opens your email with the versions filled in. It’s optional.' }),
          h('div', { class: 'dlg-actions' },
            h('button', { class: 'btn ghost', type: 'button', text: 'No thanks', onclick: () => dlg.close() }),
            h('a', { class: 'btn primary', href: feedbackLink(left), text: '✉ Tell us why you went back', onclick: () => setTimeout(() => dlg.close(), 100) }))));
      dlg.addEventListener('close', () => dlg.remove());
      document.body.append(dlg);
      if (!document.querySelector('dialog[open]')) dlg.showModal();
    });
    return;
  }
  whenReady(async () => {
    const list = (await localLog()).filter((x) => cmpV(x.version, seen) > 0 && cmpV(x.version, APP_VERSION) <= 0);
    if (!list.length) return;
    const dlg = h('dialog', { class: 'dlg settings-dlg upd-dlg', 'aria-label': 'What’s new' },
      h('div', { class: 'dlg-body' },
        h('div', { class: 'dlg-head' }, h('h2', { text: `What’s new in Jericho ${APP_VERSION}` })),
        h('p', { class: 'hint', text: `You updated from ${seen}. Here’s what changed. You can read this again any time in Settings → Updates.` }),
        ...list.map((x) => h('div', { class: 'upd-entry' },
          h('div', { class: 'upd-entry-head' }, h('b', { text: x.version }), x.title ? h('span', { text: x.title }) : null),
          h('ul', {}, ...x.notes.map((n) => h('li', { text: n }))))),
        h('p', { class: 'hint', text: 'Something not working? Settings → Updates → Go back to an earlier version.' }),
        h('div', { class: 'dlg-actions' },
          h('button', { class: 'btn ghost', type: 'button', text: 'Open Updates', onclick: () => { dlg.close(); openUpdates({ open: 'back' }); } }),
          h('button', { class: 'btn primary', type: 'button', autofocus: true, text: 'Got it', onclick: () => dlg.close() }))));
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    if (!document.querySelector('dialog[open]')) dlg.showModal();
  });
}

// About: the giving links, only for handles that are filled in.
export function fillAbout() {
  const links = [];
  const clean = (x) => String(x || '').replace(/^[$@]/, '').replace(/[^\w.-]/g, '');
  if (clean(SUPPORT.cashapp)) links.push(['Cash App ($' + clean(SUPPORT.cashapp) + ')', 'https://cash.app/$' + clean(SUPPORT.cashapp)]);
  if (clean(SUPPORT.venmo)) links.push(['Venmo (@' + clean(SUPPORT.venmo) + ')', 'https://venmo.com/u/' + clean(SUPPORT.venmo)]);
  const box = document.getElementById('donateLinks');
  const line = document.getElementById('donateLine');
  if (!box || !line) return;
  box.replaceChildren();
  links.forEach(([label, href], i) => {
    if (i) box.append(' or ');
    box.append(h('a', { href, target: '_blank', rel: 'noopener noreferrer', text: label }));
  });
  line.hidden = !links.length;
  const mail = document.getElementById('feedbackMail');
  if (mail) { mail.href = 'mailto:' + FEEDBACK_EMAIL + '?subject=' + encodeURIComponent('Jericho ' + APP_VERSION + ' feedback'); mail.textContent = FEEDBACK_EMAIL; }
}
