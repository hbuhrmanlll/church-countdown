// Starts the app: picks editor or display from the link, and wires shared bits.
import { APP_VERSION, decodeConfig, encodeConfig, sanitize } from './config.js?v=2.13.1';
import { Stage, Clock, unlockAudio, audioReady, playChime } from './render.js?v=2.13.1';
import { Editor, loadDraft } from './editor.js?v=2.13.1';
import { TEMPLATES } from './templates.js?v=2.13.1';
import { STUDIO, fillStudioMark } from './ui.js?v=2.13.1';
import { openHelp } from './help.js?v=2.13.1';

const $ = (id) => document.getElementById(id);
let editor = null;
let display = null;

// ---------------------------------------------------------------- toast
let toastT;
function toast(text, action, onAction) {
  const t = $('toast');
  $('toastText').textContent = text;
  const btn = $('toastAction');
  btn.hidden = !action;
  if (action) { btn.textContent = action; btn.onclick = () => { t.hidden = true; onAction(); }; }
  t.hidden = false;
  t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, action ? 6000 : 3200);
}
window.addEventListener('kairos:toast', (e) => toast(e.detail.text, e.detail.action, e.detail.onAction));

// ---------------------------------------------------------------- about / updates
// ---------------------------------------------------------------- update notice
// Every so often, ask the website for the newest version number. If it's newer, a small bar
// says so with a Reload now button. It never reloads by itself, so it can't interrupt a service.
const isNewer = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let j = 0; j < 3; j++) if (x[j] !== y[j]) return x[j] > y[j];
  return false;
};
const updChan = 'BroadcastChannel' in window ? new BroadcastChannel('jericho-update') : null;
function setupUpdateNotice() {
  // Projector, stage, and livestream windows don't show the bar. They reload when the control window does.
  updChan?.addEventListener('message', (e) => {
    if (e.data === 'reload' && /^#(output|stage|lower)$/.test(location.hash)) location.reload();
  });
  let shown = '';
  let later = '';
  const check = async () => {
    if (/^#(output|stage|lower|show=)/.test(location.hash) || !navigator.onLine) return;
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const v = await r.json();
      const latest = typeof v.version === 'string' && /^\d+\.\d+\.\d+$/.test(v.version) ? v.version : '';
      if (!latest || !isNewer(latest, APP_VERSION) || latest === later || latest === shown) return;
      shown = latest;
      const notes = typeof v.notes === 'string' ? v.notes.slice(0, 220) : '';
      const bar = document.createElement('div');
      bar.className = 'update-bar';
      bar.setAttribute('role', 'status');
      const txt = document.createElement('div');
      txt.className = 'update-text';
      const b = document.createElement('b');
      b.textContent = `Update ready: Jericho ${latest}`;
      const p = document.createElement('span');
      p.textContent = (notes ? notes + ' ' : '') + 'Reload when nothing important is on the screen. Your work is saved.';
      txt.append(b, p);
      const go = document.createElement('button');
      go.className = 'btn small primary';
      go.type = 'button';
      go.textContent = 'Reload now';
      go.onclick = () => { try { updChan?.postMessage('reload'); } catch { /* ignore */ } setTimeout(() => location.reload(), 150); };
      const wait = document.createElement('button');
      wait.className = 'btn small ghost';
      wait.type = 'button';
      wait.textContent = 'Later';
      wait.onclick = () => { later = latest; shown = ''; bar.remove(); };
      bar.append(txt, go, wait);
      document.querySelector('.update-bar')?.remove();
      document.body.append(bar);
    } catch { /* offline or blocked: try again later */ }
  };
  setTimeout(check, 4000);
  setInterval(check, 30 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
}

function setupAbout() {
  $('verText').textContent = APP_VERSION;
  $('yearText').textContent = String(new Date().getFullYear());
  $('helpBtn').onclick = () => openHelp({ area: 1 });
  $('aboutBtn').onclick = () => { $('updateLine').textContent = ''; $('aboutDlg').showModal(); };
  $('updateBtn').onclick = async () => {
    const line = $('updateLine');
    line.textContent = 'Checking…';
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error();
      const v = await r.json();
      const latest = typeof v.version === 'string' && /^\d+\.\d+\.\d+$/.test(v.version) ? v.version : null;
      if (!latest) throw new Error();
      const newer = latest.split('.').map(Number).some((n, i, a) => {
        const cur = APP_VERSION.split('.').map(Number);
        for (let j = 0; j < 3; j++) { if (a[j] !== cur[j]) return a[j] > cur[j]; }
        return false;
      });
      if (newer) {
        line.textContent = '';
        line.append(`Version ${latest} is ready. `);
        const b = document.createElement('button');
        b.className = 'btn small primary';
        b.type = 'button';
        b.textContent = 'Update';
        b.onclick = () => location.reload();
        line.append(b);
      } else line.textContent = 'You have the newest version.';
    } catch {
      line.textContent = "Couldn't check right now. Check your internet and try again.";
    }
  };
}

// ---------------------------------------------------------------- opening screen
// Once per visit: the studio logo (animated if there's a video), then the Jericho title.
// Click, tap, or press any key to skip. Shorter and still when the computer asks for less motion.
let splashDone = false;
function splash() {
  if (splashDone) return;
  splashDone = true;
  try { if (sessionStorage.getItem('jericho.splash') === '1') return; sessionStorage.setItem('jericho.splash', '1'); } catch { /* ignore */ }
  const s = $('splash');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const video = s.querySelector('.sp-video');
  const img = s.querySelector('.sp-logo');
  const words = s.querySelector('.sp-logo-text');
  let timer = 0;
  let gone = false;
  const hide = () => {
    if (gone) return;
    gone = true;
    clearTimeout(timer);
    document.removeEventListener('keydown', hide, true);
    s.classList.add('out');
    try { video.pause(); } catch { /* ignore */ }
    setTimeout(() => { s.hidden = true; video.removeAttribute('src'); }, 500);
  };
  const title = () => {
    if (gone) return;
    clearTimeout(timer);
    s.classList.add('act2');
    timer = setTimeout(hide, calm ? 1200 : 3000);
  };
  s.hidden = false;
  s.onclick = hide;
  document.addEventListener('keydown', hide, true);
  img.onload = () => { img.hidden = false; words.hidden = true; };
  img.src = STUDIO.logo;
  // An animated logo plays to the end (up to 6 seconds), then the title comes in.
  if (!calm) {
    let i = 0;
    const tryNext = () => {
      if (i >= STUDIO.anim.length) return;
      video.src = STUDIO.anim[i++];
    };
    video.onerror = tryNext;
    video.oncanplay = () => {
      if (gone || s.classList.contains('act2')) return;
      video.hidden = false; img.hidden = true; words.hidden = true;
      s.classList.add('has-video');
      clearTimeout(timer);
      video.play().catch(() => { timer = setTimeout(title, 1800); });
      timer = setTimeout(title, 6000);
    };
    video.onended = title;
    tryNext();
  }
  timer = setTimeout(title, calm ? 900 : 2000);
}

// ---------------------------------------------------------------- display mode
class Display {
  constructor(cfg) {
    this.cfg = cfg;
    this.root = $('display');
    document.documentElement.classList.toggle('see-through', !!cfg.bg.clear);
    this.clock = new Clock();
    this.stage = new Stage($('showStage'));
    this.stage.onEnd = () => { if (cfg.end.chime) playChime(cfg.end.volume / 100); };
    this.stage.setConfig(cfg);
    this.stage.start();
    const isDur = cfg.time.mode === 'duration';
    this.clock.sync(cfg.time, isDur && cfg.time.start === 'open');
    document.title = cfg.title || 'Countdown';
    this.ui();
    this.loop = setInterval(() => this.stage.update(this.clock.remaining(cfg.time)), 100);
    this.stage.update(this.clock.remaining(cfg.time), true);
    this.wake();
    document.addEventListener('visibilitychange', this.onVis = () => { if (document.visibilityState === 'visible') this.wake(); });
  }

  async wake() {
    try { if ('wakeLock' in navigator) this.lock = await navigator.wakeLock.request('screen'); } catch { /* not allowed: fine */ }
  }

  ui() {
    const cfg = this.cfg;
    const isDur = cfg.time.mode === 'duration';
    $('playBtn').hidden = !isDur;
    $('restartBtn').hidden = !isDur;
    $('soundBtn').hidden = !cfg.end.chime || audioReady();
    $('showStart').hidden = !(isDur && !this.clock.running);
    this.refreshPlay();

    $('fsBtn').onclick = () => this.toggleFs();
    $('playBtn').onclick = () => this.togglePlay();
    $('restartBtn').onclick = () => this.restart();
    $('showStartBtn').onclick = () => this.togglePlay();
    $('soundBtn').onclick = () => { unlockAudio(); setTimeout(() => { $('soundBtn').hidden = audioReady(); if (audioReady()) toast('Sound is on.'); }, 100); };
    encodeConfig(cfg).then((code) => { $('editCopy').href = '#edit=' + code; });

    this.keys = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'f') { e.preventDefault(); this.toggleFs(); }
      else if (isDur && (k === ' ' || k === 'k')) { e.preventDefault(); this.togglePlay(); }
      else if (isDur && k === 'r') { e.preventDefault(); this.restart(); }
      this.poke();
    };
    document.addEventListener('keydown', this.keys);
    this.root.onpointermove = () => this.poke();
    this.root.onpointerdown = () => { unlockAudio(); $('soundBtn').hidden = !cfg.end.chime || audioReady(); this.poke(); };
    this.root.ondblclick = (e) => { if (!e.target.closest('.btn')) this.toggleFs(); };
    this.poke();
    const touch = matchMedia('(pointer: coarse)').matches;
    if (!document.fullscreenElement) setTimeout(() => toast(touch ? 'Tap the screen to show the buttons' : 'Press F for full screen'), 900);
  }

  poke() {
    this.root.classList.remove('idle');
    clearTimeout(this.idleT);
    this.idleT = setTimeout(() => this.root.classList.add('idle'), (matchMedia('(pointer: coarse)').matches ? 6000 : 2500));
  }

  refreshPlay() {
    $('playBtn').firstChild.textContent = this.clock.running ? 'Pause ' : 'Start ';
  }

  togglePlay() {
    unlockAudio();
    if (this.clock.running) this.clock.pause();
    else {
      if (this.clock.remaining(this.cfg.time) <= 0) this.clock.restart(this.cfg.time, false);
      this.clock.play();
    }
    $('showStart').hidden = true;
    this.refreshPlay();
    this.stage.update(this.clock.remaining(this.cfg.time), true);
  }

  restart() {
    this.clock.restart(this.cfg.time, false);
    $('showStart').hidden = false;
    this.refreshPlay();
    this.stage.update(this.clock.remaining(this.cfg.time), true);
  }

  toggleFs() {
    const d = document;
    try {
      if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
      else {
        const el = d.documentElement;
        const req = el.requestFullscreen || el.webkitRequestFullscreen;
        if (req) Promise.resolve(req.call(el)).catch(() => toast("This browser won't go full screen here. Try the browser's own full screen (F11)."));
        else toast("This browser doesn't support full screen here. On iPhone, add it to your home screen.");
      }
    } catch { /* ignore */ }
  }

  destroy() {
    clearInterval(this.loop);
    clearTimeout(this.idleT);
    this.stage.stop();
    document.removeEventListener('keydown', this.keys);
    document.removeEventListener('visibilitychange', this.onVis);
    try { this.lock?.release(); } catch { /* ignore */ }
    document.documentElement.classList.remove('see-through');
    $('showStage').replaceChildren();
    $('showStage').className = '';
  }
}

