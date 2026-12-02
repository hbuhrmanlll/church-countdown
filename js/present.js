// Worship mode control screen: the service plan on the left, the slides in
// the middle, and what the projector shows on the right.
import { h, selectRow } from './ui.js?v=1.9.0';
import { FONTS, PALETTES, ANIMS } from './config.js?v=1.9.0';
import { sceneGroups, loadDraft } from './editor.js?v=1.9.0';
import { mediaPicker, chooseFile } from './mediaui.js?v=1.9.0';
import { mediaUrl, mediaInfo } from './media.js?v=1.9.0';
import { Stage, Clock, unlockAudio, playChime } from './render.js?v=1.9.0';
import { sanitize } from './config.js?v=1.9.0';
import {
  CHANNEL, PLAN_LIMITS, LIB_LIMITS, LiveView, slidesFor, loadPlan, savePlan, cleanPlan, itemId, lookFor,
  library, setLibrary, saveLibrary, songById, songFor, itemTitle, isVideoItem, youtubeId, youtubeStart, songSlides, cleanSong, cleanLibrary, migratePlan, parsePasted,
} from './live.js?v=1.9.0';

const toast = (text, action, onAction) => window.dispatchEvent(new CustomEvent('kairos:toast', { detail: { text, action, onAction } }));

const fontOptions = Object.entries(FONTS).filter(([k]) => k !== 'greatvibes').map(([k, f]) => ({ value: k, label: f.name }));

export class Presenter {
  constructor(root) {
    this.root = root;
    this.plan = loadPlan();
    if (migratePlan(this.plan)) savePlan(this.plan);
    this.sel = this.plan.items[0]?.id || null;
    this.leftTab = 'plan';
    // What the projector shows: the countdown (with its announcement slides) or the song words.
    this.screen = loadDraft() ? 'countdown' : 'words';
    this.libSel = null;
    this.libQuery = '';
    this.editSong = null;
    // Ask the browser to keep our saved songs, even when space runs low.
    navigator.storage?.persist?.().catch(() => {});
    this.live = { itemId: null, idx: -1 };
    this.black = false;
    this.clear = false;
    this.editing = null;
    this.chan = 'BroadcastChannel' in window ? new BroadcastChannel(CHANNEL) : null;
    this.vPlaying = false;
    this.vSeq = 0;
    this.vStatus = null;
    if (this.chan) this.chan.onmessage = (e) => {
      const d = e.data;
      if (!d) return;
      if (d.type === 'hello') this.send();
      else if (d.type === 'vstatus') { this.vStatus = d; this.updateMonNote(); this.updateVideoStatus(); }
    };
    this.build();
    this.keys = (e) => this.onKey(e);
    document.addEventListener('keydown', this.keys);
  }

  // ---------------------------------------------------------------- state
  item(id = this.sel) { return this.plan.items.find((x) => x.id === id) || null; }
  liveSlides() { return slidesFor(this.item(this.live.itemId)); }
  liveSlide() { return this.liveSlides()[this.live.idx] || null; }
  liveText() { const s = this.liveSlide(); return s ? s.text : ''; }

  state() {
    const s = this.liveSlide();
    const lit = this.item(this.live.itemId);
    const video = isVideoItem(lit) && (lit.media || lit.yt)
      ? { kind: lit.type === 'youtube' ? 'yt' : 'file', ref: lit.type === 'youtube' ? lit.yt : lit.media, start: lit.start || 0, loop: !!lit.loop, playing: this.vPlaying, seq: this.vSeq }
      : null;
    return { type: 'state', screen: this.screen, video, text: s ? s.text : '', credit: (s && s.credit) || '', black: this.black, clear: this.clear, look: lookFor(this.plan, this.item(this.live.itemId)) };
  }

  saveLib() {
    clearTimeout(this.libT);
    this.libT = setTimeout(() => { if (!saveLibrary()) toast("Couldn't save your songs on this computer. Use Save backup file so you don't lose them."); }, 250);
  }

  send() {
    const st = this.state();
    try { this.chan?.postMessage(st); } catch { /* window closed */ }
    this.liveView.setLook(st.look);
    this.liveView.show(st);
    this.updateMonNote();
    this.updateNext();
    this.updateButtons();
  }

  save() {
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => { if (!savePlan(this.plan)) toast("Couldn't save on this computer. Use Save backup file so you don't lose your work."); }, 250);
  }

  goLive(itemId, idx) {
    const n = slidesFor(this.item(itemId)).length;
    if (!n) return;
    if (this.screen !== 'words') { this.screen = 'words'; this.syncScreen(); }
    if (isVideoItem(this.item(itemId)) && itemId !== this.live.itemId) { this.vPlaying = true; this.vSeq++; this.vStatus = null; }
    this.live = { itemId, idx: Math.max(0, Math.min(n - 1, idx)) };
    this.clear = false;
    this.send();
    this.markLive();
  }

  step(d) {
    if (!this.live.itemId) { const it = this.item(); if (it) this.goLive(it.id, 0); return; }
    const n = this.liveSlides().length;
    const j = this.live.idx + d;
    if (j >= 0 && j < n) { this.goLive(this.live.itemId, j); return; }
    // Past the last slide: move on to the next item in the plan.
    const items = this.plan.items;
    const k = items.findIndex((x) => x.id === this.live.itemId) + (d > 0 ? 1 : -1);
    const next = items[k];
    if (!next) return;
    const nn = slidesFor(next).length;
    this.sel = next.id;
    this.renderPlan();
    this.renderSlides();
    this.goLive(next.id, d > 0 ? 0 : nn - 1);
  }

  setScreen(v) {
    this.screen = v;
    if (v === 'countdown') this.black = false;
    this.syncScreen();
    this.send();
  }

  syncScreen() {
    this.screenSeg?.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === this.screen)));
    this.root.classList.toggle('cd-on', this.screen === 'countdown');
    this.updateNext?.();
    this.tickCountdown();
  }

  // Shows "Countdown · 12:34 left" on the monitor while the countdown is on screen.
  updateMonNote() {
    if (this.screen === 'countdown') return;
    const it = this.item(this.live.itemId);
    if (!isVideoItem(it)) { this.cdNote.hidden = true; return; }
    const st = this.vStatus;
    const fmt = (x) => { x = Math.max(0, Math.floor(x || 0)); return Math.floor(x / 60) + ':' + String(x % 60).padStart(2, '0'); };
    this.cdNote.replaceChildren(h('b', { text: (this.vPlaying ? '▶ Playing: ' : '❚❚ Paused: ') + itemTitle(it) }),
      h('span', { text: st && st.dur ? `${fmt(st.t)} / ${fmt(st.dur)}` : st && st.err ? '' : '…' }),
      h('small', { text: st && st.err ? st.err : 'Press P to play or pause.' }));
    this.cdNote.hidden = false;
  }

  tickCountdown() {
    clearInterval(this.cdT);
    if (this.screen !== 'countdown') { this.cdNote.hidden = true; this.updateMonNote(); return; }
    const clock = new Clock();
    const draw = () => {
      const cfg = loadDraft() || sanitize({});
      clock.sync(cfg.time, true);
      const ms = Math.max(0, clock.remaining(cfg.time));
      const t = Math.ceil(ms / 1000), dd = Math.floor(t / 86400), hh = Math.floor((t % 86400) / 3600), mm = Math.floor((t % 3600) / 60), ss = t % 60;
      const txt = (dd ? dd + (dd === 1 ? ' day ' : ' days ') : '') + (dd || hh ? hh + ':' + String(mm).padStart(2, '0') : mm) + ':' + String(ss).padStart(2, '0');
      this.cdNote.replaceChildren(h('b', { text: 'Countdown is on screen' }), h('span', { text: cfg.time.mode === 'duration' ? 'Started on the projector' : ms > 0 ? txt + ' left' : 'Time is up' }),
        h('small', { text: 'When service starts, click any slide or pick Service plan above.' }),
        h('a', { class: 'btn small ghost', href: '#', text: 'Change the countdown or slides' }));
      this.cdNote.hidden = false;
    };
    draw();
    this.cdT = setInterval(draw, 1000);
  }

  // Video on the projector: play, pause, start over.
  videoCmd(cmd, it) {
    if (it && this.live.itemId !== it.id) { this.goLive(it.id, 0); this.renderSlides(); return; }
    if (cmd === 'play') this.vPlaying = true;
    else if (cmd === 'pause') this.vPlaying = false;
    else if (cmd === 'toggle') this.vPlaying = !this.vPlaying;
    else if (cmd === 'restart') { this.vSeq++; this.vPlaying = true; }
    this.send();
    this.updateVideoStatus();
  }

  toggleBlack() { this.black = !this.black; this.send(); }
  toggleClear() { this.clear = !this.clear; this.send(); }

  onKey(e) {
    if (this.root.hidden) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === 'ArrowRight' || k === 'ArrowDown' || k === ' ' || k === 'PageDown') { e.preventDefault(); this.step(1); }
    else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp') { e.preventDefault(); this.step(-1); }
    else if (k.toLowerCase() === 'b') { e.preventDefault(); this.toggleBlack(); }
    else if (k.toLowerCase() === 'c') { e.preventDefault(); this.toggleClear(); }
    else if (k.toLowerCase() === 'p' && isVideoItem(this.item(this.live.itemId))) { e.preventDefault(); this.videoCmd('toggle'); }
  }

  // ---------------------------------------------------------------- projector window
  async openOutput() {
    let features = 'popup,width=960,height=540';
    let moved = false;
    if ('getScreenDetails' in window) {
      try {
        const sd = await window.getScreenDetails();
        const other = sd.screens.find((s) => s !== sd.currentScreen);
        if (other) {
          features = `popup,left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`;
          moved = true;
        }
      } catch { /* permission refused: use a normal window */ }
    }
    const w = window.open('./#output', 'kairosProjector', features);
    if (!w) { toast('Your browser blocked the projector window. Allow pop-ups for this site, then try again.'); return; }
    toast(moved ? 'Projector window opened on your second screen. Click it and press F for full screen.' : 'Drag the new window to the projector screen. Then click it and press F for full screen.');
    setTimeout(() => this.send(), 600);
  }

  // ---------------------------------------------------------------- layout
  build() {
    const r = this.root;
    r.textContent = '';
    this.planList = h('div', { class: 'pl-list', role: 'list' });
    this.slidesBox = h('div', { class: 'sl-box' });
    const liveMon = h('div', { class: 'mon-screen' });
    const nextMon = h('div', { class: 'mon-screen' });
    this.liveView = new LiveView(liveMon, { animate: false });
    this.nextView = new LiveView(nextMon, { animate: false });
    this.nextLabel = h('span', { class: 'mon-note' });
    this.liveLabel = h('span', { class: 'mon-note' });
    this.blackBtn = h('button', { class: 'btn big-toggle', type: 'button', onclick: () => this.toggleBlack() }, h('span', { text: 'Black screen' }), h('kbd', { text: 'B' }));
    this.clearBtn = h('button', { class: 'btn big-toggle', type: 'button', onclick: () => this.toggleClear() }, h('span', { text: 'Clear words' }), h('kbd', { text: 'C' }));

    r.append(
      h('header', { class: 'topbar' },
        h('a', { class: 'brand', href: '#', 'aria-label': 'Kairos home' },
          h('img', { src: 'assets/icon.svg', alt: '', width: 28, height: 28 }), h('span', { text: 'Kairos' })),
        h('nav', { class: 'mode-switch', 'aria-label': 'Switch between countdown and worship' },
          h('a', { href: '#' }, svgIcon('clock'), h('span', { text: 'Countdown' })), h('a', { href: '#worship', 'aria-current': 'page' }, svgIcon('music'), h('span', { text: 'Worship' }))),
        h('div', { class: 'top-actions' },
          h('button', { class: 'btn ghost install-btn', type: 'button', hidden: true, text: 'Install app' }),
          h('button', { class: 'btn ghost', type: 'button', onclick: () => this.openSettings() }, gearIcon(), h('span', { text: 'Settings' })),

          h('button', { class: 'btn primary', type: 'button', onclick: () => this.openOutput() }, svgIcon('screen'), h('span', { text: 'Open projector screen' })),
        )),
      h('main', { class: 'pr-work' },
        h('section', { class: 'pr-col pr-plan', 'aria-label': 'Service plan and song library' },
          this.leftTabs = h('div', { class: 'seg full left-tabs', role: 'tablist' },
            h('button', { type: 'button', role: 'tab', 'data-t': 'plan', onclick: () => this.setLeft('plan') }, 'Service plan'),
            h('button', { type: 'button', role: 'tab', 'data-t': 'library', onclick: () => this.setLeft('library') }, 'Song library')),
          this.leftBody = h('div', { class: 'left-body' }),
          ),
        h('section', { class: 'pr-col pr-slides', 'aria-label': 'Slides' }, this.slidesBox),
        h('section', { class: 'pr-col pr-mon', 'aria-label': 'What the projector shows' },
          h('div', { class: 'screen-pick' }, h('h2', { class: 'pick-title', text: 'What’s on the projector?' }),
            this.screenSeg = h('div', { class: 'pick-cards', role: 'radiogroup', 'aria-label': 'What the projector shows' },
              h('button', { type: 'button', role: 'radio', 'data-v': 'countdown', onclick: () => this.setScreen('countdown') },
                svgIcon('clock'), h('span', { class: 'pc-txt' }, h('b', { text: 'Countdown' }), h('small', { text: 'Before service, with your slides' })), h('span', { class: 'pc-on', text: 'On screen' })),
              h('button', { type: 'button', role: 'radio', 'data-v': 'words', onclick: () => this.setScreen('words') },
                svgIcon('music'), h('span', { class: 'pc-txt' }, h('b', { text: 'Service plan' }), h('small', { text: 'Songs, words, and videos' })), h('span', { class: 'pc-on', text: 'On screen' })))),
          h('div', { class: 'mon' }, h('div', { class: 'mon-head' }, h('b', { class: 'live-dot', text: 'On screen' }), this.liveLabel), h('div', { class: 'mon-wrap' }, liveMon, this.cdNote = h('div', { class: 'cd-note', hidden: true }))),
          h('div', { class: 'mon-ctl' },
            h('button', { class: 'btn', type: 'button', 'aria-label': 'Back one slide', onclick: () => this.step(-1) }, h('span', { text: '◀ Back' })),
            h('button', { class: 'btn primary', type: 'button', 'aria-label': 'Next slide', onclick: () => this.step(1) }, h('span', { text: 'Next ▶' })),
          ),
          h('div', { class: 'mon-ctl' }, this.clearBtn, this.blackBtn),
          h('div', { class: 'mon small' }, h('div', { class: 'mon-head' }, h('b', { text: 'Next up' }), this.nextLabel), nextMon),

        )),
    );
    // Settings live in one place, out of the way during the service.
    this.settingsDlg = h('dialog', { class: 'dlg settings-dlg', 'aria-label': 'Worship settings' },
      h('div', { class: 'dlg-body' },
        h('div', { class: 'dlg-head' }, h('h2', { text: 'Settings' }), h('button', { class: 'btn ghost icon', type: 'button', 'aria-label': 'Close', text: '✕', onclick: () => this.settingsDlg.close() })),
        this.lookPanel(),
        this.licensePanel(),
        h('details', { class: 'look' }, h('summary', { text: 'Backup' }),
          h('p', { class: 'hint', text: 'Your songs and plan are saved on this computer. A backup file keeps a copy safe, or moves everything to another computer.' }),
          h('div', { class: 'btn-row' },
            h('button', { class: 'btn small', type: 'button', text: 'Save backup file', onclick: () => this.exportPlan() }),
            h('button', { class: 'btn small', type: 'button', text: 'Open backup file', onclick: () => this.importPlan() })),
          this.backupNote = h('p', { class: 'hint backup-note' })),
        h('details', { class: 'look' }, h('summary', { text: 'Keyboard shortcuts' }),
          h('ul', { class: 'keys-list' },
            ...[['→ or Space', 'Next slide'], ['←', 'Back one slide'], ['B', 'Black screen on or off'], ['C', 'Clear the words'], ['P', 'Play or pause a video'], ['F', 'Full screen (on the projector window)']]
              .map(([k, d]) => h('li', {}, h('kbd', { text: k }), h('span', { text: d }))))),
      ));
    this.settingsDlg.addEventListener('click', (e) => { if (e.target === this.settingsDlg) this.settingsDlg.close(); });
    r.append(this.settingsDlg);
    this.liveView.setLook(this.plan.look);
    this.nextView.setLook(this.plan.look);
    this.renderLeft();
    this.renderSlides();
    this.syncScreen();
    this.send();
    this.updateBackupNote();
    window.dispatchEvent(new Event('kairos:install-check'));
  }

  closeSongEditor(song) {
    this.editSong = null;
    if (!song.title.trim() && !song.text.trim()) {
      const lib = library();
      lib.songs = lib.songs.filter((x) => x.id !== song.id);
      this.plan.items = this.plan.items.filter((x) => x.songId !== song.id);
      this.save(); this.saveLib();
      this.libSel = null;
    } else this.libSel = song.id;
    this.renderLeft(); this.renderSlides();
  }

  openSettings() { this.updateBackupNote(); this.settingsDlg.showModal(); }

  setLeft(t) { if (this.editSong) { const s = songById(this.editSong); if (s && !s.title.trim() && !s.text.trim()) this.closeSongEditor(s); } this.leftTab = t; this.editSong = null; this.editing = null; this.renderLeft(); this.renderSlides(); }

  renderLeft() {
    this.leftTabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.t === this.leftTab)));
    this.leftTabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.t === this.leftTab)));
    const body = this.leftBody;
    body.textContent = '';
    if (this.leftTab === 'plan') {
      body.append(this.planList,
        h('div', { class: 'pl-add' },
          h('button', { class: 'btn small', type: 'button', text: '+ Song', onclick: () => this.addItem('song') }),
          h('button', { class: 'btn small', type: 'button', text: '+ Words', onclick: () => this.addItem('text') }),
          h('button', { class: 'btn small', type: 'button', text: '+ Video', onclick: () => this.addItem('video') })));
      this.renderPlan();
    } else this.renderLibrary(body);
  }

  // ---------------------------------------------------------------- song library (left)
  renderLibrary(body) {
    const lib = library();
    const search = h('input', { class: 'input', type: 'search', placeholder: 'Search songs, writers, or words', 'aria-label': 'Search songs', value: this.libQuery });
    const list = h('div', { class: 'pl-list', role: 'list' });
    const fill = () => {
      list.textContent = '';
      const q = this.libQuery.trim().toLowerCase();
      const songs = lib.songs
        .filter((s) => !q || (s.title + ' ' + s.author + ' ' + s.text).toLowerCase().includes(q))
        .sort((a, b) => (a.title || '').localeCompare(b.title || '', undefined, { sensitivity: 'base' }));
      if (!lib.songs.length) list.append(h('div', { class: 'empty-state', text: 'No songs yet. Press + New song and paste in the words. You only do this once per song.' }));
      else if (!songs.length) list.append(h('div', { class: 'empty-state', text: 'No songs match that search.' }));
      for (const s of songs) {
        const inPlan = this.plan.items.some((x) => x.songId === s.id);
        list.append(h('div', { class: 'pl-item' + (s.id === this.libSel ? ' on' : ''), role: 'listitem' },
          h('button', { class: 'pl-main', type: 'button', onclick: () => { this.libSel = s.id; this.editSong = null; this.renderLeft(); this.renderSlides(); } },
            h('span', { class: 'pl-icon', text: '♪', 'aria-hidden': 'true' }),
            h('span', { class: 'pl-txt' }, h('b', { text: s.title || 'Untitled song' }), h('small', { text: [s.author, inPlan ? 'in plan' : ''].filter(Boolean).join(' · ') || `${songSlides(s).length} slides` }))),
          h('button', { class: 'btn small ghost icon add-to-plan', type: 'button', title: 'Add to service plan', 'aria-label': `Add ${s.title || 'song'} to the service plan`, text: '+', onclick: () => this.addSongToPlan(s.id) })));
      }
    };
    search.addEventListener('input', () => { this.libQuery = search.value; fill(); });
    fill();
    body.append(search, h('p', { class: 'hint lib-count', text: `${lib.songs.length} song${lib.songs.length === 1 ? '' : 's'} saved on this computer` }), list,
      h('div', { class: 'pl-add' }, h('button', { class: 'btn small primary', type: 'button', text: '+ New song', onclick: () => this.newSong() })));
  }

  newSong() {
    const lib = library();
    if (lib.songs.length >= LIB_LIMITS.songs) { toast(`The library can hold ${LIB_LIMITS.songs} songs.`); return; }
    const s = cleanSong({ title: '', text: '' });
    lib.songs.push(s);
    this.saveLib();
    this.leftTab = 'library';
    this.libSel = s.id;
    this.editSong = s.id;
    this.renderLeft();
    this.renderSlides();
    setTimeout(() => document.getElementById('sgText')?.focus(), 30);
  }

  addSongToPlan(songId) {
    if (this.plan.items.length >= PLAN_LIMITS.items) { toast(`The plan can hold ${PLAN_LIMITS.items} items.`); return; }
    const it = { id: itemId(), type: 'song', title: '', text: '', songId, bg: null };
    const at = this.plan.items.findIndex((x) => x.id === this.sel);
    this.plan.items.splice(at < 0 ? this.plan.items.length : at + 1, 0, it);
    this.sel = it.id;
    this.save();
    toast(`Added “${(songById(songId)?.title || 'song').slice(0, 40)}” to the service plan.`, 'Show plan', () => this.setLeft('plan'));
    if (this.leftTab === 'library') this.renderLeft(); else { this.renderPlan(); this.renderSlides(); }
    this.updateNext();
  }

  deleteSong(id) {
    const lib = library();
    const before = JSON.parse(JSON.stringify(lib));
    const planBefore = JSON.parse(JSON.stringify(this.plan));
    const s = songById(id);
    lib.songs = lib.songs.filter((x) => x.id !== id);
    this.plan.items = this.plan.items.filter((x) => x.songId !== id);
    if (this.live.itemId && !this.item(this.live.itemId)) this.live = { itemId: null, idx: -1 };
    this.editSong = null;
    this.libSel = null;
    this.saveLib(); this.save();
    this.renderLeft(); this.renderSlides(); this.send();
    toast(`Deleted “${(s?.title || 'song').slice(0, 30)}” from the library.`, 'Undo', () => {
      setLibrary(before); this.plan = cleanPlan(planBefore); this.save(); this.libSel = id; this.renderLeft(); this.renderSlides(); this.send();
    });
  }

  updateBackupNote() {
    const t = library().settings.lastBackup;
    this.backupNote.textContent = t ? 'Last backup: ' + new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(t)) : 'No backup yet. Save one now and then, just in case.';
  }

  lookPanel() {
    const L = this.plan.look;
    const apply = () => { this.save(); this.send(); this.renderSlides(); };
    const pal = PALETTES.map((p) => ({ value: p.id, label: p.name }));
    const pickWrap = h('div', { hidden: L.scene !== 'photo' }, mediaPicker({ get: () => L.media, set: (id) => { L.media = id; apply(); } }));
    return h('details', { class: 'look' },
      h('summary', { text: 'Background and words look' }),
      h('p', { class: 'hint', text: 'This is the look for everything in your plan. Any song can have its own background too.' }),
      selectRow('Background', { options: sceneGroups(), get: () => L.scene, set: (v) => { L.scene = v; pickWrap.hidden = v !== 'photo'; apply(); } }),
      pickWrap,
      selectRow('Colors', { options: pal, get: () => L.palette, set: (v) => { const p = PALETTES.find((x) => x.id === v); Object.assign(L, { palette: p.id, base: p.base, c1: p.c1, c2: p.c2, c3: p.c3 }); apply(); } }),
      selectRow('Font', { options: fontOptions, get: () => L.font, set: (v) => { L.font = v; apply(); } }),
      selectRow('Words come in', { options: ANIMS.map((a) => ({ value: a.id, label: a.name })), get: () => L.anim, set: (v) => { L.anim = v; apply(); } }),
      selectRow('Darken', { options: [0, 20, 35, 50, 65].map((n) => ({ value: String(n), label: n ? n + '%' : 'None' })), get: () => L.dim, set: (v) => { L.dim = Number(v); apply(); } }),
      h('label', { class: 'switch' }, h('span', { text: 'All capital letters' }), checkbox(L.upper, (v) => { L.upper = v; apply(); })),
      h('label', { class: 'switch' }, h('span', { text: 'See-through (for OBS)' }), checkbox(L.clear, (v) => { L.clear = v; apply(); })),
    );
  }

  licensePanel() {
    const st = library().settings;
    const lic = h('input', { class: 'input', id: 'ccliLic', type: 'text', inputmode: 'numeric', maxlength: LIB_LIMITS.license, placeholder: 'Your church license number', value: st.license });
    lic.addEventListener('input', () => { st.license = lic.value.replace(/[^0-9A-Za-z-]/g, ''); this.saveLib(); this.send(); });
    return h('details', { class: 'look' },
      h('summary', { text: 'Song credits (CCLI)' }),
      h('p', { class: 'hint', text: 'If your church has a CCLI license, type its number here. Each song then shows a small credit line with its writers, copyright, and your license number.' }),
      h('div', { class: 'row' }, h('label', { for: 'ccliLic', text: 'License #' }), lic),
      selectRow('Show credits on', {
        options: [{ value: 'first', label: 'First slide of each song' }, { value: 'last', label: 'Last slide of each song' }, { value: 'off', label: "Don't show" }],
        get: () => st.credits, set: (v) => { st.credits = v; this.saveLib(); this.send(); this.renderSlides(); },
      }));
  }

  // ---------------------------------------------------------------- plan list
  renderPlan() {
    this.planList.textContent = '';
    if (!this.plan.items.length) {
      this.planList.append(h('div', { class: 'empty-state', text: 'Your plan is empty. Add a song or some words below.' }));
      return;
    }
    this.plan.items.forEach((it, i) => {
      const n = slidesFor(it).length;
      const isLive = it.id === this.live.itemId;
      const row = h('div', { class: 'pl-item' + (it.id === this.sel ? ' on' : '') + (isLive ? ' live' : ''), role: 'listitem' },
        h('button', { class: 'pl-main', type: 'button', onclick: () => { this.sel = it.id; this.editing = null; this.renderPlan(); this.renderSlides(); } },
          h('span', { class: 'pl-icon', text: it.type === 'song' ? '♪' : isVideoItem(it) ? '▶' : '¶', 'aria-hidden': 'true' }),
          h('span', { class: 'pl-txt' }, h('b', { text: itemTitle(it) }), h('small', { text: `${n} slide${n === 1 ? '' : 's'}${isLive ? ' · on screen' : ''}` }))),
        h('span', { class: 'pl-move' },
          h('button', { class: 'btn small ghost icon', type: 'button', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0, onclick: () => this.moveItem(i, -1), text: '↑' }),
          h('button', { class: 'btn small ghost icon', type: 'button', title: 'Move down', 'aria-label': 'Move down', disabled: i === this.plan.items.length - 1, onclick: () => this.moveItem(i, 1), text: '↓' })));
      this.planList.append(row);
    });
  }

  addItem(type) {
    if (type === 'song') {
      this.setLeft('library');
      toast(library().songs.length ? 'Pick a song and press + to add it, or make a new one.' : 'Make your first song with + New song.');
      return;
    }
    if (this.plan.items.length >= PLAN_LIMITS.items) { toast(`The plan can hold ${PLAN_LIMITS.items} items.`); return; }
    const it = { id: itemId(), type, title: '', text: '', media: '', yt: '', start: 0, loop: false, bg: null };
    const at = this.plan.items.findIndex((x) => x.id === this.sel);
    this.plan.items.splice(at < 0 ? this.plan.items.length : at + 1, 0, it);
    this.sel = it.id;
    this.editing = type === 'video' ? null : it.id;
    this.save();
    this.renderPlan();
    this.renderSlides();
    setTimeout(() => document.getElementById('itTitle')?.focus(), 30);
  }

  moveItem(i, d) {
    const a = this.plan.items;
    const j = i + d;
    if (j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]];
    this.save();
    this.renderPlan();
  }

  removeItem(id) {
    const before = JSON.parse(JSON.stringify(this.plan.items));
    const i = this.plan.items.findIndex((x) => x.id === id);
    const it = this.plan.items[i];
    this.plan.items.splice(i, 1);
    if (this.live.itemId === id) { this.live = { itemId: null, idx: -1 }; this.send(); }
    this.sel = this.plan.items[Math.max(0, i - 1)]?.id || null;
    this.editing = null;
    this.save();
    this.renderPlan();
    this.renderSlides();
    toast(`Removed “${itemTitle(it).slice(0, 30)}” from the plan.`, 'Undo', () => { this.plan.items = before; this.sel = id; this.save(); this.renderPlan(); this.renderSlides(); });
  }

  // ---------------------------------------------------------------- slides (middle)
  renderSlides() {
    const box = this.slidesBox;
    box.textContent = '';
    if (this.editSong) { this.renderSongEditor(songById(this.editSong)); return; }
    if (this.leftTab === 'library') { this.renderLibrarySong(songById(this.libSel)); return; }
    const it = this.item();
    if (!it) {
      box.append(h('div', { class: 'sl-empty' }, h('h2', { text: 'Pick something from your plan' }), h('p', { text: 'Or add a song or some words on the left.' })));
      return;
    }
    if (this.editing === it.id) { this.renderEditor(it); return; }
    if (isVideoItem(it)) { this.renderVideoItem(it); return; }
    const slides = slidesFor(it);
    const song = songFor(it);
    box.append(h('div', { class: 'col-head' },
      h('h2', { text: itemTitle(it) }),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn small ghost danger', type: 'button', text: 'Remove from plan', onclick: () => this.removeItem(it.id) }),
      it.type === 'song'
        ? (song ? h('button', { class: 'btn small', type: 'button', text: 'Edit song', onclick: () => { this.editSong = song.id; this.renderSlides(); } }) : null)
        : h('button', { class: 'btn small', type: 'button', text: 'Edit words', onclick: () => { this.editing = it.id; this.renderSlides(); } })));
    if (it.type === 'song' && !song) {
      box.append(h('div', { class: 'empty-state', text: 'This song was deleted from your library. Remove it from the plan, or open a backup that has it.' }));
      return;
    }
    if (!slides.length) {
      box.append(h('div', { class: 'empty-state', text: 'No words yet. Press Edit to add them.' }));
      return;
    }
    box.append(h('details', { class: 'more inner item-bg' },
      h('summary', {}, h('span', { text: 'Background for this item' }), h('small', { text: it.bg ? 'Its own background' : 'Same as the rest of the plan' })),
      this.itemLook(it)));
    box.append(h('p', { class: 'hint', text: 'Click a slide to show it on the projector.' }));
    box.append(this.slideGrid(slides, lookFor(this.plan, it), (i) => this.goLive(it.id, i)));
    this.markLive();
  }

  // A video in the plan: a file saved on this computer, or a YouTube link.
  renderVideoItem(it) {
    const box = this.slidesBox;
    const changed = () => { this.save(); this.renderPlan(); if (this.live.itemId === it.id) this.send(); else this.updateNext(); refreshCtl?.(); };
    let refreshCtl = null;
    const title = h('input', { class: 'input', id: 'itTitle', type: 'text', maxlength: PLAN_LIMITS.title, placeholder: it.type === 'youtube' ? 'YouTube video' : 'Video name', value: it.title });
    title.addEventListener('input', () => { it.title = title.value; changed(); });
    const srcSeg = h('div', { class: 'seg full', role: 'radiogroup', 'aria-label': 'Where the video comes from' },
      ...[['video', 'Video file'], ['youtube', 'YouTube link']].map(([v, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(it.type === v), text: l,
        onclick: () => { if (it.type !== v) { it.type = v; changed(); this.renderSlides(); } } })));
    let source;
    if (it.type === 'video') {
      source = h('div', {},
        mediaPicker({ kinds: ['video'], get: () => it.media, set: async (id) => {
          it.media = id;
          if (id && !it.title) { const m = await mediaInfo(id); it.title = m ? m.name : ''; title.value = it.title; }
          changed();
        } }),
        h('label', { class: 'switch' }, h('span', { text: 'Play it over and over (loop)' }), checkbox(it.loop, (v) => { it.loop = v; changed(); })));
    } else {
      const url = h('input', { class: 'input', id: 'ytUrl', type: 'url', inputmode: 'url', placeholder: 'Paste the YouTube link here', value: it.yt ? `https://youtu.be/${it.yt}${it.start ? '?t=' + it.start : ''}` : '' });
      const thumb = h('div', { class: 'yt-thumb' });
      const showThumb = () => { thumb.replaceChildren(it.yt ? h('img', { src: `https://i.ytimg.com/vi/${it.yt}/hqdefault.jpg`, alt: 'Video preview', referrerpolicy: 'no-referrer' }) : h('span', { class: 'hint', text: 'The video preview shows here.' })); };
      const msg = h('p', { class: 'hint' });
      url.addEventListener('input', () => {
        const id = youtubeId(url.value);
        msg.textContent = url.value.trim() && !id ? "That doesn't look like a YouTube link. It should look like youtube.com/watch?v=… or youtu.be/…" : '';
        if (id !== it.yt || youtubeStart(url.value) !== it.start) { it.yt = id; it.start = id ? youtubeStart(url.value) : 0; changed(); showThumb(); }
      });
      showThumb();
      source = h('div', {},
        h('div', { class: 'row stack' }, h('label', { for: 'ytUrl', text: 'YouTube link' }), url), msg, thumb,
        h('p', { class: 'hint', text: 'Needs internet. YouTube may show an ad first, and some videos can only be played on YouTube itself. For Sunday morning, a saved video file is the safest choice.' }));
    }
    const ready = () => (it.type === 'youtube' ? !!it.yt : !!it.media);
    const isLive = this.live.itemId === it.id;
    this.vStatusEl = h('p', { class: 'video-status' });
    const playB = h('button', { class: 'btn primary', type: 'button', onclick: () => this.videoCmd(isLive ? 'play' : 'go', it) }, h('span', { text: isLive ? '▶ Play' : '▶ Play on screen' }));
    const pauseB = h('button', { class: 'btn', type: 'button', onclick: () => this.videoCmd('pause') }, h('span', { text: '❚❚ Pause' }));
    const againB = h('button', { class: 'btn', type: 'button', onclick: () => this.videoCmd('restart') }, h('span', { text: '↺ Start over' }));
    refreshCtl = () => { playB.disabled = !ready(); pauseB.disabled = againB.disabled = !ready() || !isLive; };
    refreshCtl();
    box.append(
      h('div', { class: 'col-head' }, h('h2', { text: itemTitle(it) }), h('span', { class: 'spacer' }),
        h('button', { class: 'btn small ghost danger', type: 'button', text: 'Remove from plan', onclick: () => this.removeItem(it.id) })),
      h('div', { class: 'video-item' },
        h('div', { class: 'row stack' }, h('label', { for: 'itTitle', text: 'Name in the plan' }), title),
        srcSeg, source),
      h('div', { class: 'video-ctl' }, playB, pauseB, againB),
      this.vStatusEl,
    );
    this.updateVideoStatus();
  }

  updateVideoStatus() {
    const el = this.vStatusEl;
    if (!el || !el.isConnected) return;
    const it = this.item();
    if (!it || this.live.itemId !== it.id) { el.textContent = 'Press Play on screen to show this video on the projector. Press P to play or pause.'; return; }
    const st = this.vStatus;
    el.textContent = st && st.err ? st.err : this.vPlaying ? 'Playing on the projector.' : 'Paused on the projector.';
  }

  // Background for one song or set of words: the plan's look, or its own.
  itemLook(it) {
    const L = this.plan.look;
    const changed = () => { this.save(); if (this.live.itemId === it.id) this.send(); else this.updateNext(); this.renderSlides(); };
    const bg = selectRow('Background', {
      options: sceneGroups([{ group: 'Same as the rest', items: [{ value: '', label: 'Plan background' }] }]),
      get: () => (it.bg ? it.bg.scene : ''),
      set: (v) => {
        const from = it.bg || L;
        it.bg = v ? { scene: v, palette: from.palette, base: from.base, c1: from.c1, c2: from.c2, c3: from.c3, media: from.media || '' } : null;
        changed();
      },
    });
    const colors = it.bg ? selectRow('Colors', {
      options: PALETTES.map((p) => ({ value: p.id, label: p.name })).concat(it.bg.palette === 'custom' ? [{ value: 'custom', label: 'Custom' }] : []),
      get: () => it.bg.palette,
      set: (v) => { const p = PALETTES.find((x) => x.id === v); if (p) Object.assign(it.bg, { palette: p.id, base: p.base, c1: p.c1, c2: p.c2, c3: p.c3 }); changed(); },
    }) : null;
    const all = h('button', { class: 'btn small', type: 'button', text: 'Use on everything in the plan', onclick: () => {
      const before = JSON.parse(JSON.stringify(this.plan));
      if (it.bg) Object.assign(L, it.bg);
      this.plan.items.forEach((x) => { x.bg = null; });
      this.save(); this.send(); this.renderSlides();
      toast('Everything in the plan now uses this background.', 'Undo', () => { this.plan = cleanPlan(before); this.save(); this.build(); });
    } });
    const pick = it.bg && it.bg.scene === 'photo' ? mediaPicker({ get: () => it.bg.media, set: (id) => { it.bg.media = id; changed(); } }) : null;
    return h('div', { class: 'item-look' }, bg, pick, pick ? null : colors, h('div', { class: 'btn-row' }, all));
  }

  // A song picked in the library: its slides, and buttons to add or edit it.
  renderLibrarySong(song) {
    const box = this.slidesBox;
    if (!song) {
      box.append(h('div', { class: 'sl-empty' }, h('h2', { text: 'Your song library' }), h('p', { text: 'Pick a song on the left to see its slides, or press + New song.' })));
      return;
    }
    const slides = songSlides(song);
    box.append(
      h('div', { class: 'col-head' }, h('h2', { text: song.title || 'Untitled song' }), h('span', { class: 'spacer' }),
        h('button', { class: 'btn small', type: 'button', text: 'Edit song', onclick: () => { this.editSong = song.id; this.renderSlides(); } }),
        h('button', { class: 'btn small primary', type: 'button', text: '+ Add to service plan', onclick: () => this.addSongToPlan(song.id) })),
      h('p', { class: 'hint', text: song.author || ' ' }),
      this.slideGrid(slides, this.plan.look, null),
    );
  }

  slideGrid(slides, look, onPick) {
    if (!slides.length) return h('div', { class: 'empty-state', text: 'No words yet.' });
    const grid = h('div', { class: 'sl-grid' + (onPick ? '' : ' static') });
    slides.forEach((s, i) => {
      grid.append(h(onPick ? 'button' : 'div', { class: 'sl-card', type: onPick ? 'button' : undefined, 'data-i': i, style: { background: `linear-gradient(160deg, ${look.c1}66, ${look.base} 72%)` }, onclick: onPick ? () => onPick(i) : undefined },
        h('span', { class: 'sl-num', text: String(i + 1) + (s.label ? ' · ' + s.label : '') }),
        h('span', { class: 'sl-text', text: s.text }),
        s.credit ? h('span', { class: 'sl-credit', text: 'Credit line' }) : null));
    });
    return grid;
  }

  // Add or change a song in the library. Paste the whole song and it makes the slides.
  renderSongEditor(song) {
    const box = this.slidesBox;
    if (!song) { this.editSong = null; this.renderSlides(); return; }
    const field = (id, label, key, max, ph) => {
      const i = h('input', { class: 'input', id, type: 'text', maxlength: max, placeholder: ph });
      i.value = song[key];
      i.addEventListener('input', () => { song[key] = key === 'ccli' ? i.value.replace(/[^0-9]/g, '') : i.value; changed(); });
      return [h('div', { class: 'row stack' }, h('label', { for: id, text: label }), i), i];
    };
    const [titleRow, titleIn] = field('sgTitle', 'Song name', 'title', LIB_LIMITS.title, 'Song name');
    const [authRow, authIn] = field('sgAuthor', 'Writers', 'author', LIB_LIMITS.meta, 'Who wrote it');
    const [copyRow, copyIn] = field('sgCopy', 'Copyright', 'copyright', LIB_LIMITS.meta, 'Like © 2020 Song Company');
    const [ccliRow, ccliIn] = field('sgCcli', 'CCLI song #', 'ccli', 20, 'Optional');
    const text = h('textarea', { class: 'input lyrics', id: 'sgText', rows: 14, maxlength: LIB_LIMITS.text,
      placeholder: 'Paste the whole song here.\n\nLeave a blank line between parts.\nWrite Verse 1, Chorus, or Bridge on its own line to label a part.\n\nIf you paste from SongSelect, the song name, writers, and copyright fill in by themselves.' });
    text.value = song.text;
    const preview = h('div', { class: 'sg-preview' });
    const count = h('b', { class: 'sg-count' });
    const changed = () => {
      this.saveLib();
      const slides = songSlides(song);
      count.textContent = `${slides.length} slide${slides.length === 1 ? '' : 's'}`;
      preview.replaceChildren(this.slideGrid(slides, this.plan.look, null));
      this.updateNext();
      const live = this.item(this.live.itemId);
      if (live && live.songId === song.id) this.send();
    };
    text.addEventListener('input', () => { song.text = text.value; changed(); });
    text.addEventListener('paste', (e) => {
      const raw = e.clipboardData?.getData('text');
      if (!raw || text.value.trim()) return; // only clean up a fresh paste into an empty box
      e.preventDefault();
      const f = parsePasted(raw);
      text.value = song.text = f.text;
      const filled = [];
      if (f.title && !song.title) { song.title = titleIn.value = f.title; filled.push('name'); }
      if (f.author && !song.author) { song.author = authIn.value = f.author; filled.push('writers'); }
      if (f.copyright && !song.copyright) { song.copyright = copyIn.value = f.copyright; filled.push('copyright'); }
      if (f.ccli && !song.ccli) { song.ccli = ccliIn.value = f.ccli; filled.push('CCLI song #'); }
      if (f.license && !library().settings.license) { library().settings.license = f.license; const li = document.getElementById('ccliLic'); if (li) li.value = f.license; filled.push('license #'); }
      changed();
      if (filled.length) toast(`Filled in the ${filled.join(', ')} for you. Check that they look right.`);
    });
    const breakBtn = h('button', { class: 'btn small', type: 'button', text: 'Start a new slide here', title: 'Puts a blank line where your cursor is',
      onclick: () => {
        const p = text.selectionStart ?? text.value.length;
        const before = text.value.slice(0, p).replace(/\s+$/, ''), after = text.value.slice(p).replace(/^\s+/, '');
        text.value = song.text = before + '\n\n' + after;
        text.focus();
        text.selectionStart = text.selectionEnd = before.length + 2;
        changed();
      } });
    const linesSeg = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Lines on each slide' },
      ...[2, 3, 4, 5, 6].map((n) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(song.lines === n), text: String(n),
        onclick: (e) => { song.lines = n; e.currentTarget.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === e.currentTarget))); changed(); } })));
    const modeSeg = h('div', { class: 'seg full', role: 'radiogroup', 'aria-label': 'How slides are made' },
      ...[['auto', 'Make the slides for me'], ['manual', "I'll set the breaks"]].map(([v, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(song.split === v), text: l,
        onclick: () => { song.split = v; changed(); this.renderSlides(); } })));
    const inPlan = this.plan.items.filter((x) => x.songId === song.id).length;
    box.append(
      h('div', { class: 'col-head' }, h('h2', { text: song.title ? 'Edit song' : 'New song' }), h('span', { class: 'spacer' }),
        h('button', { class: 'btn small ghost danger', type: 'button', text: 'Delete from library', onclick: () => this.deleteSong(song.id) }),
        this.leftTab === 'library' ? h('button', { class: 'btn small', type: 'button', text: '+ Add to service plan', onclick: () => this.addSongToPlan(song.id) }) : null,
        h('button', { class: 'btn small primary', type: 'button', text: 'Done', onclick: () => this.closeSongEditor(song) })),
      h('p', { class: 'hint', text: inPlan ? 'Saved as you type. Changes update this song everywhere it is used.' : 'Saved as you type.' }),
      h('div', { class: 'sg-grid' },
        h('div', { class: 'sg-left' },
          titleRow, h('div', { class: 'pair' }, authRow, ccliRow), copyRow,
          h('div', { class: 'row stack' }, h('label', { for: 'sgText', text: 'Words' }), text),
          h('div', { class: 'btn-row' }, breakBtn)),
        h('div', { class: 'sg-right' },
          h('div', { class: 'row stack' }, h('span', { class: 'lab', text: 'Slides' }), modeSeg),
          song.split === 'auto'
            ? h('div', { class: 'row' }, h('span', { class: 'lab', text: 'Lines per slide' }), linesSeg)
            : h('p', { class: 'hint', text: 'Each blank line in the words starts a new slide, exactly where you put it.' }),
          h('div', { class: 'sg-count-row' }, count, h('span', { class: 'hint', text: 'Here is how it will look:' })),
          preview)),
    );
    changed();
  }

  renderEditor(it) {
    const box = this.slidesBox;
    const isSong = it.type === 'song';
    const title = h('input', { class: 'input', id: 'itTitle', type: 'text', maxlength: PLAN_LIMITS.title, placeholder: isSong ? 'Song name' : 'Name (like Welcome or Sermon notes)' });
    title.value = it.title;
    const text = h('textarea', { class: 'input lyrics', id: 'itText', rows: 16, maxlength: PLAN_LIMITS.text,
      placeholder: isSong
        ? 'Paste the words here.\n\nLeave a blank line between verses.\nEach blank line starts a new slide.\n\nYou can write Verse 1, Chorus, or Bridge on its own line above a part to label it.'
        : 'Type your words here.\n\nLeave a blank line to start a new slide.' });
    text.value = it.text;
    const count = h('span', { class: 'hint' });
    const upd = () => { it.title = title.value; it.text = text.value; const n = slidesFor(it).length; count.textContent = `${n} slide${n === 1 ? '' : 's'}`; this.save(); this.renderPlan(); };
    title.addEventListener('input', upd);
    text.addEventListener('input', upd);
    upd();
    box.append(
      h('div', { class: 'col-head' }, h('h2', { text: isSong ? 'Song words' : 'Words' }), h('span', { class: 'spacer' }),
        h('button', { class: 'btn small ghost danger', type: 'button', text: 'Remove from plan', onclick: () => this.removeItem(it.id) }),
        h('button', { class: 'btn small primary', type: 'button', text: 'Done', onclick: () => { this.editing = null; this.renderSlides(); if (this.live.itemId === it.id) this.send(); } })),
      h('div', { class: 'row stack' }, h('label', { for: 'itTitle', text: 'Name' }), title),
      h('div', { class: 'row stack' }, h('label', { for: 'itText', text: isSong ? 'Words (a blank line starts a new slide)' : 'Words' }), text),
      h('div', { class: 'ed-foot' }, count,
        isSong ? h('span', { class: 'hint', text: 'Long verses are split into slides of up to 4 lines. Only show songs your church is licensed to use (for example, through CCLI).' }) : null),
    );
  }

  markLive() {
    if (this.leftTab !== 'plan' || this.editSong) { if (this.leftTab === 'plan') this.renderPlan(); return; }
    this.slidesBox.querySelectorAll('.sl-card').forEach((c) => {
      const on = this.sel === this.live.itemId && Number(c.dataset.i) === this.live.idx;
      c.classList.toggle('live', on);
      if (on) c.scrollIntoView({ block: 'nearest' });
    });
    this.renderPlan();
  }

  updateNext() {
    const slides = this.liveSlides();
    let next = slides[this.live.idx + 1];
    let note = '';
    let nextItem = this.item(this.live.itemId);
    if (!next && this.live.itemId) {
      const items = this.plan.items;
      const k = items.findIndex((x) => x.id === this.live.itemId) + 1;
      if (items[k]) { next = slidesFor(items[k])[0]; note = itemTitle(items[k]); nextItem = items[k]; }
    }
    if (!this.live.itemId) { nextItem = this.item(); next = slidesFor(nextItem)[0]; }
    this.nextView.setLook(lookFor(this.plan, nextItem));
    this.nextView.show({ text: next ? next.text : '', credit: next ? next.credit : '' });
    this.nextLabel.textContent = next ? (note ? 'Starts ' + note : next.label || '') : 'End of plan';
    const it = this.item(this.live.itemId);
    this.liveLabel.textContent = this.screen === 'countdown' ? 'Countdown' : this.black ? 'Black screen is on' : this.clear ? 'Words are cleared' : it ? `${itemTitle(it)} · ${this.live.idx + 1} of ${slides.length}` : 'Nothing showing yet';
  }

  updateButtons() {
    this.blackBtn.classList.toggle('on', this.black);
    this.blackBtn.setAttribute('aria-pressed', String(this.black));
    this.clearBtn.classList.toggle('on', this.clear);
    this.clearBtn.setAttribute('aria-pressed', String(this.clear));
  }

  // ---------------------------------------------------------------- backup file
  exportPlan() {
    const data = { kind: 'kairos-backup', v: 1, saved: new Date().toISOString(), library: library(), plan: this.plan };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const day = new Date().toISOString().slice(0, 10);
    const a = h('a', { href: URL.createObjectURL(blob), download: `kairos-backup-${day}.json` });
    library().settings.lastBackup = Date.now();
    saveLibrary();
    this.updateBackupNote();
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Backup file saved. Keep it somewhere safe, like a USB drive or cloud folder.');
  }

  importPlan() {
    const input = h('input', { type: 'file', accept: '.json,application/json' });
    input.onchange = async () => {
      const f = input.files[0];
      if (!f) return;
      if (f.size > 9000000) { toast('That file is too big to be a Kairos backup.'); return; }
      try {
        const prev = this.plan;
        const prevLib = JSON.parse(JSON.stringify(library()));
        const data = JSON.parse(await f.text());
        if (data && data.kind === 'kairos-backup') {
          // Songs from the file are added to the ones already here (same song = replaced).
          const incoming = cleanLibrary(data.library);
          const lib = library();
          for (const s of incoming.songs) {
            const i = lib.songs.findIndex((x) => x.id === s.id);
            if (i >= 0) lib.songs[i] = s; else lib.songs.push(s);
          }
          if (incoming.settings.license && !lib.settings.license) lib.settings.license = incoming.settings.license;
          saveLibrary();
          this.plan = cleanPlan(data.plan);
        } else this.plan = cleanPlan(data);
        migratePlan(this.plan);
        this.sel = this.plan.items[0]?.id || null;
        this.live = { itemId: null, idx: -1 };
        this.save();
        this.build();
        toast(`Opened ${library().songs.length} songs and a plan with ${this.plan.items.length} items.`, 'Undo', () => { setLibrary(prevLib); this.plan = prev; this.save(); this.build(); });
      } catch { toast("That file didn't open. Make sure it's a Kairos backup file."); }
    };
    input.click();
  }

  show() { this.root.hidden = false; this.send(); }
  hide() { this.root.hidden = true; this.liveView.stop(); this.nextView.stop(); }
}