// ---------------------------------------------------------------- routing
let presenter = null;
let projector = null;
let stageScreen = null;
let lowerThird = null;

async function route() {
  let hash = location.hash.slice(1);
  // Jericho opens on the Worship side. The Timer & Announcements side is #timer.
  if (!hash) { history.replaceState(null, '', '#worship'); hash = 'worship'; }
  // Worship mode: the control screen and the projector window.
  if (hash === 'lower') {
    const { LowerThird } = await import('./lowerthird.js?v=2.13.1');
    if (display) { display.destroy(); display = null; $('display').hidden = true; }
    if (editor) { $('editor').hidden = true; editor.stage.stop(); }
    if (presenter) presenter.hide();
    $('errorView').hidden = true; $('present').hidden = true; $('output').hidden = true; $('stageView').hidden = true;
    $('lowerView').hidden = false;
    if (!lowerThird) lowerThird = new LowerThird($('lowerView'));
    return;
  }
  $('lowerView').hidden = true;
  if (hash === 'stage') {
    const { StageScreen } = await import('./stagescreen.js?v=2.13.1');
    if (display) { display.destroy(); display = null; $('display').hidden = true; }
    if (editor) { $('editor').hidden = true; editor.stage.stop(); }
    if (presenter) presenter.hide();
    $('errorView').hidden = true; $('present').hidden = true; $('output').hidden = true;
    $('stageView').hidden = false;
    if (!stageScreen) stageScreen = new StageScreen($('stageView'));
    return;
  }
  $('stageView').hidden = true;
  if (hash === 'worship' || hash === 'output') {
    const { Presenter, Projector } = await import('./present.js?v=2.13.1');
    if (display) { display.destroy(); display = null; $('display').hidden = true; }
    if (editor) { $('editor').hidden = true; editor.stage.stop(); }
    $('errorView').hidden = true;
    if (hash === 'output') {
      $('present').hidden = true;
      $('output').hidden = false;
      if (!projector) projector = new Projector($('output'));
    } else {
      $('output').hidden = true;
      document.title = 'Jericho · Worship';
      splash();
      if (!presenter) presenter = new Presenter($('present'));
      presenter.show();
    }
    return;
  }
  if (presenter) presenter.hide();
  $('output').hidden = true;
  const m = /^(show|edit)=(.+)$/.exec(hash);
  $('errorView').hidden = true;

  if (m && m[1] === 'show') {
    try {
      const cfg = await decodeConfig(m[2]);
      if (editor) { $('editor').hidden = true; editor.stage.stop(); }
      if (display) display.destroy();
      $('display').hidden = false;
      display = new Display(cfg);
    } catch (err) {
      showError(err);
    }
    return;
  }

  // editor
  if (display) { display.destroy(); display = null; $('display').hidden = true; }
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  let cfg = null;
  if (m && m[1] === 'edit') {
    try { cfg = await decodeConfig(m[2]); } catch (err) { showError(err); return; }
    history.replaceState(null, '', '#timer');
  }
  $('editor').hidden = false;
  document.title = 'Jericho · Timer & Announcements';
  if (!editor) {
    splash();
    const draft = cfg ? null : loadDraft();
    editor = new Editor(cfg || draft || TEMPLATES[0].build());
    editor.saveDraft(); // so the projector window in Worship mode can show this countdown
    if (!cfg && !draft) editor.startWizard();
    if (cfg) toast('Opened a copy you can edit.');
  } else {
    editor.stage.start();
    if (cfg) { editor.cfg = cfg; editor.clock.reset(); editor.commit(true, true); toast('Opened a copy you can edit.'); }
  }
}