function checkbox(val, set) {
  const c = h('input', { type: 'checkbox', role: 'switch' });
  c.checked = !!val;
  c.addEventListener('change', () => set(c.checked));
  return c;
}

function gearIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  for (const d of ['M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z']) {
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); s.append(p);
  }
  return s;
}

function svgIcon(name = 'screen') {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  const paths = {
    screen: ['M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M8 21h8M12 17v4'],
    clock: ['M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'M12 9v4l2.5 2', 'M10 2h4'],
    music: ['M9 18V5l12-2v13', 'M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M18 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  }[name] || [];
  for (const d of paths) { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); s.append(p); }
  return s;
}

// ---------------------------------------------------------------- projector window
export class Projector {
  constructor(root) {
    this.root = root;
    root.textContent = '';
    const stage = h('div', { class: 'out-stage' });
    const hint = h('div', { class: 'out-hint' }, h('b', { text: 'Projector screen' }), h('span', { text: 'Press F or double-click for full screen. Control everything from the Worship window.' }));
    root.append(stage, hint);
    this.hint = hint;
    this.view = new LiveView(stage, { animate: true });
    // The countdown layer: same design as the countdown maker, updated live when it changes there.
    this.cdBox = h('div', { class: 'out-countdown', hidden: true });
    root.insertBefore(this.cdBox, hint);
    this.vidBox = h('div', { class: 'out-video', hidden: true });
    root.insertBefore(this.vidBox, hint);
    window.addEventListener('message', (e) => this.onYt(e));
    root.addEventListener('pointerdown', () => { if (this.vEl && this.vEl.tagName === 'VIDEO' && this.vEl.muted) { this.vEl.muted = false; this.report(''); } });
    this.screen = 'words';
    window.addEventListener('storage', (e) => { if (e.key === 'kairos.draft.v1' && this.screen === 'countdown') this.loadCountdown(); });
    root.addEventListener('pointerdown', () => unlockAudio());
    this.view.setLook(cleanPlan({}).look);
    this.chan = 'BroadcastChannel' in window ? new BroadcastChannel(CHANNEL) : null;
    if (this.chan) {
      this.chan.onmessage = (e) => {
        const d = e.data;
        if (!d || d.type !== 'state') return;
        this.setScreen(d.screen === 'countdown' ? 'countdown' : 'words');
        this.applyVideo(this.screen === 'countdown' ? null : d.video, !!d.black);
        if (this.screen === 'countdown') return;
        const look = cleanPlan({ look: d.look }).look;
        const key = JSON.stringify(look);
        if (key !== this.lookKey) { this.lookKey = key; this.view.setLook(look); }
        document.documentElement.classList.toggle('see-through', look.clear);
        this.view.show({ text: typeof d.text === 'string' ? d.text.slice(0, 2000) : '', credit: typeof d.credit === 'string' ? d.credit.slice(0, 600) : '', black: !!d.black, clear: !!d.clear });
      };
      this.chan.postMessage({ type: 'hello' });
    }
    document.title = 'Kairos projector';
    const fs = () => {
      const de = document.documentElement;
      if (document.fullscreenElement) document.exitFullscreen?.();
      else (de.requestFullscreen || de.webkitRequestFullscreen)?.call(de);
    };
    document.addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'f') { e.preventDefault(); fs(); } });
    root.ondblclick = fs;
    const poke = () => { root.classList.remove('idle'); clearTimeout(this.t); this.t = setTimeout(() => root.classList.add('idle'), 3000); };
    root.onpointermove = poke;
    poke();
    if ('wakeLock' in navigator) navigator.wakeLock.request('screen').catch(() => {});
  }

  // ---- video on the projector
  report(err) {
    const v = this.vEl;
    const msg = { type: 'vstatus', err: err || '' };
    if (v && v.tagName === 'VIDEO') Object.assign(msg, { t: v.currentTime, dur: Number.isFinite(v.duration) ? v.duration : 0 });
    else if (this.yt) Object.assign(msg, { t: this.yt.t || 0, dur: this.yt.dur || 0 });
    try { this.chan?.postMessage(msg); } catch { /* closed */ }
  }

  ytCmd(func, args = []) {
    try { this.vEl?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), 'https://www.youtube-nocookie.com'); } catch { /* not ready */ }
  }

  onYt(e) {
    if (e.origin !== 'https://www.youtube-nocookie.com' || !this.yt || !this.vEl || e.source !== this.vEl.contentWindow) return;
    let d;
    try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
    if (!d || typeof d !== 'object') return;
    if (d.event === 'onReady' || d.event === 'initialDelivery') this.ytApply();
    if (d.event === 'onError') { this.report("YouTube won't let this video play outside YouTube. Try another video, or use a saved video file."); return; }
    const info = d.info && typeof d.info === 'object' ? d.info : null;
    if (!info) return;
    if (typeof info.currentTime === 'number') this.yt.t = info.currentTime;
    if (typeof info.duration === 'number') this.yt.dur = info.duration;
    if (typeof info.playerState === 'number') this.yt.state = info.playerState;
    const now = Date.now();
    if (now - (this.yt.sent || 0) > 700) { this.yt.sent = now; this.report(this.yt.blocked && this.yt.state !== 1 ? 'Click the projector window once so the video can play with sound.' : ''); }
  }

  ytApply() {
    const v = this.vState;
    if (!v || !this.yt) return;
    if (this.yt.seq !== v.seq) { this.yt.seq = v.seq; this.ytCmd('seekTo', [v.start || 0, true]); }
    this.ytCmd(v.playing ? 'playVideo' : 'pauseVideo');
  }

  async applyVideo(v, black) {
    const ok = v && typeof v === 'object' && (v.kind === 'yt' ? /^[\w-]{11}$/.test(v.ref) : /^m[a-z0-9]{6,30}$/.test(v.ref));
    this.vidBox.hidden = !ok || black;
    if (!ok) {
      if (this.vEl) { this.vEl.remove(); this.vEl = null; this.vKey = ''; this.yt = null; clearInterval(this.ytPoll); }
      this.vState = null;
      return;
    }
    v = { kind: v.kind, ref: v.ref, start: Math.max(0, Math.min(86400, Number(v.start) || 0)), loop: v.loop === true, playing: v.playing === true, seq: Number(v.seq) || 0 };
    this.vState = v;
    const key = v.kind + v.ref;
    if (key !== this.vKey) {
      this.vKey = key;
      this.vEl?.remove();
      this.vEl = null; this.yt = null; clearInterval(this.ytPoll);
      if (v.kind === 'file') {
        const url = await mediaUrl(v.ref);
        if (this.vKey !== key) return;
        if (!url) { this.report('That video file is not on this computer anymore.'); return; }
        const el = h('video', { class: 'out-vid', playsinline: true, preload: 'auto' });
        el.src = url;
        let last = 0;
        el.ontimeupdate = () => { const n = Date.now(); if (n - last > 700) { last = n; this.report(el.muted ? 'Click the projector window once to turn the sound on.' : ''); } };
        el.onended = () => this.report('');
        el.onerror = () => this.report("This video file can't be played. MP4 (H.264) works best.");
        this.vEl = el;
        this.vSeqDone = -1;
        this.vidBox.replaceChildren(el);
      } else {
        if (!navigator.onLine) { this.report('No internet right now, so YouTube videos cannot play. A saved video file works without internet.'); this.vidBox.hidden = true; this.vKey = ''; return; }
        const el = h('iframe', {
          class: 'out-yt', title: 'YouTube video', allow: 'autoplay; encrypted-media; picture-in-picture', referrerpolicy: 'strict-origin-when-cross-origin',
          src: `https://www.youtube-nocookie.com/embed/${v.ref}?autoplay=${v.playing ? 1 : 0}&controls=0&rel=0&playsinline=1&enablejsapi=1&start=${Math.floor(v.start)}&origin=${encodeURIComponent(location.origin)}`,
        });
        this.yt = { seq: v.seq, t: 0, dur: 0, state: -1 };
        el.addEventListener('load', () => {
          // Ask the YouTube player to tell us its time, so the control screen can show it.
          const hello = () => { try { el.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), 'https://www.youtube-nocookie.com'); } catch { /* ignore */ } };
          hello();
          clearInterval(this.ytPoll);
          this.ytPoll = setInterval(hello, 2000);
          setTimeout(() => { if (this.yt && this.vState?.playing && this.yt.state !== 1) { this.yt.blocked = true; this.report('Click the projector window once so the video can play with sound.'); } }, 4000);
        });
        this.vEl = el;
        this.vidBox.replaceChildren(el);
        return;
      }
    }
    if (v.kind === 'yt') { this.ytApply(); return; }
    const el = this.vEl;
    if (!el) return;
    el.loop = v.loop;
    if (this.vSeqDone !== v.seq) { this.vSeqDone = v.seq; try { el.currentTime = v.start; } catch { /* not loaded */ } }
    if (v.playing && !black) {
      el.play().catch((err) => {
        if (err && err.name === 'NotAllowedError') { el.muted = true; el.play().catch(() => {}); this.report('Click the projector window once to turn the sound on.'); }
      });
    } else el.pause();
  }

  setScreen(v) {
    if (v === this.screen) return;
    this.screen = v;
    const cd = v === 'countdown';
    if (cd) {
      this.view.show({ text: '', credit: '', black: false, clear: true });
      this.loadCountdown();
      this.cdBox.hidden = false;
      requestAnimationFrame(() => this.cdBox.classList.add('on'));
    } else {
      this.cdBox.classList.remove('on');
      document.documentElement.classList.remove('see-through');
      setTimeout(() => { if (this.screen !== 'countdown') { this.cdBox.hidden = true; this.cdStage?.stop(); clearInterval(this.cdLoop); } }, 600);
    }
  }

  loadCountdown() {
    const cfg = loadDraft() || sanitize({});
    if (!this.cdStage) {
      this.cdClock = new Clock();
      this.cdStage = new Stage(this.cdBox);
    }
    this.cdStage.onEnd = () => { if (cfg.end.chime) playChime(cfg.end.volume / 100); };
    this.cdStage.setConfig(cfg);
    this.cdStage.start();
    this.cdClock.sync(cfg.time, true);
    document.documentElement.classList.toggle('see-through', !!cfg.bg.clear);
    clearInterval(this.cdLoop);
    this.cdLoop = setInterval(() => this.cdStage.update(this.cdClock.remaining(cfg.time)), 100);
    this.cdStage.update(this.cdClock.remaining(cfg.time), true);
  }
}