function showError(err) {
  $('editor').hidden = true;
  $('display').hidden = true;
  $('errorView').hidden = false;
  const msg = err && /browser/.test(err.message) ? err.message : 'The link may be cut off or changed. Ask for the link again, or make your own countdown.';
  $('errorText').textContent = msg;
}

setupAbout();
setupUpdateNotice();
// Save the app on this device so it still opens if the internet drops.
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
// "Install app": puts Jericho on this computer with its own icon and window (Chrome and Edge).
let installEvt = null;
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const syncInstall = () => document.querySelectorAll('.install-btn').forEach((b) => {
  b.hidden = !installEvt || installed();
  if (!b.dataset.wired) {
    b.dataset.wired = '1';
    b.title = 'Put Jericho on this computer like a regular app. It opens in its own window and works without internet.';
    b.addEventListener('click', async () => {
      if (!installEvt) return;
      installEvt.prompt();
      await installEvt.userChoice.catch(() => null);
      installEvt = null;
      syncInstall();
    });
  }
});
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; syncInstall(); });
window.addEventListener('appinstalled', () => { installEvt = null; syncInstall(); });
window.addEventListener('kairos:install-check', syncInstall);
window.addEventListener('hashchange', route);
document.querySelectorAll('[data-studio-mark]').forEach(fillStudioMark);
// A backup file brought back the Timer & Announcements show: load it into the editor too.
window.addEventListener('kairos:draft-restored', (e) => {
  if (!editor || !e.detail) return;
  editor.cfg = e.detail;
  editor.clock.reset();
  editor.commit(true, true);
});
// The show was changed from Worship (or another window): keep the Timer & Announcements screen in step.
const takeDraft = (cfg) => {
  if (!editor || !cfg) return;
  editor.cfg = cfg;
  editor.commit(true, true);
};
window.addEventListener('kairos:draft-changed', (e) => takeDraft(e.detail));
window.addEventListener('storage', (e) => {
  if (e.key !== 'kairos.draft.v1' || !e.newValue || !editor) return;
  try { const cfg = sanitize(JSON.parse(e.newValue)); if (JSON.stringify(cfg) !== JSON.stringify(editor.cfg)) takeDraft(cfg); } catch { /* bad data: ignore */ }
});
// Wait for fonts so digit widths measure right, but never block more than a moment.
const fontsLoaded = document.fonts ? Promise.all([...document.fonts].map((f) => f.load().catch(() => null))) : Promise.resolve();
Promise.race([fontsLoaded, new Promise((r) => setTimeout(r, 1500))]).then(route);
