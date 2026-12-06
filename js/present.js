// Worship mode control screen ("Run the service"): the Schedule on the left,
// Pre-stage in the middle (get an item ready, click a slide to show it), and
// On stage on the right (exactly what the projector shows, with Next and Back).
import { h, selectRow, segRow, switchRow, rangeRow, studioMark, sortable } from './ui.js?v=2.16.0';
import { FONTS, PALETTES, ANIMS, sanitize } from './config.js?v=2.16.0';
import { sceneGroups, loadDraft } from './editor.js?v=2.16.0';
import { mediaPicker } from './mediaui.js?v=2.16.0';
import { richToolbar, migrateList, plainText } from './richtext.js?v=2.16.0';
import { mediaUrl, mediaInfo, exportMedia, importMedia, formatSize, cleanGroups } from './media.js?v=2.16.0';
import { openSlideImport } from './slideimport.js?v=2.16.0';
import { reguess, guessParts } from './songparts.js?v=2.16.0';
import { Stage, Clock, unlockAudio, playChime } from './render.js?v=2.16.0';
import {
  CHANNEL, PLAN_LIMITS, LIB_LIMITS, LiveView, slidesFor, loadPlan, savePlan, cleanPlan, itemId, lookFor, timerItem, replaceSlideText,
  library, setLibrary, saveLibrary, songById, songFor, itemTitle, isVideoItem, youtubeId, youtubeStart, songSlides, cleanSong, cleanLibrary, migratePlan, parsePasted,
} from './live.js?v=2.16.0';
import { logSongUse, songReport, reportCsv, songLog, mergeSongLog, today } from './songlog.js?v=2.16.0';
import { openFindSong } from './findsong.js?v=2.16.0';
import { openSchedules, openCheck } from './sunday.js?v=2.16.0';
import { keepWeek, savedDeckIds, repointSong, schedules, setSchedules } from './schedules.js?v=2.16.0';
import { searchYouTube, ytErrorText, youtubeSearchUrl, cleanKey, youtubeTitle } from './youtube.js?v=2.16.0';
import { updatesPanel } from './updates.js?v=2.16.0';
import { openHelp, startTour, tourDone, keysList } from './help.js?v=2.16.0';
import { FREE_VERSIONS, parseRef, refLabel, getVerses, listKeyBibles, errorText } from './bible.js?v=2.16.0';

const toast = (text, action, onAction) => window.dispatchEvent(new CustomEvent('kairos:toast', { detail: { text, action, onAction } }));
const DRAFT_KEY = 'kairos.draft.v1';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const fontOptions = Object.entries(FONTS).filter(([k]) => k !== 'greatvibes').map(([k, f]) => ({ value: k, label: f.name }));
// The regular YouTube player, so a signed-in YouTube Premium account can skip ads.
const YT_ORIGIN = 'https://www.youtube.com';
const YT_ORIGINS = ['https://www.youtube.com', 'https://www.youtube-nocookie.com'];
const KIND = { song: 'Song', text: 'Words', video: 'Video', youtube: 'YouTube video', timer: 'Countdown and announcements', verse: 'Bible verse', deck: 'Slides' };

export class Presenter {
  constructor(root) {
    this.root = root;
    this.plan = loadPlan();
    if (migratePlan(this.plan)) savePlan(this.plan);
    // Clear out pictures from imported decks that are no longer in the Schedule.
    // Decks in saved Schedules keep their pictures too.
    cleanGroups(new Set([...this.plan.items.filter((x) => x.type === 'deck').map((x) => x.id), ...savedDeckIds()])).catch(() => {});
    this.leftTab = 'plan';
    this.libSel = null;
    this.libQuery = '';
    try { this.libSort = localStorage.getItem('jericho.libsort') || 'az'; } catch { this.libSort = 'az'; }
    this.editSong = null;
    // Ask the browser to keep our saved songs, even when space runs low.
    navigator.storage?.persist?.().catch(() => {});
    this.live = { itemId: null, idx: -1 };
    // Before service: the Timer & Announcements show is on stage, if there is one.
    const t = this.plan.items.find((x) => x.type === 'timer');
    if (t && loadDraft()) this.live = { itemId: t.id, idx: 0 };
    this.screen = t && this.live.itemId === t.id ? 'countdown' : 'words';
    this.sel = this.live.itemId || this.plan.items[0]?.id || null;
    this.black = false;
    this.clear = false;
    this.logo = false;
    this.editing = null;
    this.quick = null; // the slide being fixed with ✎ Edit: { itemId, idx, draft }
    this.showBg = false;
    this.peers = { projector: 0, stage: 0 };
    this.chan = 'BroadcastChannel' in window ? new BroadcastChannel(CHANNEL) : null;
    this.vPlaying = false;
    this.vSeq = 0;
    this.vStatus = null;
    if (this.chan) this.chan.onmessage = (e) => {
      const d = e.data;
      if (!d) return;
      if (d.type === 'hello' || d.type === 'here') {
        if (d.role === 'lower') { this.send(); return; }
        const role = d.role === 'stage' ? 'stage' : 'projector';
        const was = this.peers[role];
        this.peers[role] = Date.now();
        if (role === 'projector') this.projReady = d.ready === true;
        if (d.type === 'hello' || !was) this.send();
        this.updatePeers();
      } else if (d.type === 'bye') { this.peers[d.role === 'stage' ? 'stage' : 'projector'] = 0; this.updatePeers(); }
      else if (d.type === 'vstatus') { this.vStatus = d; this.updateVideoStatus(); this.updateCaption(); }
      else if (d.type === 'vended') this.videoEnded(d.seq);
    };
    this.peerT = setInterval(() => this.updatePeers(), 3000);
    window.addEventListener('storage', (e) => { if (e.key === DRAFT_KEY && this.screen === 'countdown') this.loadMonCountdown(); });
    this.build();
    this.keys = (e) => this.onKey(e);
    document.addEventListener('keydown', this.keys);
  }

  // ---------------------------------------------------------------- state
  item(id = this.sel) { return this.plan.items.find((x) => x.id === id) || null; }
  liveSlides() { return slidesFor(this.item(this.live.itemId)); }
  liveSlide() { return this.liveSlides()[this.live.idx] || null; }

  // The slide that Next will show: the next one in this item, or the first one of the next item.
  nextInfo() {
    const items = this.plan.items;
    if (!this.live.itemId) {
      const it = this.item() || items[0];
      return { item: it || null, idx: 0, slide: slidesFor(it)[0] || null };
    }
    const slides = this.liveSlides();
    if (this.live.idx + 1 < slides.length) return { item: this.item(this.live.itemId), idx: this.live.idx + 1, slide: slides[this.live.idx + 1] };
    for (let k = items.findIndex((x) => x.id === this.live.itemId) + 1; k < items.length; k++) {
      const s = slidesFor(items[k]);
      if (s.length) return { item: items[k], idx: 0, slide: s[0] };
    }
    return { item: null, idx: -1, slide: null };
  }

  // One click on a slide only selects it (to look at it or fix a typo). Nothing changes on the
  // projector, and Up next stays the same, so Next keeps going in order.
  // Double-click (or double-tap) puts it on stage, and Up next follows on from there.
  // With the keyboard, press Enter on a selected slide. The cards get redrawn after the first
  // click, so the double-click is worked out by time.
  slideClick(e, it, i) {
    const now = Date.now();
    const p = this.pick;
    const same = p && p.itemId === it.id && p.idx === i;
    const fromKeys = e && e.detail === 0;
    if (same && (fromKeys || now - (this.pickT || 0) < 450)) { this.goLive(it.id, i); return; }
    const isLive = it.id === this.live.itemId && i === this.live.idx;
    this.pick = { itemId: it.id, idx: i };
    this.pickT = now;
    this.refreshCards();
    if (isLive) return;
    if (fromKeys) setTimeout(() => this.cardBox?.querySelector(`.ps-card[data-i="${i}"] .ps-face`)?.focus(), 0);
  }

  clearPick() {
    if (!this.pick) return false;
    this.pick = null;
    this.refreshCards();
    return true;
  }

  // What the projector shows. Logo and Black screen sit on top of everything, the timer show included.
  outScreen() { return this.screen === 'countdown' && !this.black && !this.logo ? 'countdown' : 'words'; }

  state() {
    const s = this.liveSlide();
    const lit = this.item(this.live.itemId);
    const video = isVideoItem(lit) && (lit.media || lit.yt)
      ? { kind: lit.type === 'youtube' ? 'yt' : 'file', ref: lit.type === 'youtube' ? lit.yt : lit.media, start: lit.start || 0, loop: !!lit.loop, playing: this.vPlaying, seq: this.vSeq }
      : null;
    const n = this.nextInfo();
    return {
      type: 'state', screen: this.screen, video,
      text: s && !s.timer ? s.text : '', sub: (s && s.sub) || '', credit: (s && s.credit) || '', pic: (s && s.pic) || '',
      black: this.black, clear: this.clear, logo: this.logo, logoId: library().settings.logo || '',
      look: lookFor(this.plan, lit),
      itemTitle: lit ? itemTitle(lit) : '', label: (s && s.label) || '',
      ...(this.testScreen ? { screen: 'words', video: null, black: false, clear: false, logo: false, pic: '', label: '',
        text: 'Can you read this\nfrom the back row?', sub: 'Jericho test screen · check that no edge is cut off', credit: 'If this line is cut off, the projector is zoomed in too far' } : {}),
      next: n.slide ? { text: n.slide.timer ? '' : n.slide.text, sub: n.slide.sub || '', pic: n.slide.pic || '', label: n.slide.label || '', itemTitle: n.item && n.item.id !== this.live.itemId ? itemTitle(n.item) : '' } : null,
    };
  }

  saveLib() {
    clearTimeout(this.libT);
    this.libT = setTimeout(() => { this.savedNote(saveLibrary()); }, 250);
  }

  save() {
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => { this.savedNote(savePlan(this.plan)); keepWeek(this.plan); }, 250);
  }

  savedNote(ok) {
    if (!this.saveEl) return;
    this.saveEl.textContent = ok ? '✓ Saved on this computer' : '⚠ Not saved. Use Settings → Backup.';
    this.saveEl.classList.toggle('bad', !ok);
    if (!ok) toast("Couldn't save on this computer. Use Settings → Backup so you don't lose your work.");
  }

  send() {
    const st = this.state();
    try { this.chan?.postMessage(st); } catch { /* window closed */ }
    this.liveView.setLook(st.look);
    this.liveView.show(st);
    this.syncLogo();
    this.syncMonCountdown();
    this.updateNext();
    this.updateButtons();
    this.updateCaption();
  }

  async syncLogo() {
    const id = library().settings.logo || '';
    if (id === this.logoId) return;
    this.logoId = id;
    const url = id ? await mediaUrl(id) : null;
    if (this.logoId !== id) return;
    this.liveView.setLogo(url);
    this.nextView.setLogo(null);
  }

  goLive(itemId, idx) {
    const it = this.item(itemId);
    const n = slidesFor(it).length;
    if (!n) return;
    const was = this.live.itemId;
    // Pre-stage follows the show, unless you're getting a different item ready.
    const follow = !was || this.sel === was;
    // A video that goes on stage (Next, Back, double-click, or Start) starts playing right away.
    if (isVideoItem(it) && itemId !== was) { this.vPlaying = true; this.vSeq++; this.vStatus = null; }
    else if (isVideoItem(it)) this.vPlaying = true;
    this.live = { itemId, idx: Math.max(0, Math.min(n - 1, idx)) };
    // A selected slide stays selected while you press Next, until it goes on stage itself.
    if (this.pick && this.pick.itemId === itemId && this.pick.idx === this.live.idx) this.pick = null;
    this.screen = it.type === 'timer' ? 'countdown' : 'words';
    this.clear = false;
    this.logo = false;
    this.black = false;
    if (it.type === 'song' && itemId !== was) logSongUse(songFor(it));
    this.send();
    if (follow && this.sel !== itemId) {
      this.sel = itemId;
      this.quick = null;
      this.editing = null;
    }
    // A different item went on stage: redraw Pre-stage so its banner and markers are right.
    if (itemId !== was && this.leftTab === 'plan' && !this.editSong && !this.editing) this.renderSlides();
    else this.refreshCards();
    this.renderPlan();
    this.followLive();
  }

  step(d) {
    if (!this.live.itemId) { const n = this.nextInfo(); if (n.item) this.goLive(n.item.id, 0); return; }
    const n = this.liveSlides().length;
    const j = this.live.idx + d;
    if (j >= 0 && j < n) { this.goLive(this.live.itemId, j); return; }
    // Past the end of an item: go on to the next item in the Schedule (or back to the last one).
    const items = this.plan.items;
    for (let k = items.findIndex((x) => x.id === this.live.itemId) + d; k >= 0 && k < items.length; k += d) {
      const nn = slidesFor(items[k]).length;
      if (nn) { this.goLive(items[k].id, d > 0 ? 0 : nn - 1); return; }
    }
  }

  // Keep the slide that's on stage in view in Pre-stage.
  followLive() {
    if (this.sel !== this.live.itemId || !this.psScroll) return;
    const card = this.psScroll.querySelector(`.ps-card[data-i="${this.live.idx}"]`);
    if (!card) return;
    requestAnimationFrame(() => this.psScroll.scrollTo({ top: Math.max(0, card.offsetTop - 12), behavior: reduced() ? 'auto' : 'smooth' }));
  }

  // The small copy of the timer show on the On stage monitor.
  syncMonCountdown() {
    const on = this.outScreen() === 'countdown';
    this.cdMon.hidden = !on;
    if (on && !this.cdRunning) this.loadMonCountdown();
    if (!on && this.cdRunning) { this.cdRunning = false; this.cdStage?.stop(); clearInterval(this.cdLoop); }
  }

  loadMonCountdown() {
    if (this.outScreen() !== 'countdown') return;
    const cfg = loadDraft() || sanitize({});
    if (!this.cdStage) { this.cdClock = new Clock(); this.cdStage = new Stage(this.cdMon); }
    this.cdStage.setConfig(cfg);
    this.cdStage.start();
    this.cdClock.sync(cfg.time, true);
    clearInterval(this.cdLoop);
    this.cdLeft = this.cdClock.remaining(cfg.time);
    this.cdLoop = setInterval(() => {
      const left = this.cdClock.remaining(cfg.time);
      this.cdStage.update(left);
      // The countdown just hit zero: go on to the next item (like the first song), if that's turned on.
      const was = this.cdLeft;
      this.cdLeft = left;
      if (was > 0 && left <= 0 && this.plan.autoNext !== false && this.item(this.live.itemId)?.type === 'timer' && this.nextInfo().item) {
        this.step(1);
        toast('The countdown hit zero, so Jericho went on to the next item.');
      }
    }, 250);
    this.cdStage.update(this.cdLeft, true);
    this.cdRunning = true;
  }

  // A video on the projector got to its end. Go on to the next item by itself, if that's on.
  // If the next item is a video too, it starts playing right away.
  videoEnded(seq) {
    const it = this.item(this.live.itemId);
    if (!isVideoItem(it) || seq !== this.vSeq || this.vEndedSeq === seq) return;
    this.vEndedSeq = seq;
    if (it.loop) return;
    if (it.stay || !this.nextInfo().item) { this.vPlaying = false; this.updateVideoStatus(); this.refreshCards(); return; }
    const next = this.nextInfo().item;
    this.step(1);
    toast(isVideoItem(next) ? `The video ended, so “${itemTitle(next).slice(0, 40)}” started playing.` : 'The video ended, so Jericho went on to the next item.');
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
  // The first time someone opens the livestream bar, remind them about the streaming license.
  streamNote() {
    try { if (localStorage.getItem('jericho.streamnote.v1')) return; localStorage.setItem('jericho.streamnote.v1', '1'); } catch { /* private mode */ }
    toast('Heads up: song words on a livestream need a CCLI Streaming License, an add-on to your church license.', 'Learn more', () => this.openSettings('license'));
  }

  toggleLogo() {
    if (!library().settings.logo) {
      toast('Add your church logo first. It’s in Settings → Church setup.', 'Open Settings', () => this.openSettings('church'));
      return;
    }
    this.logo = !this.logo;
    this.send();
  }

  onKey(e) {
    if (this.root.hidden) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const l = k.toLowerCase();
    if (k === 'ArrowRight' || k === 'ArrowDown' || k === ' ' || k === 'PageDown') { e.preventDefault(); this.step(1); }
    else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp') { e.preventDefault(); this.step(-1); }
    else if (k === 'Escape' && this.pick) { if (this.clearPick()) e.preventDefault(); }
    else if (l === 'b') { e.preventDefault(); this.toggleBlack(); }
    else if (l === 'h' || l === 'c') { e.preventDefault(); this.toggleClear(); }
    else if (l === 'l') { e.preventDefault(); this.toggleLogo(); }
    else if (l === 'p' && isVideoItem(this.item(this.live.itemId))) { e.preventDefault(); this.videoCmd('toggle'); }
  }

  // ---------------------------------------------------------------- projector and stage windows
  async openOutput(kind = 'projector') {
    if (kind === 'lower') {
      const w = window.open('./#lower', 'jerichoLower', 'popup,width=1280,height=720');
      if (!w) { toast('Your browser blocked the livestream window. Allow pop-ups for this site, then try again.'); return; }
      toast('Livestream bar opened. In OBS, add a Window Capture of it, then a Chroma Key filter. The steps are in that window.');
      setTimeout(() => this.send(), 600);
      return;
    }
    const stage = kind === 'stage';
    let features = 'popup,width=960,height=540';
    let moved = false;
    if (!stage && 'getScreenDetails' in window) {
      try {
        const sd = await window.getScreenDetails();
        const other = sd.screens.find((s) => s !== sd.currentScreen);
        if (other) {
          features = `popup,left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`;
          moved = true;
        }
      } catch { /* permission refused: use a normal window */ }
    }
    const w = window.open(stage ? './#stage' : './#output', stage ? 'jerichoStage' : 'kairosProjector', features);
    if (!w) { toast(`Your browser blocked the ${stage ? 'stage screen' : 'projector'} window. Allow pop-ups for this site, then try again.`); return; }
    if (stage) toast('Stage screen opened. Drag it to the TV the worship team sees, click it, and press F for full screen.');
    else toast(moved ? 'Projector opened on your second screen. Click it one time: it goes full screen and videos can play with sound. After that, run everything from here.'
      : 'Drag the new window to the projector screen, then click it one time. It goes full screen and videos can play with sound.');
    setTimeout(() => this.send(), 600);
  }

  updatePeers() {
    if (!this.projPill) return;
    const on = Date.now() - this.peers.projector < 10000;
    const wait = on && this.projReady === false;
    this.projPill.classList.toggle('on', on && !wait);
    this.projPill.classList.toggle('wait', wait);
    this.projPill.querySelector('span').textContent = wait ? 'Projector: click it once' : on ? 'Projector connected' : 'Projector not open';
    this.projPill.title = wait ? 'Click the projector window one time. It goes full screen, and videos can play with sound. After that, run everything from here.'
      : on ? 'The projector window is open and showing what’s on stage.' : 'Press Open projector to show the slides on the projector.';
    const st = Date.now() - this.peers.stage < 10000;
    this.stageBtn.querySelector('span').textContent = st ? 'Stage screen ✓' : 'Stage screen';
  }

  // ---------------------------------------------------------------- layout
  build() {
    const r = this.root;
    r.textContent = '';
    this.planList = h('ol', { class: 'pl-list sched-list' });
    sortable(this.planList, { items: '.pl-item', handle: '.pl-item', onMove: (from, to) => this.moveItemTo(from, to) });
    this.slidesBox = h('div', { class: 'ps-box' });
    const liveMon = h('div', { class: 'mon-screen' });
    const nextMon = h('div', { class: 'mon-screen' });
    this.cdMon = h('div', { class: 'mon-cd', hidden: true, 'aria-hidden': 'true' });
    this.cdRunning = false;
    this.liveView = new LiveView(liveMon, { animate: false });
    this.nextView = new LiveView(nextMon, { animate: false });
    this.logoId = undefined;
    this.nextLabel = h('span', { class: 'mon-note' });
    this.caption = h('span', { class: 'mon-note' });
    const tog = (label, key, fn) => h('button', { class: 'btn tog', type: 'button', onclick: fn, 'aria-pressed': 'false' }, h('span', { class: 'tog-check', 'aria-hidden': 'true', text: '✓' }), h('span', { text: label }), h('kbd', { text: key }));
    this.clearBtn = tog('Hide words', 'H', () => this.toggleClear());
    this.blackBtn = tog('Black screen', 'B', () => this.toggleBlack());
    this.logoBtn = tog('Logo', 'L', () => this.toggleLogo());
    this.projPill = h('span', { class: 'proj-pill', role: 'status' }, h('i', { 'aria-hidden': 'true' }), h('span', { text: 'Projector not open' }));
    this.stageBtn = h('button', { class: 'btn ghost', type: 'button', title: 'A second window for a TV the worship team can see: words now, words next, and the time', onclick: () => this.openOutput('stage') }, svgIcon('stage'), h('span', { text: 'Stage screen' }));
    this.saveEl = h('span', { class: 'saved-note', text: '✓ Saved on this computer' });
    const church = library().settings.church;
    this.findBtn = h('button', { class: 'btn primary find-btn', type: 'button', onclick: () => this.findSong() }, svgIcon('search'), h('span', { text: 'Find a song online' }));
    this.openBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => this.openOutput() }, svgIcon('screen'), h('span', { text: 'Open projector' }));

    r.append(
      h('header', { class: 'topbar' },
        h('a', { class: 'brand', href: '#worship', 'aria-label': 'Jericho' }, jerichoMark(), h('div', { class: 'brand-stack' }, h('span', { text: 'Jericho' }), church ? h('small', { class: 'brand-church', text: church, title: church }) : '')),
        studioMark(),
        h('nav', { class: 'mode-switch', 'aria-label': 'Switch between Timer & Announcements and Worship' },
          h('a', { href: '#timer' }, svgIcon('clock'), h('span', { text: 'Timer & Announcements' })), h('a', { href: '#worship', 'aria-current': 'page' }, svgIcon('music'), h('span', { text: 'Worship' }))),
        h('div', { class: 'top-actions' },
          this.saveEl,
          this.projPill,
          h('button', { class: 'btn ghost install-btn', type: 'button', hidden: true, text: 'Install app' }),
          this.checkBtn = h('button', { class: 'btn ghost check-btn', type: 'button', title: 'Check the projector, clicker, and what works without internet', onclick: () => this.openCheck() }, svgIcon('check'), h('span', { text: 'Test setup' })),
          this.stageBtn,
          this.lowerBtn = h('button', { class: 'btn ghost', type: 'button', title: 'A lyrics bar for your livestream (OBS Window Capture)', onclick: () => { this.openOutput('lower'); this.streamNote(); } }, svgIcon('live'), h('span', { text: 'Livestream' })),
          h('button', { class: 'btn ghost', type: 'button', onclick: () => this.openSettings() }, gearIcon(), h('span', { text: 'Settings' })),
          h('button', { class: 'btn ghost icon help-btn', type: 'button', 'aria-label': 'Help', title: 'Help', text: '?', onclick: () => openHelp({ onTour: () => this.tour() }) }),
          this.openBtn,
        )),
      h('main', { class: 'pr-work' },
        this.schedCol = h('section', { class: 'pr-col pr-plan', 'aria-label': 'Schedule and song library' },
          h('div', { class: 'sched-head' }, h('h2', { text: 'Schedule' }), h('span', { class: 'hint', text: serviceDay() }),
            this.savedBtn = h('button', { class: 'btn small ghost saved-btn', type: 'button', title: 'Save this Schedule, or start from a saved one or last week’s', onclick: () => this.openSaved() }, svgIcon('folder'), h('span', { text: 'Saved' }))),
          this.leftTabs = h('div', { class: 'seg full left-tabs', role: 'tablist' },
            h('button', { type: 'button', role: 'tab', 'data-t': 'plan', onclick: () => this.setLeft('plan') }, 'Schedule'),
            h('button', { type: 'button', role: 'tab', 'data-t': 'library', onclick: () => this.setLeft('library') }, 'Song library')),
          this.leftBody = h('div', { class: 'left-body' }),
          h('div', { class: 'sched-foot' }, this.findBtn, this.addRow = h('div', { class: 'pl-add' }))),
        this.preCol = h('section', { class: 'pr-col pr-slides', 'aria-label': 'Pre-stage' }, this.slidesBox),
        this.monCol = h('section', { class: 'pr-col pr-mon', 'aria-label': 'On stage' },
          h('div', { class: 'mon-head big' }, h('h2', { class: 'live-dot', text: 'On stage' }), this.caption),
          h('div', { class: 'mon-wrap' }, liveMon, this.cdMon),
          h('div', { class: 'mon-ctl go' },
            h('button', { class: 'btn', type: 'button', 'aria-label': 'Back one slide', onclick: () => this.step(-1) }, h('span', { text: '◀ Back' })),
            h('button', { class: 'btn primary', type: 'button', 'aria-label': 'Next slide', onclick: () => this.step(1) }, h('span', { text: 'Next ▶' }))),
          h('div', { class: 'mon-ctl three' }, this.clearBtn, this.blackBtn, this.logoBtn),
          h('div', { class: 'mon small' }, h('div', { class: 'mon-head' }, h('b', { class: 'next-tag', text: 'Up next →' }), this.nextLabel), nextMon),
          h('p', { class: 'hint keys', text: 'Keys: Space or → next · ← back · H hide words · B black · L logo' }),
        )),
    );
    this.settingsDlg = this.buildSettings();
    r.append(this.settingsDlg);
    this.liveView.setLook(this.plan.look);
    this.nextView.setLook(this.plan.look);
    this.renderLeft();
    this.renderSlides();
    this.send();
    this.updatePeers();
    window.dispatchEvent(new Event('kairos:install-check'));
  }

  tour() {
    startTour([
      { el: () => this.schedCol, title: 'Your Schedule', text: 'Everything in your service, in order. Timer & Announcements is at the top, so your countdown and announcements play before service starts.' },
      { el: () => this.findBtn, title: 'Find a song online', text: 'Search for a song, check the words, and Jericho makes the slides for you, starting with a title slide.' },
      { el: () => this.addRow, title: 'Add verses, slides, and more', text: 'Press + Verse for a Bible verse: type something like John 3:16-18 and the slides are made for you. Press + Slides to bring in the pastor’s PowerPoint, a PDF, or slide pictures.' },
      { el: () => this.preCol, title: 'Pre-stage', text: 'Click any item in the Schedule to get it ready here. Click a slide to select it. Double-click it to put it on stage. See a typo? Press ✎ Edit on that slide, even while it’s live.' },
      { el: () => this.monCol, title: 'On stage', text: 'This is exactly what the projector shows. Press Next (or the Space bar) to go slide by slide. Up next shows what’s coming.' },
      { el: () => this.stageBtn, title: 'Stage screen', text: 'Opens a window for a TV the worship team can see: the words now in big letters, the next words smaller, and the time.' },
      { el: () => this.savedBtn, title: 'Saved Schedules', text: 'Save this Schedule with a name and start from it next week. Last week’s Schedule is kept here by itself too.' },
      { el: () => this.checkBtn, title: 'Test setup', text: 'Run this the night before or when you get to church. It checks your screens and clicker, and shows what works if the internet drops.' },
      { el: () => this.lowerBtn, title: 'Livestream lyrics bar', text: 'Opens a window with the words in a bar over a green background. Add it in OBS with Window Capture and a Chroma Key filter, and the lyrics sit on top of your camera shot.' },
      { el: () => this.openBtn, title: 'Open the projector', text: 'Opens the window for your projector. Drag it to the projector screen, click it, and press F for full screen. The ? button brings this tour back anytime.' },
    ]);
  }

  // ---------------------------------------------------------------- saved Schedules and setup check
  openSaved() {
    openSchedules({
      plan: () => this.plan,
      title: (it) => itemTitle(it),
      use: (plan, what) => this.useSchedule(plan, what),
    });
  }

  // Put a saved Schedule in place of this one (null = start fresh, keeping the timer show).
  useSchedule(plan, what) {
    const before = JSON.parse(JSON.stringify(this.plan));
    const next = plan ? cleanPlan(JSON.parse(JSON.stringify(plan))) : { ...cleanPlan(before), items: [] };
    if (!plan) next.items = before.items.filter((x) => x.type === 'timer');
    // Song items whose song was deleted from the library are left out.
    next.items = next.items.filter((x) => x.type !== 'song' || songById(x.songId));
    const apply = (p) => {
      this.plan = cleanPlan(p);
      this.live = { itemId: null, idx: -1 };
      this.screen = 'words';
      this.sel = this.plan.items[0]?.id || null;
      this.editing = null; this.quick = null; this.leftTab = 'plan';
      this.save(); this.renderLeft(); this.renderSlides(); this.send();
    };
    apply(next);
    toast(plan ? `Your Schedule now matches ${what.length > 40 ? 'the saved one' : '“' + what + '”'}.` : 'Started an empty Schedule.', 'Undo', () => apply(before));
  }

  openCheck() {
    openCheck({
      peers: () => ({ projector: Date.now() - this.peers.projector < 10000, stage: Date.now() - this.peers.stage < 10000 }),
      open: (kind) => this.openOutput(kind),
      test: (on) => { this.testScreen = on; this.send(); },
      items: () => this.plan.items,
      title: (it) => itemTitle(it),
      songOk: (it) => !!songFor(it),
    });
  }

  // ---------------------------------------------------------------- settings
  buildSettings() {
    const dlg = h('dialog', { class: 'dlg settings-dlg', 'aria-label': 'Settings' },
      h('div', { class: 'dlg-body' },
        h('div', { class: 'dlg-head' }, h('h2', { text: 'Settings' }), h('button', { class: 'btn ghost icon', type: 'button', 'aria-label': 'Close', text: '✕', onclick: () => dlg.close() })),
        this.churchPanel(),
        this.lookPanel(),
        this.biblePanel(),
        this.ytPanel(),
        this.licensePanel(),
        this.reportPanel(),
        this.backupPanel(),
        this.updatesDetails = updatesPanel(),
        h('details', { class: 'look' }, h('summary', { text: 'Keyboard shortcuts' }), keysList()),
        this.aboutDetails = this.aboutPanel(),
      ));
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    return dlg;
  }

  openSettings(open) {
    this.updateBackupNote();
    this.fillReport?.();
    if (open === 'church') this.churchDetails.open = true;
    if (open === 'license') this.licenseDetails.open = true;
    if (open === 'youtube') this.ytDetails.open = true;
    this.settingsDlg.showModal();
    if (open === 'youtube') setTimeout(() => this.ytDetails.scrollIntoView({ block: 'start' }), 30);
    if (open === 'updates') { this.updatesDetails.openTo(); setTimeout(() => this.updatesDetails.scrollIntoView({ block: 'start' }), 30); }
    if (open === 'license') setTimeout(() => this.licenseDetails.scrollIntoView({ block: 'start' }), 30);
  }

  // Plain reminders about what each church needs to show songs and verses. Not legal advice.
  licensePanel() {
    const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer', text });
    this.licenseDetails = h('details', { class: 'look license-panel' },
      h('summary', { text: 'Licenses and permissions' }),
      h('p', { class: 'hint', text: 'Jericho is free, but the songs and some Bible versions belong to their owners. Here’s what most churches need. Every church is responsible for its own licenses.' }),
      h('div', { class: 'lic-item' },
        h('b', { text: 'Song words on the screen' }),
        h('p', {}, 'Your church needs its own ', h('b', { text: 'CCLI Church Copyright License' }), ' (or a similar license) to show song words. Put your license number in Church setup, and Jericho adds it to each song’s credit line. ', link('https://ccli.com/us/en/church-copyright-license', 'About the license ↗'))),
      h('div', { class: 'lic-item' },
        h('b', { text: 'Songs on your livestream' }),
        h('p', {}, 'Showing song words or playing songs on a livestream or online video needs the ', h('b', { text: 'CCLI Streaming License' }), ', an add-on to the Church Copyright License. That includes the Livestream lyrics bar. ', link('https://ccli.com/us/en/streaming', 'About streaming ↗'))),
      h('div', { class: 'lic-item' },
        h('b', { text: 'Bible verses' }),
        h('p', { text: 'BSB, WEB, and KJV are free to use. NIV and NLT can be shown in church as short quotes, with the version name after each one. Jericho puts the reference and version in the small credit line for you, so leave it on.' })),
      h('div', { class: 'lic-item' },
        h('b', { text: 'Song use report' }),
        h('p', { text: 'Jericho counts each song you show. Use Song use report below when it’s time to report to CCLI.' })),
      h('p', { class: 'hint lic-fine', text: 'This is a friendly reminder, not legal advice. Check with CCLI or the publisher if you’re not sure.' }));
    return this.licenseDetails;
  }

  churchPanel() {
    const st = library().settings;
    const name = h('input', { class: 'input', id: 'churchName', type: 'text', maxlength: 80, placeholder: 'Like Grace Community Church', value: st.church });
    name.addEventListener('input', () => { st.church = name.value; this.saveLib(); });
    name.addEventListener('change', () => { const b = this.root.querySelector('.brand-stack'); b.querySelector('.brand-church')?.remove(); if (st.church.trim()) b.append(h('small', { class: 'brand-church', text: st.church, title: st.church })); });
    const lic = h('input', { class: 'input', id: 'ccliLic', type: 'text', inputmode: 'numeric', maxlength: LIB_LIMITS.license, placeholder: 'Your church license number', value: st.license });
    lic.addEventListener('input', () => { st.license = lic.value.replace(/[^0-9A-Za-z-]/g, ''); this.saveLib(); this.send(); });
    this.churchDetails = h('details', { class: 'look', open: !st.church && !st.logo },
      h('summary', { text: 'Church setup' }),
      h('div', { class: 'row stack' }, h('label', { for: 'churchName', text: 'Church name' }), name),
      h('div', { class: 'row stack' }, h('span', { class: 'lab', text: 'Logo (for the Logo button)' }),
        mediaPicker({ kinds: ['image'], get: () => st.logo, set: (id) => { st.logo = id || ''; this.saveLib(); if (!st.logo) this.logo = false; this.send(); } })),
      h('p', { class: 'hint', text: 'A PNG with a see-through background looks best. It shows in the middle of the screen over your background.' }),
      h('div', { class: 'row' }, h('label', { for: 'ccliLic', text: 'CCLI license #' }), lic),
      selectRow('Song credits on', {
        options: [{ value: 'first', label: 'First slide of each song' }, { value: 'last', label: 'Last slide of each song' }, { value: 'off', label: "Don't show" }],
        get: () => st.credits, set: (v) => { st.credits = v; this.saveLib(); this.send(); this.renderSlides(); },
      }),
      h('p', { class: 'hint', text: 'With a CCLI license number, each song shows a small credit line with its writers, copyright, and your license number.' }));
    return this.churchDetails;
  }

  lookPanel() {
    const L = this.plan.look;
    const apply = () => { this.save(); this.send(); this.renderSlides(); };
    const pal = PALETTES.map((p) => ({ value: p.id, label: p.name }));
    const pickWrap = h('div', { hidden: L.scene !== 'photo' }, mediaPicker({ get: () => L.media, set: (id) => { L.media = id; apply(); } }));
    return h('details', { class: 'look' },
      h('summary', { text: 'Background and words look' }),
      h('p', { class: 'hint', text: 'This is the look for everything in your Schedule. Any song can have its own background too.' }),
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

  // Song use report for CCLI: how many times each song was shown.
  reportPanel() {
    const d6 = new Date(); d6.setMonth(d6.getMonth() - 6);
    const from = h('input', { class: 'input', type: 'date', id: 'repFrom', value: d6.toLocaleDateString('en-CA') });
    const to = h('input', { class: 'input', type: 'date', id: 'repTo', value: today() });
    const table = h('div', { class: 'rep-table' });
    let rows = [];
    this.fillReport = () => {
      rows = songReport(from.value || '0000-00-00', to.value || '9999-12-31');
      table.replaceChildren(rows.length
        ? h('table', {}, h('thead', {}, h('tr', {}, h('th', { text: 'Song' }), h('th', { text: 'CCLI #' }), h('th', { text: 'Times' }))),
          h('tbody', {}, ...rows.slice(0, 200).map((x) => h('tr', {}, h('td', { text: x.title }), h('td', { text: x.ccli || '—' }), h('td', { text: String(x.count) })))))
        : h('p', { class: 'hint', text: songLog().length ? 'No songs were shown between those dates.' : 'No songs yet. Each song you put on the projector is counted here, once per day.' }));
    };
    from.addEventListener('change', this.fillReport);
    to.addEventListener('change', this.fillReport);
    const dl = h('button', { class: 'btn small', type: 'button', text: 'Save as spreadsheet (CSV)', onclick: () => {
      if (!rows.length) { toast('No songs to put in the spreadsheet yet.'); return; }
      const blob = new Blob(['﻿' + reportCsv(rows, from.value, to.value)], { type: 'text/csv' });
      download(blob, `song-use-${from.value}-to-${to.value}.csv`);
    } });
    return h('details', { class: 'look' },
      h('summary', { text: 'Song use report (CCLI)' }),
      h('p', { class: 'hint', text: 'Jericho counts each song once per day it goes on the projector. Use these counts when you send your CCLI report.' }),
      h('div', { class: 'pair rep-dates' }, h('label', { class: 'row stack' }, h('span', { class: 'lab', text: 'From' }), from), h('label', { class: 'row stack' }, h('span', { class: 'lab', text: 'To' }), to)),
      table,
      h('div', { class: 'btn-row' }, dl));
  }

  backupPanel() {
    const vids = h('input', { type: 'checkbox', role: 'switch' });
    this.backupNote = h('p', { class: 'hint backup-note' });
    return h('details', { class: 'look' }, h('summary', { text: 'Backup' }),
      h('p', { class: 'hint', text: 'Everything is saved on this computer by itself. A backup file keeps a copy safe, or moves it all to another computer: songs, Schedule, your Timer & Announcements show, pictures, logo, and the song use log.' }),
      h('label', { class: 'switch' }, h('span', { text: 'Include videos too (the file can get very big)' }), vids),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn small', type: 'button', text: 'Save backup file', onclick: () => this.exportAll(vids.checked) }),
        h('button', { class: 'btn small', type: 'button', text: 'Open backup file', onclick: () => this.importAll() })),
      this.backupNote);
  }

  updateBackupNote() {
    const t = library().settings.lastBackup;
    this.backupNote.textContent = t ? 'Last backup: ' + new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(t)) : 'No backup yet. Save one now and then, just in case.';
  }

  // ---------------------------------------------------------------- left column
  setLeft(t) {
    if (this.editSong) { const s = songById(this.editSong); if (s && !s.title.trim() && !s.text.trim()) { this.closeSongEditor(s); } }
    this.leftTab = t; this.editSong = null; this.editing = null; this.quick = null;
    this.renderLeft(); this.renderSlides();
  }

  closeSongEditor(song) {
    this.editSong = null;
    if (!song.title.trim() && !song.text.trim()) {
      const lib = library();
      lib.songs = lib.songs.filter((x) => x.id !== song.id);
      this.plan.items = this.plan.items.filter((x) => x.songId !== song.id);
      this.save(); this.saveLib();
      this.libSel = null;
    } else {
      this.libSel = song.id;
      // Typed or pasted with no Verse or Chorus labels: guess them now, with an Undo.
      const before = song.text;
      const g = guessParts(before);
      if (g.changed) {
        song.text = g.text;
        this.saveLib();
        toast('Labeled the Verse, Chorus, and Bridge parts. Check that they look right.', 'Undo', () => { song.text = before; this.saveLib(); this.renderSlides(); });
      }
    }
    this.renderLeft(); this.renderSlides();
  }

  renderLeft() {
    this.leftTabs.querySelectorAll('button').forEach((b) => { b.setAttribute('aria-selected', String(b.dataset.t === this.leftTab)); b.setAttribute('aria-checked', String(b.dataset.t === this.leftTab)); });
    const body = this.leftBody;
    body.textContent = '';
    this.addRow.textContent = '';
    if (this.leftTab === 'plan') {
      body.append(this.planList);
      const hasTimer = this.plan.items.some((x) => x.type === 'timer');
      this.addRow.append(
        h('button', { class: 'btn small', type: 'button', text: '+ Song', title: 'Add a song from your library', onclick: () => this.addItem('song') }),
        h('button', { class: 'btn small', type: 'button', text: '+ Verse', title: 'Add a Bible verse', onclick: () => this.addItem('verse') }),
        h('button', { class: 'btn small', type: 'button', text: '+ Words', title: 'Welcome, sermon points, anything you type', onclick: () => this.addItem('text') }),
        h('button', { class: 'btn small', type: 'button', text: '+ Slides', title: 'Add a PowerPoint, a PDF, or slide pictures', onclick: () => this.addItem('deck') }),
        h('button', { class: 'btn small', type: 'button', text: '+ Video', onclick: () => this.addItem('video') }),
        hasTimer ? '' : h('button', { class: 'btn small', type: 'button', text: '+ Timer', title: 'Your Timer & Announcements show', onclick: () => this.addItem('timer') }));
      this.renderPlan();
    } else {
      this.renderLibrary(body);
      this.addRow.append(h('button', { class: 'btn small', type: 'button', text: '+ New song (paste the words)', onclick: () => this.newSong() }));
    }
  }

  findSong() {
    openFindSong({
      look: this.plan.look,
      slideGrid: (slides, look) => this.slideGrid(slides, look, null),
      bgControl: (song, onChange) => this.songBgControl(song, onChange),
      onPaste: (q) => this.newSong(q),
      onSave: (song, add) => {
        const lib = library();
        if (lib.songs.length >= LIB_LIMITS.songs) { toast(`The library can hold ${LIB_LIMITS.songs} songs.`); return; }
        const s = cleanSong(song);
        lib.songs.push(s);
        this.saveLib();
        if (add) { this.leftTab = 'plan'; this.addSongToPlan(s.id, true); this.renderLeft(); this.renderSlides(); }
        else { this.leftTab = 'library'; this.libSel = s.id; this.renderLeft(); this.renderSlides(); toast(`Saved “${s.title.slice(0, 40)}” to your song library.`); }
      },
    });
  }

  // Background picker for one song (used by Find a song and Edit whole song).
  songBgControl(song, onChange) {
    const L = this.plan.look;
    const wrap = h('div', { class: 'item-look' });
    const draw = () => {
      wrap.replaceChildren(...[
        selectRow('Background', {
          options: sceneGroups([{ group: 'Same as the rest', items: [{ value: '', label: 'Schedule background' }] }]),
          get: () => (song.bg ? song.bg.scene : ''),
          set: (v) => { const f = song.bg || L; song.bg = v ? { scene: v, palette: f.palette, base: f.base, c1: f.c1, c2: f.c2, c3: f.c3, media: f.media || '' } : null; draw(); onChange(); },
        }),
        song.bg && song.bg.scene === 'photo' ? mediaPicker({ get: () => song.bg.media, set: (id) => { song.bg.media = id; onChange(); } }) : null,
        song.bg && song.bg.scene !== 'photo' ? selectRow('Colors', {
          options: PALETTES.map((p) => ({ value: p.id, label: p.name })).concat(song.bg.palette === 'custom' ? [{ value: 'custom', label: 'Custom' }] : []),
          get: () => song.bg.palette,
          set: (v) => { const p = PALETTES.find((x) => x.id === v); if (p) Object.assign(song.bg, { palette: p.id, base: p.base, c1: p.c1, c2: p.c2, c3: p.c3 }); onChange(); },
        }) : null].filter(Boolean));
    };
    draw();
    return wrap;
  }

  // ---------------------------------------------------------------- song library (left)
  renderLibrary(body) {
    const lib = library();
    const search = h('input', { class: 'input', type: 'search', placeholder: 'Search songs, writers, or words', 'aria-label': 'Search songs', value: this.libQuery });
    const list = h('div', { class: 'pl-list', role: 'list' });
    const fill = () => {
      list.textContent = '';
      const q = this.libQuery.trim().toLowerCase();
      const use = songUse();
      const az = (a, b) => (a.title || '').localeCompare(b.title || '', undefined, { sensitivity: 'base' });
      const songs = lib.songs
        .filter((s) => !q || (s.title + ' ' + s.author + ' ' + s.artist + ' ' + s.text).toLowerCase().includes(q))
        .sort(this.libSort === 'last' ? (a, b) => (use.get(b.id)?.last || '').localeCompare(use.get(a.id)?.last || '') || az(a, b)
          : this.libSort === 'most' ? (a, b) => (use.get(b.id)?.recent || 0) - (use.get(a.id)?.recent || 0) || az(a, b)
            : az);
      if (!lib.songs.length) list.append(h('div', { class: 'empty-state', text: 'No songs yet. Press Find a song online, or + New song to paste the words in. You only do this once per song.' }));
      else if (!songs.length) list.append(h('div', { class: 'empty-state', text: 'No songs match that search.' }));
      for (const s of songs) {
        const inPlan = this.plan.items.some((x) => x.songId === s.id);
        list.append(h('div', { class: 'pl-item' + (s.id === this.libSel ? ' on' : ''), role: 'listitem' },
          h('span', { class: 'drag-grip', 'aria-hidden': 'true', title: 'Drag to move', text: '⠿' }),
        h('button', { class: 'pl-main', type: 'button', onclick: () => { this.libSel = s.id; this.editSong = null; this.renderLeft(); this.renderSlides(); } },
            h('span', { class: 'pl-icon', text: '♪', 'aria-hidden': 'true' }),
            h('span', { class: 'pl-txt' }, h('b', { text: s.title || 'Untitled song' }), h('small', { text: [s.artist || s.author, inPlan ? 'in Schedule' : usedText(use.get(s.id))].filter(Boolean).join(' · ') || `${songSlides(s).length} slides` }))),
          h('button', { class: 'btn small ghost icon add-to-plan', type: 'button', title: 'Add to Schedule', 'aria-label': `Add ${s.title || 'song'} to the Schedule`, text: '+', onclick: () => this.addSongToPlan(s.id) })));
      }
    };
    search.addEventListener('input', () => { this.libQuery = search.value; fill(); });
    const sort = h('select', { class: 'input lib-sort', 'aria-label': 'Sort songs' },
      ...[['az', 'Sort: A to Z'], ['last', 'Sort: Last used'], ['most', 'Sort: Most used']].map(([v, l]) => h('option', { value: v, text: l })));
    sort.value = this.libSort || 'az';
    sort.addEventListener('change', () => { this.libSort = sort.value; try { localStorage.setItem('jericho.libsort', sort.value); } catch { /* ignore */ } fill(); });
    const dups = findDuplicates(lib.songs);
    fill();
    body.append(search,
      h('div', { class: 'lib-tools' }, h('span', { class: 'hint lib-count', text: `${lib.songs.length} song${lib.songs.length === 1 ? '' : 's'}` }), sort),
      dups.length ? h('button', { class: 'btn small dup-btn', type: 'button', onclick: () => this.openDuplicates() },
        h('span', { 'aria-hidden': 'true', text: '!' }), h('span', { text: `${dups.length} song${dups.length === 1 ? ' is' : 's are'} in here twice. Clean up` })) :'',
      list);
  }

  // Two copies of the same song: pick the one to keep. Schedules that used the other copy use the kept one.
  openDuplicates() {
    const dlg = h('dialog', { class: 'dlg find-dlg dup-dlg', 'aria-label': 'Songs that are in the library twice' });
    const body = h('div', { class: 'dlg-body' });
    dlg.append(body);
    document.body.append(dlg);
    dlg.addEventListener('close', () => dlg.remove());
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    const draw = () => {
      const groups = findDuplicates(library().songs);
      const use = songUse();
      if (!groups.length) { dlg.close(); this.renderLeft(); toast('No more doubles. Your song library is clean.'); return; }
      body.replaceChildren(
        h('div', { class: 'dlg-head' }, h('div', { class: 'find-title' }, h('h2', { text: 'Songs that are in here twice' })),
          h('button', { class: 'btn ghost icon', type: 'button', 'aria-label': 'Close', text: '✕', onclick: () => dlg.close() })),
        h('p', { class: 'find-sub', text: 'For each song, keep the copy with the right words. The other copy is deleted, and any Schedule that used it switches to the one you keep. You can undo it.' }),
        ...groups.map((g) => h('section', { class: 'sv-sec' },
          h('h3', { text: g[0].title || 'Untitled song' }),
          h('ul', { class: 'sv-list' }, ...g.map((sg) => {
            const n = songSlides(sg).length;
            const first = sg.text.split('\n').find((l) => l.trim() && !/^(verse|chorus|bridge|pre-chorus|tag|intro|ending)\b/i.test(l.trim())) || '';
            return h('li', { class: 'sv-row' },
              h('div', { class: 'sv-txt' }, h('b', { text: [sg.artist || sg.author || 'Singer not listed', `${n} slide${n === 1 ? '' : 's'}`].join(' · ') }),
                h('small', { text: [usedText(use.get(sg.id)) || 'Not used yet', first ? `Starts: “${first.trim().slice(0, 48)}”` : ''].filter(Boolean).join(' · ') })),
              h('button', { class: 'btn small primary', type: 'button', text: 'Keep this one', onclick: () => { this.mergeSongs(sg.id, g.filter((x) => x.id !== sg.id).map((x) => x.id)); draw(); } }));
          })))),
      );
    };
    draw();
    dlg.showModal();
  }

  mergeSongs(keep, drop) {
    const before = { lib: JSON.parse(JSON.stringify(library())), plan: JSON.parse(JSON.stringify(this.plan)), sched: JSON.parse(JSON.stringify(schedules())) };
    const lib = library();
    lib.songs = lib.songs.filter((x) => !drop.includes(x.id));
    for (const it of this.plan.items) if (drop.includes(it.songId)) it.songId = keep;
    for (const id of drop) repointSong(id, keep);
    if (drop.includes(this.libSel)) this.libSel = keep;
    this.saveLib(); this.save(); this.renderLeft(); this.renderSlides(); this.send();
    toast(`Kept one copy and removed ${drop.length}.`, 'Undo', () => {
      setLibrary(before.lib); setSchedules(before.sched); this.plan = cleanPlan(before.plan); this.save(); this.renderLeft(); this.renderSlides(); this.send();
    });
  }

  newSong(title = '') {
    const lib = library();
    if (lib.songs.length >= LIB_LIMITS.songs) { toast(`The library can hold ${LIB_LIMITS.songs} songs.`); return; }
    const s = cleanSong({ title: typeof title === 'string' ? title.slice(0, LIB_LIMITS.title) : '', text: '' });
    lib.songs.push(s);
    this.saveLib();
    this.leftTab = 'library';
    this.libSel = s.id;
    this.editSong = s.id;
    this.renderLeft();
    this.renderSlides();
    setTimeout(() => document.getElementById('sgText')?.focus(), 30);
  }

  addSongToPlan(songId, quiet) {
    if (this.plan.items.length >= PLAN_LIMITS.items) { toast(`The Schedule can hold ${PLAN_LIMITS.items} items.`); return; }
    const it = { id: itemId(), type: 'song', title: '', text: '', songId, bg: null };
    const at = this.plan.items.findIndex((x) => x.id === this.sel);
    this.plan.items.splice(at < 0 ? this.plan.items.length : at + 1, 0, it);
    this.sel = it.id;
    this.save();
    toast(`Added “${(songById(songId)?.title || 'song').slice(0, 40)}” to the Schedule.`, quiet ? undefined : 'Show Schedule', quiet ? undefined : () => this.setLeft('plan'));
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

  // ---------------------------------------------------------------- Schedule list
  renderPlan() {
    const list = this.planList;
    if (!list.isConnected && this.leftTab !== 'plan') return;
    list.textContent = '';
    if (!this.plan.items.length) {
      list.append(h('li', { class: 'empty-state', text: 'Your Schedule is empty. Add a song or some words below.' }));
      return;
    }
    const nx = this.nextInfo();
    const nextId = this.live.itemId && nx.item && nx.item.id !== this.live.itemId ? nx.item.id : null;
    this.plan.items.forEach((it, i) => {
      const n = slidesFor(it).length;
      const isLive = it.id === this.live.itemId;
      const isNext = it.id === nextId;
      const meta = it.type === 'timer' ? 'Countdown + announcements' : `${KIND[it.type] || 'Words'} · ${n} slide${n === 1 ? '' : 's'}`;
      list.append(h('li', { class: 'pl-item' + (it.id === this.sel ? ' on' : '') + (isLive ? ' live' : '') + (isNext ? ' next' : '') },
        h('span', { class: 'drag-grip', 'aria-hidden': 'true', title: 'Drag to move', text: '⠿' }),
        h('button', { class: 'pl-main', type: 'button', 'aria-current': it.id === this.sel ? 'true' : undefined, onclick: () => { this.sel = it.id; this.editing = null; this.quick = null; this.showBg = false; this.renderPlan(); this.renderSlides(); } },
          h('span', { class: 'pl-num', text: String(i + 1) }),
          h('span', { class: 'pl-icon', 'aria-hidden': 'true' }, svgIcon(it.type === 'song' ? 'music' : it.type === 'timer' ? 'clock' : it.type === 'verse' ? 'book' : it.type === 'deck' ? 'deck' : isVideoItem(it) ? 'play' : 'lines')),
          h('span', { class: 'pl-txt' }, h('b', { text: itemTitle(it) }),
            h('small', {}, isLive ? h('span', { class: 'chip live', text: '● On stage' }) : isNext ? h('span', { class: 'chip next', text: 'Up next →' }) : null, meta))),
        h('span', { class: 'pl-move' },
          h('button', { class: 'btn small ghost icon', type: 'button', title: 'Move up', 'aria-label': `Move ${itemTitle(it)} up`, disabled: i === 0, onclick: () => this.moveItem(i, -1), text: '↑' }),
          h('button', { class: 'btn small ghost icon', type: 'button', title: 'Move down', 'aria-label': `Move ${itemTitle(it)} down`, disabled: i === this.plan.items.length - 1, onclick: () => this.moveItem(i, 1), text: '↓' }))));
    });
  }

  addItem(type) {
    if (type === 'song') {
      this.setLeft('library');
      toast(library().songs.length ? 'Pick a song and press + to add it, or use Find a song online.' : 'Use Find a song online, or + New song to paste the words.');
      return;
    }
    if (this.plan.items.length >= PLAN_LIMITS.items) { toast(`The Schedule can hold ${PLAN_LIMITS.items} items.`); return; }
    if (type === 'deck') {
      openSlideImport({
        newId: itemId,
        onAdd: ({ id, title, pics }) => {
          const it = cleanPlan({ items: [{ id, type: 'deck', title, pics }] }).items[0];
          const at = this.plan.items.findIndex((x) => x.id === this.sel);
          this.plan.items.splice(at < 0 ? this.plan.items.length : at + 1, 0, it);
          this.sel = it.id;
          this.editing = null;
          this.save();
          this.renderLeft();
          this.renderSlides();
          toast(`Added “${title.slice(0, 40)}” to the Schedule.`);
        },
      });
      return;
    }
    const it = type === 'timer' ? timerItem() : { id: itemId(), type, title: '', text: '', media: '', yt: '', start: 0, loop: false, bg: null, ref: '', ver: '', credit: '', per: 1 };
    const at = type === 'timer' ? -1 : this.plan.items.findIndex((x) => x.id === this.sel);
    this.plan.items.splice(type === 'timer' ? 0 : at < 0 ? this.plan.items.length : at + 1, 0, it);
    this.sel = it.id;
    this.editing = type === 'text' || type === 'verse' ? it.id : null;
    this.save();
    this.renderLeft();
    this.renderSlides();
    setTimeout(() => (document.getElementById('itTitle') || document.getElementById('vRef'))?.focus(), 30);
  }

  moveItemTo(from, to) {
    const a = this.plan.items;
    const [m] = a.splice(from, 1);
    a.splice(to, 0, m);
    this.save();
    this.renderPlan();
    this.updateNext();
    this.send();
    toast(`Moved “${itemTitle(m).slice(0, 40)}” to spot ${to + 1}.`);
  }

  moveItem(i, d) {
    const a = this.plan.items;
    const j = i + d;
    if (j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]];
    this.save();
    this.renderPlan();
    this.updateNext();
    this.send();
  }

  removeItem(id) {
    const before = JSON.parse(JSON.stringify(this.plan.items));
    const i = this.plan.items.findIndex((x) => x.id === id);
    const it = this.plan.items[i];
    this.plan.items.splice(i, 1);
    if (this.live.itemId === id) { this.live = { itemId: null, idx: -1 }; this.send(); }
    this.sel = this.plan.items[Math.max(0, i - 1)]?.id || null;
    this.editing = null;
    this.quick = null;
    this.save();
    this.renderLeft();
    this.renderSlides();
    toast(`Removed “${itemTitle(it).slice(0, 30)}” from the Schedule.`, 'Undo', () => { this.plan.items = before; this.sel = id; this.save(); this.renderLeft(); this.renderSlides(); });
  }

  // ---------------------------------------------------------------- Pre-stage (middle)
  renderSlides() {
    const box = this.slidesBox;
    box.textContent = '';
    this.psScroll = null;
    this.cardBox = null;
    const scroll = () => { const s = h('div', { class: 'ps-scroll' }); box.append(s); return s; };
    if (this.editSong) { this.renderSongEditor(songById(this.editSong), scroll()); return; }
    if (this.leftTab === 'library') { this.renderLibrarySong(songById(this.libSel), scroll()); return; }
    const it = this.item();
    if (!it) {
      scroll().append(h('div', { class: 'sl-empty' }, h('h2', { text: 'Pick something from your Schedule' }), h('p', { text: 'Or add a song or some words on the left.' })));
      return;
    }
    if (this.editing === it.id && it.type === 'verse') { box.append(this.psHead(it)); this.renderVerseEditor(it, scroll()); return; }
    if (this.editing === it.id) { this.renderEditor(it, scroll()); return; }
    if (isVideoItem(it)) { box.append(this.psHead(it)); this.renderVideoItem(it, scroll()); return; }
    const song = songFor(it);
    const slides = slidesFor(it);
    const head = this.psHead(it);
    box.append(head);
    if (it.type === 'timer') { this.renderTimerItem(it, scroll()); return; }
    if (it.type === 'song' && !song) {
      scroll().append(h('div', { class: 'empty-state', text: 'This song was deleted from your library. Remove it from the Schedule, or open a backup that has it.' }));
      return;
    }
    if (!slides.length) {
      scroll().append(h('div', { class: 'empty-state', text: it.type === 'verse' ? 'No verses yet. Press Change verses to add them.' : 'No words yet. Press Edit words to add them.' }));
      return;
    }
    head.append(it.type === 'deck'
      ? h('p', { class: 'hint ps-hint', text: 'Click a slide to select it (nobody sees it, and Up next stays the same). Double-click it to put it on stage. These are pictures of the slides, so to change words, fix the deck and add it again.' })
      : h('p', { class: 'hint ps-hint' }, 'Click a slide to select it (nobody sees it, and Up next stays the same). Double-click it to put it on stage. See a typo? Press ', h('b', { text: '✎ Edit' }), ' on that slide and fix it, even while it’s live.'));
    // Jump to: one button for each part of the song.
    const parts = [];
    slides.forEach((s, i) => { const lab = s.label || ''; if (lab && !parts.some((p) => p.label === lab)) parts.push({ label: lab, i }); });
    if (parts.length > 1 && it.type !== 'deck') {
      head.append(h('div', { class: 'jump-row' }, h('span', { class: 'jump-lab', text: 'Jump to:' }),
        ...parts.map((p) => h('button', { class: 'btn small jump', type: 'button', text: p.label, title: `Put ${p.label} on stage`, onclick: () => this.goLive(it.id, p.i) }))));
    }
    this.psScroll = scroll();
    this.cardBox = h('div', { class: 'ps-grid' });
    this.psScroll.append(this.cardBox);
    this.refreshCards();
    if (it.id === this.live.itemId) this.followLive();
  }

  // The item's name at the top of Pre-stage. Press Rename (or double-click the name) to change it.
  titleEl(it) {
    const canRename = it.type !== 'timer' && !(it.type === 'song' && !songFor(it));
    const h1 = h('h1', { text: itemTitle(it), title: canRename ? 'Double-click to rename' : undefined });
    if (!canRename) return h1;
    const wrap = h('div', { class: 'ps-name' }, h1);
    const start = () => {
      const song = it.type === 'song' ? songFor(it) : null;
      const input = h('input', { class: 'input ps-rename', type: 'text', maxlength: song ? LIB_LIMITS.title : PLAN_LIMITS.title, value: song ? song.title : (it.title || itemTitle(it)), 'aria-label': 'New name' });
      let done = false;
      const finish = (save) => {
        if (done) return;
        done = true;
        if (save) {
          const v = input.value.trim();
          if (song) { if (v) { song.title = v; this.saveLib(); } }
          else it.title = v;
          this.save();
          if (this.live.itemId === it.id) this.send(); else this.updateNext();
          toast(song ? 'Renamed. The song’s title slide uses the new name too.' : v ? 'Renamed.' : 'Name cleared, so it uses the standard name.');
        }
        this.renderPlan();
        this.renderSlides();
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); } });
      input.addEventListener('blur', () => finish(true));
      wrap.replaceChildren(input,
        h('button', { class: 'btn small primary', type: 'button', text: 'Save', onmousedown: (e) => e.preventDefault(), onclick: () => finish(true) }),
        h('button', { class: 'btn small ghost', type: 'button', text: 'Cancel', onmousedown: (e) => e.preventDefault(), onclick: () => finish(false) }));
      input.focus();
      input.select();
    };
    h1.addEventListener('dblclick', start);
    wrap.append(h('button', { class: 'btn small ghost rename-btn', type: 'button', text: '✎ Rename', 'aria-label': 'Rename this item', onclick: start }));
    return wrap;
  }

  // The top of Pre-stage: what this is, and buttons for it. It stays put while the slides scroll.
  psHead(it) {
    const song = songFor(it);
    const n = slidesFor(it).length;
    const isLive = it.id === this.live.itemId;
    const lit = this.item(this.live.itemId);
    const head = h('div', { class: 'ps-head' },
      h('div', { class: 'ps-title-row' },
        h('div', { class: 'ps-title' },
          h('div', { class: 'ps-kicker' }, h('span', { class: 'ps-pill', text: 'Pre-stage' }), h('span', { text: it.type === 'timer' ? KIND.timer : `${KIND[it.type] || 'Words'} · ${n} slide${n === 1 ? '' : 's'}` })),
          this.titleEl(it)),
        ['song', 'text', 'verse'].includes(it.type) ? h('button', { class: 'btn small', type: 'button', 'aria-expanded': String(this.showBg), text: 'Background', onclick: () => { this.showBg = !this.showBg; this.renderSlides(); } }) : null,
        it.type === 'song' && song ? h('button', { class: 'btn small', type: 'button', text: 'Edit whole song', onclick: () => { this.editSong = song.id; this.quick = null; this.renderSlides(); } }) : null,
        it.type === 'text' ? h('button', { class: 'btn small', type: 'button', text: 'Edit words', onclick: () => { this.editing = it.id; this.renderSlides(); } }) : null,
        it.type === 'verse' && this.editing !== it.id ? h('button', { class: 'btn small', type: 'button', text: 'Change verses', onclick: () => { this.editing = it.id; this.renderSlides(); } }) : null,
        h('button', { class: 'btn small ghost danger', type: 'button', text: 'Remove', title: 'Remove from the Schedule', onclick: () => this.removeItem(it.id) })));
    if (!isLive) {
      head.append(h('div', { class: 'ps-banner' },
        h('span', {}, lit ? ['You’re getting ', h('b', { text: itemTitle(it) }), ' ready. The projector still shows ', h('b', { text: itemTitle(lit) }), ', so nobody sees this yet.'] : ['Nothing is on stage yet. Press ', h('b', { text: 'Start this item' }), ' or click a slide when you’re ready.']),
        h('button', { class: 'btn small primary', type: 'button', text: 'Start this item ▶', disabled: !n, onclick: () => this.goLive(it.id, 0) })));
    }
    if (this.showBg && ['song', 'text', 'verse'].includes(it.type)) head.append(this.itemLook(it));
    return head;
  }

  // Before service: your whole Timer & Announcements show, the way you built it.
  renderTimerItem(it, box) {
    const cfg = loadDraft() || sanitize({});
    const sl = cfg.slides;
    if (this.annEdit != null && sl.list[this.annEdit]) { box.append(this.annEditor(cfg, this.annEdit)); return; }
    this.annEdit = null;
    const list = sl.on ? sl.list.map((x, i) => ({ x, i })).filter(({ x }) => x && (x.title || x.body || (x.bg && x.bg.media))) : [];
    const editBtn = (i) => h('button', { class: 'btn small ghost ps-edit', type: 'button', text: 'Edit', 'aria-label': `Edit announcement ${i + 1}`, onclick: () => { this.annEdit = i; this.renderSlides(); } });
    box.append(
      h('div', { class: 'ps-note' },
        h('p', {}, 'This is your whole ', h('b', { text: 'Timer & Announcements' }), ' show, just like you built it. It loops by itself and keeps the clock on every announcement. You can get songs ready in Pre-stage while it plays.'),
        h('div', { class: 'btn-row' }, h('a', { class: 'btn small', href: '#timer', text: 'Change the show' }))),
      h('div', { class: 'ps-grid' },
        h('div', { class: 'ps-card static' }, h('div', { class: 'ps-meta' }, h('span', { text: 'Countdown' })),
          h('div', { class: 'ps-face is-timer' }, h('span', { class: 'ps-cd-title', text: cfg.title || 'Countdown' }), h('small', { text: cfg.time.mode === 'weekly' ? 'Every week' : cfg.time.mode === 'duration' ? 'Set length' : 'One date' }))),
        ...list.map(({ x: a, i }) => h('div', { class: 'ps-card static' }, h('div', { class: 'ps-meta' }, h('span', { text: `Announcement ${i + 1}${a.secs ? ` · ${a.secs}s` : ''}` }), editBtn(i)),
          h('div', { class: 'ps-face' }, h('b', { text: plainText(a.title) || 'Picture' }), a.body ? h('small', { text: plainText(a.body) }) : '')))),
      sl.on ? '' : h('p', { class: 'hint', text: 'Announcement slides are turned off, so only the countdown shows. Turn them on under Change the show → Slides.' }),
      this.autoNextBox(it));
  }

  // Fix an announcement right here in Pre-stage. It saves to the Timer & Announcements
  // show, so the projector and the Timer & Announcements screen get the change too.
  annEditor(cfg, i) {
    const s = cfg.slides.list[i];
    migrateList(s);
    let t;
    const save = (now) => {
      clearTimeout(t);
      const go = () => this.saveTimerShow(cfg);
      if (now) go(); else t = setTimeout(go, 400);
    };
    const field = (tag, id, label, key, max, rows, ph, rich) => {
      const el = h(tag, { class: 'input', id, rows, maxlength: max, placeholder: ph });
      el.value = s[key] || '';
      el.addEventListener('input', () => { s[key] = el.value; save(false); });
      el.addEventListener('change', () => { s[key] = el.value; save(true); });
      return [h('label', { for: id, class: 'mini-lab', text: label }), rich ? richToolbar(el) : '', el];
    };
    const set = (k, redraw) => (v) => { s[k] = v; save(true); if (redraw) this.renderSlides(); };
    const done = () => { this.saveTimerShow(cfg); this.annEdit = null; this.renderSlides(); toast(`Saved announcement ${i + 1}. It's updated on the projector and in Timer & Announcements.`); };
    return h('div', { class: 'ann-edit' },
      h('div', { class: 'ann-edit-head' },
        h('h2', { text: `Editing announcement ${i + 1}` }),
        h('button', { class: 'btn small primary', type: 'button', text: 'Done', onclick: done })),
      h('p', { class: 'hint', text: 'Changes save as you type. They show on the projector and in Timer & Announcements too.' }),
      ...field('textarea', 'aeTitle', 'Big words', 'title', 1000, 2, 'Big words (like Youth Night)'),
      ...field('textarea', 'aeBody', 'Details (optional)', 'body', 3000, 5, 'Details (like Friday at 7 PM in the youth room)', true),
      h('div', { class: 'slide-fmt', role: 'group', 'aria-label': 'How the details look' },
        selectRow('Font', { options: [{ value: '', label: 'Easy to read (default)' }, ...fontOptions], get: () => s.bfont || '', set: set('bfont') }),
        segRow('Size', { options: [{ value: 's', label: 'Smaller' }, { value: 'm', label: 'Normal' }, { value: 'l', label: 'Bigger' }], get: () => s.bsize || 'm', set: set('bsize') }),
        switchRow('All details bold', { get: () => !!s.bbold, set: set('bbold') })),
      switchRow('Give this slide its own time', { get: () => !!s.secs, set: (v) => { s.secs = v ? (cfg.slides.secs > 5 ? 5 : 10) : 0; save(true); this.renderSlides(); } }),
      s.secs
        ? rangeRow('Show this slide for', { min: 2, max: 60, step: 1, get: () => s.secs, set: (v, f) => { s.secs = v; if (f) save(true); }, fmt: (v) => v + ' sec' })
        : h('p', { class: 'hint', text: `Shows for ${cfg.slides.secs} seconds, like the rest.` }),
      h('p', { class: 'hint', text: 'For backgrounds, animations, and adding or removing slides, use Change the show.' }));
  }

  saveTimerShow(cfg) {
    const clean = sanitize(cfg);
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(clean)); } catch { toast('Couldn’t save. Your browser storage may be full.'); return; }
    window.dispatchEvent(new CustomEvent('kairos:draft-changed', { detail: clean }));
    if (this.cdRunning && this.cdStage) { this.cdStage.setConfig(clean); this.cdStage.annIdx = -1; this.cdStage.update(this.cdClock.remaining(clean.time), true); }
    this.send?.();
  }

  // "At zero, go to the next item": on by default, with a switch to turn it off.
  autoNextBox(it) {
    const i = this.plan.items.findIndex((x) => x.id === it.id);
    const nextIt = this.plan.items.slice(i + 1).find((x) => slidesFor(x).length);
    const hint = h('p', { class: 'hint' });
    const fill = () => {
      hint.textContent = this.plan.autoNext === false
        ? 'Off. At zero, the countdown stays on the screen until you press Next.'
        : nextIt ? `At zero, “${itemTitle(nextIt).slice(0, 50)}” goes on the screen by itself. You can still press Next sooner.`
          : 'There’s nothing after the timer in the Schedule yet, so nothing will change at zero.';
    };
    fill();
    return h('div', { class: 'ps-note auto-next' },
      h('label', { class: 'switch' }, h('span', { text: 'At zero, go to the next item by itself' }),
        checkbox(this.plan.autoNext !== false, (on) => { this.plan.autoNext = on; this.save(); fill(); })),
      hint);
  }

  // Slide cards in Pre-stage. The one on stage has a filled "On stage now" bar and a
  // solid white border. The next one has an "Up next →" bar and a dashed border.
  // Words and shapes, not just color, so they're easy to tell apart.
  refreshCards() {
    const box = this.cardBox;
    if (!box || !box.isConnected) return;
    const it = this.item();
    if (!it) return;
    const slides = slidesFor(it);
    const look = lookFor(this.plan, it);
    const nx = this.nextInfo();
    const canEdit = it.type === 'text' || it.type === 'verse' || (it.type === 'song' && !!songFor(it));
    box.textContent = '';
    slides.forEach((s, i) => {
      const live = it.id === this.live.itemId && i === this.live.idx;
      const next = !live && nx.item && nx.item.id === it.id && nx.idx === i;
      const picked = !live && this.pick && this.pick.itemId === it.id && this.pick.idx === i;
      const editing = this.quick && this.quick.itemId === it.id && this.quick.idx === i;
      const label = s.label || (it.type === 'song' ? 'Words' : 'Slide');
      const card = h('div', { class: 'ps-card' + (live ? ' live' : '') + (next ? ' next' : '') + (picked ? ' picked' : ''), 'data-i': i },
        live ? h('div', { class: 'ps-bar live' }, svgIcon('broadcast'), h('span', { text: 'On stage now' })) : null,

        // "Up next" and "Picked" go in the top row every card already has, so a card never changes
        // height when you click it. If it did, the second click of a double-click could miss.
        h('div', { class: 'ps-meta' + (picked ? ' flag sel' : next ? ' flag' : '') }, picked || next ? h('span', { class: 'ps-flag' }, h('b', { text: `${i + 1} · ` + (picked && next ? '✔ Selected · Up next →' : picked ? '✔ Selected' : 'Up next →'), title: picked ? 'Double-click it to put it on stage' : undefined })) : h('span', { text: `${i + 1} · ${label}` }),
          canEdit && !editing ? h('button', { class: 'btn tiny', type: 'button', text: '✎ Edit', 'aria-label': `Edit slide ${i + 1}`, onclick: () => { this.quick = { itemId: it.id, idx: i, draft: s.text + (s.title ? '\n' + (s.sub || 'Artist: ') : '') }; this.refreshCards(); setTimeout(() => box.querySelector('textarea')?.focus(), 20); } }) : null));
      if (editing) {
        const ta = h('textarea', { class: 'input', rows: Math.max(3, this.quick.draft.split('\n').length + 1), 'aria-label': `Words for slide ${i + 1}` });
        ta.value = this.quick.draft;
        ta.addEventListener('input', () => { this.quick.draft = ta.value; });
        ta.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') { e.preventDefault(); this.quick = null; this.refreshCards(); }
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.saveQuick(it, s, ta.value); }
        });
        card.append(h('div', { class: 'ps-edit' },
          h('p', { class: 'hint', text: s.title ? 'Line 1 is the song name, line 2 the artist. Press Save when you’re done.' : 'Fix the words, then press Save. If it’s on stage, the screen updates right away.' }),
          ta,
          h('div', { class: 'btn-row end' },
            h('button', { class: 'btn small', type: 'button', text: 'Cancel', onclick: () => { this.quick = null; this.refreshCards(); } }),
            h('button', { class: 'btn small primary', type: 'button', text: 'Save', onclick: () => this.saveQuick(it, s, ta.value) }))));
      } else {
        if (s.pic) {
          const img = h('img', { class: 'ps-pic', alt: '', loading: 'lazy' });
          mediaUrl(s.pic).then((u) => { if (u) img.src = u; else img.replaceWith(h('span', { class: 'ps-words', text: 'Slide picture missing' })); });
          card.append(h('button', { class: 'ps-face is-pic', type: 'button', title: 'Click to select. Double-click to put on stage.', 'aria-label': `Slide ${i + 1}. ${picked ? 'Selected. Press Enter to put it on stage.' : 'Press Enter to select it.'}`, onclick: (e) => this.slideClick(e, it, i) }, img));
          box.append(card);
          return;
        }
        card.append(h('button', { class: 'ps-face', type: 'button', title: 'Click to select. Double-click to put on stage.', 'aria-label': `Slide ${i + 1} (${label}). ${picked ? 'Selected. Press Enter to put it on stage.' : 'Press Enter to select it.'}`, style: { background: `linear-gradient(160deg, ${look.c1}66, ${look.base} 72%)` }, onclick: (e) => this.slideClick(e, it, i) },
          h('span', { class: 'ps-words', text: s.text }), s.sub ? h('span', { class: 'ps-sub', text: s.sub }) : null,
          s.credit ? h('span', { class: 'sl-credit', text: 'Credit line' }) : null));
      }
      box.append(card);
    });
  }

  // A Bible verse: type the reference, pick a version, and the verses come in as slides.
  renderVerseEditor(it, box) {
    const st = library().settings;
    const versions = this.bibleVersions();
    const cur = versions.find((v) => v.value === (it.verKey || '')) || versions.find((v) => v.value === st.bibleDefault) || versions[0];
    let pick = cur.value;
    const ref = h('input', { class: 'input', id: 'vRef', type: 'text', maxlength: 60, placeholder: 'Like John 3:16-18 or Psalm 23', value: it.ref, autocomplete: 'off' });
    const ver = h('select', { class: 'input', id: 'vVer', 'aria-label': 'Bible version' }, ...versions.map((v) => h('option', { value: v.value, text: v.label })));
    ver.value = pick;
    ver.addEventListener('change', () => { pick = ver.value; });
    const msg = h('p', { class: 'hint verse-msg', role: 'status', text: this.verseMsg || '' });
    this.verseMsg = '';
    const text = h('textarea', { class: 'input lyrics', id: 'vText', rows: 10, maxlength: PLAN_LIMITS.text,
      placeholder: 'The verses show up here, one per line, with their numbers.\n\nNo internet, or using the NIV? Type or paste the verses here yourself. Leave a blank line where a new slide starts.' });
    text.value = it.text;
    const preview = h('div', { class: 'sg-preview' });
    const count = h('b', { class: 'sg-count' });
    const changed = () => {
      it.text = text.value;
      this.save();
      const slides = slidesFor(it);
      count.textContent = `${slides.length} slide${slides.length === 1 ? '' : 's'}`;
      preview.replaceChildren(this.slideGrid(slides, lookFor(this.plan, it), null));
      this.renderPlan();
      if (this.live.itemId === it.id) this.send(); else this.updateNext();
    };
    // Put `per` verses on each slide. Each verse is one line that starts with its number.
    const regroup = () => {
      const lines = text.value.split('\n').map((l) => l.trim()).filter(Boolean);
      const blocks = [];
      for (let i = 0; i < lines.length; i += it.per) blocks.push(lines.slice(i, i + it.per).join('\n'));
      text.value = blocks.join('\n\n');
      changed();
    };
    text.addEventListener('input', changed);
    const perSeg = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Verses on each slide' },
      ...[1, 2, 3].map((n) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(it.per === n), text: String(n),
        onclick: (e) => { it.per = n; perSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === e.currentTarget))); regroup(); } })));
    const go = h('button', { class: 'btn primary', type: 'submit', text: 'Get verses' });
    const form = h('form', { class: 'verse-form', onsubmit: async (e) => {
      e.preventDefault();
      const r = parseRef(ref.value);
      if (!r) { msg.textContent = 'Type a book, chapter, and verse, like John 3:16-18 or Psalm 23.'; ref.focus(); return; }
      const v = versions.find((x) => x.value === pick) || versions[0];
      go.disabled = true; go.textContent = 'Getting…'; msg.textContent = '';
      try {
        const res = await getVerses(v, r, st.bibleKey);
        if (!res.verses.length) throw new Error('notfound');
        it.ref = refLabel(r);
        it.ver = v.abbr;
        it.verKey = v.value;
        it.credit = res.copyright;
        it.title = '';
        const blocks = [];
        for (let i = 0; i < res.verses.length; i += it.per) blocks.push(res.verses.slice(i, i + it.per).map((x) => `${x.n} ${x.t}`).join('\n'));
        text.value = blocks.join('\n\n');
        ref.value = it.ref;
        changed();
        this.verseMsg = `Got ${refLabel(r)} (${v.abbr}). Fix anything you like in the box below.`;
        this.renderSlides();
      } catch (err) { msg.textContent = errorText(err); }
      finally { go.disabled = false; go.textContent = 'Get verses'; }
    } },
      h('label', { class: 'row stack' }, h('span', { class: 'lab', text: 'Verse' }), ref),
      h('label', { class: 'row stack' }, h('span', { class: 'lab', text: 'Version' }), ver),
      go);
    box.append(
      form, msg,
      h('div', { class: 'sg-grid' },
        h('div', { class: 'sg-left' },
          h('div', { class: 'row' }, h('span', { class: 'lab', text: 'Verses per slide' }), perSeg),
          h('label', { class: 'row stack' }, h('span', { class: 'lab', text: 'Words (a blank line starts a new slide)' }), text),
          h('p', { class: 'hint', text: st.bibleKey ? 'Licensed versions from your Bible key show their copyright in the small credit line.' : 'Want the NLT? Add your free Bible key in Settings → Bible verses. The NIV isn’t in that free plan, so paste NIV verses in yourself.' }),
          h('div', { class: 'btn-row' }, h('button', { class: 'btn small primary', type: 'button', text: 'Done', onclick: () => { this.editing = null; this.renderSlides(); if (this.live.itemId === it.id) this.send(); } }))),
        h('div', { class: 'sg-right' }, h('div', { class: 'sg-count-row' }, count, h('span', { class: 'hint', text: 'Here is how it will look:' })), preview)));
    changed();
  }

  // Versions for the verse picker: the free ones, then any the church's key can use.
  bibleVersions() {
    const st = library().settings;
    const out = FREE_VERSIONS.map((v) => ({ value: 'free:' + v.id, source: 'free', id: v.id, abbr: v.abbr, label: `${v.abbr} · ${v.name} (free)` }));
    if (st.bibleKey) for (const b of st.bibleList) out.push({ value: 'key:' + b.id, source: 'key', id: b.id, abbr: b.abbr || b.name, label: `${b.abbr} · ${b.name}` });
    return out;
  }

  biblePanel() {
    const st = library().settings;
    const fillDefault = () => {
      const vs = this.bibleVersions();
      defSel.replaceChildren(...vs.map((v) => h('option', { value: v.value, text: v.label })));
      defSel.value = vs.some((v) => v.value === st.bibleDefault) ? st.bibleDefault : vs[0].value;
    };
    const defSel = h('select', { class: 'input', id: 'bibleDef' });
    defSel.addEventListener('change', () => { st.bibleDefault = defSel.value; this.saveLib(); });
    const key = h('input', { class: 'input', id: 'bibleKey', type: 'password', autocomplete: 'off', spellcheck: 'false', maxlength: 100, placeholder: 'Paste your API.Bible key here', value: st.bibleKey });
    const show = h('button', { class: 'btn small', type: 'button', text: 'Show', onclick: () => { key.type = key.type === 'password' ? 'text' : 'password'; show.textContent = key.type === 'password' ? 'Show' : 'Hide'; } });
    const status = h('p', { class: 'hint', role: 'status' });
    const found = h('ul', { class: 'help-list' });
    const listFound = () => found.replaceChildren(...st.bibleList.map((b) => h('li', { text: `${b.abbr} · ${b.name}` })));
    const check = h('button', { class: 'btn small primary', type: 'button', text: 'Check key', onclick: async () => {
      const k = key.value.trim().replace(/[^A-Za-z0-9_-]/g, '');
      if (!k) { st.bibleKey = ''; st.bibleList = []; this.saveLib(); fillDefault(); listFound(); status.textContent = 'Key removed. The free versions still work.'; return; }
      check.disabled = true; status.textContent = 'Checking…';
      try {
        const list = await listKeyBibles(k);
        st.bibleKey = k;
        st.bibleList = list.slice(0, 60);
        this.saveLib();
        fillDefault(); listFound();
        status.textContent = list.length ? `It works. Your key can use ${list.length} version${list.length === 1 ? '' : 's'}. Pick one as the default above if you like.` : 'The key works, but no versions are turned on for it yet. Pick your Bibles on API.Bible, then press Check key again.';
      } catch (e) { status.textContent = e.message === 'key' ? 'That key didn’t work. Copy it again from API.Bible and paste it here.' : errorText(e); }
      finally { check.disabled = false; }
    } });
    const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer', text });
    fillDefault(); listFound();
    return h('details', { class: 'look' },
      h('summary', { text: 'Bible verses' }),
      h('p', { class: 'hint', text: 'Add a verse with + Verse in the Schedule. Three versions are free and ready now: BSB, WEB, and KJV. Getting a verse needs internet. After that, it’s saved.' }),
      h('div', { class: 'row stack' }, h('label', { for: 'bibleDef', text: 'Version to use first' }), defSel),
      h('h4', { class: 'set-sub', text: 'Want the NLT? Set up a free Bible key' }),
      h('p', { class: 'hint', text: 'API.Bible gives churches a free key. With it, Jericho can use up to 3 licensed versions you choose there, like the NLT. The free plan allows 5,000 lookups a month, far more than a church needs.' }),
      h('ol', { class: 'help-list steps' },
        h('li', {}, 'Go to ', link('https://api.bible/sign-up', 'api.bible/sign-up'), ' (or press “Start building free” on ', link('https://api.bible/', 'api.bible'), ').'),
        h('li', { text: 'Sign up with your email and a password. Then open the email they send you and confirm your address.' }),
        h('li', { text: 'When it asks about your app, name it something like “Our church slides.” For what it does, write “Shows Bible verses on screen during church services.” Choose the free Starter plan.' }),
        h('li', { text: 'Pick your Bibles. Choose New Living Translation (NLT), plus up to 2 more if you want. The NIV isn’t in the free plan, so for NIV verses, paste them in yourself.' }),
        h('li', { text: 'Copy your API key. It’s a long mix of letters and numbers on your app’s page.' }),
        h('li', { text: 'Paste it in the box below and press Check key. Jericho lists the versions your key can use, and they show up when you add a verse.' })),
      h('div', { class: 'row stack' }, h('label', { for: 'bibleKey', text: 'Your API.Bible key' }), h('div', { class: 'key-row' }, key, show, check)),
      status,
      found,
      h('p', { class: 'hint small', text: 'Their sign-up pages may look a little different from these steps. Your key stays on this computer only. It isn’t put in backup files, so add it again on a new computer.' }));
  }

  // Settings → YouTube search: the church's own free key, with plain steps to get one.
  ytPanel() {
    const st = library().settings;
    const key = h('input', { class: 'input', id: 'ytKey', type: 'password', autocomplete: 'off', spellcheck: 'false', maxlength: 100, placeholder: 'Paste your YouTube key here', value: st.ytKey });
    const show = h('button', { class: 'btn small', type: 'button', text: 'Show', onclick: () => { key.type = key.type === 'password' ? 'text' : 'password'; show.textContent = key.type === 'password' ? 'Show' : 'Hide'; } });
    const status = h('p', { class: 'hint', role: 'status', text: st.ytKey ? 'A key is saved. Search works when you add a YouTube video.' : '' });
    const check = h('button', { class: 'btn small primary', type: 'button', text: 'Check key', onclick: async () => {
      const k = cleanKey(key.value);
      if (!k) { st.ytKey = ''; this.saveLib(); status.textContent = 'Key removed. Search on YouTube still opens YouTube in a new tab.'; return; }
      check.disabled = true; status.textContent = 'Checking…';
      try {
        await searchYouTube(k, 'worship', 1);
        st.ytKey = k; this.saveLib();
        status.textContent = 'It works. When you add a YouTube video, type a song name and press Search.';
      } catch (e) { status.textContent = ytErrorText(e); }
      finally { check.disabled = false; }
    } });
    const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer', text });
    this.ytDetails = h('details', { class: 'look' },
      h('summary', { text: 'YouTube search' }),
      h('p', { class: 'hint', text: 'Search YouTube right inside Jericho when you add a YouTube video, then click a video to add it. It needs a free YouTube key from Google, made just for your church. Without a key, Search on YouTube opens YouTube in a new tab and you paste the link.' }),
      h('p', { class: 'hint', text: 'Videos still play in the regular YouTube player. If this computer is signed in to YouTube Premium in this browser, Premium still skips the ads.' }),
      h('h4', { class: 'set-sub', text: 'Get your free YouTube key (about 10 minutes)' }),
      h('ol', { class: 'help-list steps' },
        h('li', {}, 'Go to ', link('https://console.cloud.google.com/', 'console.cloud.google.com'), ' and sign in with a Google account. The church’s account is best. Agree to the terms if it asks.'),
        h('li', { text: 'Make a project: click the project picker at the top, then New project. Name it something like “Church slides” and press Create. Make sure it’s picked at the top.' }),
        h('li', {}, 'Turn on YouTube search: open ', link('https://console.cloud.google.com/apis/library/youtube.googleapis.com', 'YouTube Data API v3'), ' and press Enable.'),
        h('li', {}, 'Make the key: go to ', link('https://console.cloud.google.com/apis/credentials', 'Credentials'), ', press Create credentials, then API key.'),
        h('li', {}, h('b', { text: 'Pick the restriction: ' }), 'Google asks which APIs the key can use (API restrictions). Choose Restrict key, check ', h('b', { text: 'YouTube Data API v3' }), ', and save. If it doesn’t ask, press Edit API key and do it there. Then copy the key.'),
        h('li', { text: 'Paste the key below and press Check key.' })),
      h('div', { class: 'row stack' }, h('label', { for: 'ytKey', text: 'Your YouTube key' }), h('div', { class: 'key-row' }, key, show, check)),
      status,
      h('p', { class: 'hint small', text: 'It’s free. Google gives each key about 100 searches a day, which resets at midnight Pacific time. Google’s pages may look a little different from these steps. Your key stays on this computer only and isn’t put in backup files.' }));
    return this.ytDetails;
  }

  // Settings → About: the same About as the Timer & Announcements side, so you never have to switch sides.
  aboutPanel() {
    const body = h('div', { class: 'about-in' });
    const d = h('details', { class: 'look about-panel' }, h('summary', { text: 'About Jericho and a note from Harry' }), body);
    const fill = () => {
      const src = document.querySelector('#aboutDlg .dlg-body');
      if (!src) return;
      const copy = src.cloneNode(true);
      copy.querySelector('.dlg-actions')?.remove();
      copy.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'));
      copy.querySelectorAll('details').forEach((x) => { x.open = true; });
      body.replaceChildren(...copy.childNodes,
        h('div', { class: 'btn-row' }, h('button', { class: 'btn small', type: 'button', text: 'Updates', onclick: () => { this.updatesDetails.openTo(); this.updatesDetails.scrollIntoView({ block: 'start' }); } })));
    };
    d.addEventListener('toggle', () => { if (d.open) fill(); });
    return d;
  }

  // Save a quick fix from ✎ Edit back into the song (or the words item).
  saveQuick(it, slide, value) {
    if (it.type === 'song') {
      const song = songFor(it);
      if (!song) return;
      if (slide.title) {
        const lines = value.split('\n').map((x) => x.trim()).filter(Boolean);
        const t = (lines[0] || '').replace(/^song\s*:\s*/i, '').trim();
        if (t) song.title = t.slice(0, LIB_LIMITS.title);
        song.artist = (lines[1] || '').replace(/^artist\s*:\s*/i, '').trim().slice(0, LIB_LIMITS.meta);
      } else song.text = replaceSlideText(song.text, slide, value).slice(0, LIB_LIMITS.text);
      this.saveLib();
    } else {
      it.text = replaceSlideText(it.text, slide, value).slice(0, PLAN_LIMITS.text);
      this.save();
    }
    this.quick = null;
    // The fix may change how many slides there are. Keep the stage on a real slide.
    const n = this.liveSlides().length;
    if (this.live.itemId && this.live.idx >= n) this.live.idx = Math.max(0, n - 1);
    this.send();
    this.renderPlan();
    this.renderSlides();
    toast('Fixed. It’s saved for next time too.');
  }

  // A video in the plan: a file saved on this computer, or a YouTube link.
  renderVideoItem(it, box) {
    const changed = () => { this.save(); this.renderPlan(); if (this.live.itemId === it.id) this.send(); else this.updateNext(); refreshCtl?.(); };
    let refreshCtl = null;
    const title = h('input', { class: 'input', id: 'itTitle', type: 'text', maxlength: PLAN_LIMITS.title, placeholder: it.type === 'youtube' ? 'YouTube video' : 'Video name', value: it.title });
    title.addEventListener('input', () => { it.title = title.value; changed(); });
    // Fill the name from the video, unless you typed your own.
    let lastAuto = '';
    const nameIt = (name) => {
      if (it.title.trim() && it.title !== 'YouTube video' && it.title !== lastAuto) return;
      it.title = name.slice(0, PLAN_LIMITS.title); lastAuto = it.title; title.value = it.title; changed();
    };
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
        } }));
    } else {
      const url = h('input', { class: 'input', id: 'ytUrl', type: 'url', inputmode: 'url', placeholder: 'Paste the YouTube link here', value: it.yt ? `https://youtu.be/${it.yt}${it.start ? '?t=' + it.start : ''}` : '' });
      const thumb = h('div', { class: 'yt-thumb' });
      const showThumb = () => { thumb.replaceChildren(it.yt ? h('img', { src: `https://i.ytimg.com/vi/${it.yt}/hqdefault.jpg`, alt: 'Video preview', referrerpolicy: 'no-referrer' }) : h('span', { class: 'hint', text: 'The video preview shows here.' })); };
      const msg = h('p', { class: 'hint' });
      url.addEventListener('input', () => {
        const id = youtubeId(url.value);
        msg.textContent = url.value.trim() && !id ? "That doesn't look like a YouTube link. It should look like youtube.com/watch?v=… or youtu.be/…" : '';
        if (id !== it.yt || youtubeStart(url.value) !== it.start) {
          const newVideo = id !== it.yt;
          it.yt = id; it.start = id ? youtubeStart(url.value) : 0; changed(); showThumb();
          // A pasted link: fill in the name from YouTube (you can still type your own).
          if (id && newVideo) youtubeTitle(id).then((name) => { if (name && it.yt === id) nameIt(name); });
        }
      });
      showThumb();
      // Find a video: search inside Jericho with the church's key, or open YouTube in a new tab.
      const key = library().settings.ytKey;
      const q = h('input', { class: 'input', id: 'ytQ', type: 'search', placeholder: 'Song or video name, like Way Maker', autocomplete: 'off' });
      const results = h('div', { class: 'yt-results' });
      const setVideo = (id, name) => {
        it.yt = id; it.start = 0;
        if (name) nameIt(name);
        url.value = `https://youtu.be/${id}`; msg.textContent = '';
        changed(); showThumb();
      };
      const run = async () => {
        const text = q.value.trim();
        if (!text) { q.focus(); return; }
        if (!key) { window.open(youtubeSearchUrl(text), '_blank', 'noopener'); return; }
        results.replaceChildren(h('p', { class: 'hint', text: 'Searching…' }));
        try {
          const list = await searchYouTube(key, text);
          const mark = () => results.querySelectorAll('.yt-hit').forEach((b) => {
            const on = b.dataset.id === it.yt;
            b.setAttribute('aria-pressed', String(on));
            b.querySelector('.yt-pick').textContent = on ? '✓ Added' : 'Use this';
          });
          results.replaceChildren(...(list.length ? list.map((v) => h('button', { class: 'yt-hit', type: 'button', 'data-id': v.id, title: v.title,
            onclick: () => { setVideo(v.id, v.title); mark(); } },
            h('img', { src: v.thumb, alt: '', referrerpolicy: 'no-referrer', loading: 'lazy' }),
            h('span', { class: 'yt-hit-text' }, h('b', { text: v.title }), h('small', { text: v.channel })),
            h('span', { class: 'yt-pick' }))) : [h('p', { class: 'hint', text: 'Nothing found. Try fewer words.' })]));
          mark();
        } catch (e) { results.replaceChildren(h('p', { class: 'hint', text: ytErrorText(e) })); }
      };
      q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
      const pasteB = h('button', { class: 'btn small', type: 'button', text: 'Paste link', onclick: async () => {
        try { const t = await navigator.clipboard.readText(); url.value = t.trim(); url.dispatchEvent(new Event('input')); } catch { url.focus(); msg.textContent = 'Click in the YouTube link box and press Ctrl+V to paste.'; }
      } });
      const finder = h('div', { class: 'yt-find' },
        h('div', { class: 'row stack' }, h('label', { for: 'ytQ', text: 'Find a video' }),
          h('div', { class: 'key-row' }, q,
            h('button', { class: 'btn small primary', type: 'button', text: key ? 'Search' : 'Search on YouTube ↗', onclick: run }),
            key ? h('button', { class: 'btn small ghost', type: 'button', text: 'Open YouTube ↗', title: 'Search on YouTube itself, in a new tab', onclick: () => window.open(youtubeSearchUrl(q.value), '_blank', 'noopener') }) : null)),
        key ? null : h('p', { class: 'hint' }, 'YouTube opens in a new tab. Pick a video, copy its link (Share → Copy), come back, and press Paste link. ',
          h('button', { class: 'linkish', type: 'button', text: 'Search right here instead (set up in Settings → YouTube search)', onclick: () => this.openSettings('youtube') })),
        results);
      source = h('div', {},
        finder,
        h('div', { class: 'row stack' }, h('label', { for: 'ytUrl', text: 'YouTube link' }), h('div', { class: 'key-row' }, url, pasteB)), msg, thumb,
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
    // Start at: where the video begins (and where Start over goes back to).
    const startIn = h('input', { class: 'input start-in', id: 'vidStart', type: 'text', inputmode: 'numeric', placeholder: '0:00', value: fmtClock(it.start || 0), 'aria-describedby': 'vidStartHint' });
    startIn.addEventListener('change', () => {
      const t = parseClock(startIn.value);
      if (t == null) { startIn.value = fmtClock(it.start || 0); toast('Type a time like 1:30 or 90.'); return; }
      it.start = t;
      startIn.value = fmtClock(t);
      changed();
    });
    box.append(
      h('div', { class: 'video-item' },
        h('div', { class: 'row stack' }, h('label', { for: 'itTitle', text: 'Name in the Schedule' }), title),
        srcSeg, source,
        h('div', { class: 'row start-row' }, h('label', { for: 'vidStart', text: 'Start at' }), startIn,
          h('small', { class: 'hint', id: 'vidStartHint', text: 'Like 1:30. Play and Start over begin here.' }))),
      h('div', { class: 'video-ctl' }, playB, pauseB, againB),
      this.seekBox(isLive),
      this.vStatusEl,
      this.videoEndBox(it, changed),
    );
    this.updateVideoStatus();
  }

  // What happens when the video ends: go to the next item (the default), stay, or loop.
  videoEndBox(it, changed) {
    const i = this.plan.items.findIndex((x) => x.id === it.id);
    const nextIt = this.plan.items.slice(i + 1).find((x) => slidesFor(x).length);
    const hint = h('p', { class: 'hint' });
    let autoBox = null;
    const fill = () => {
      autoBox.disabled = it.loop;
      autoBox.closest('label').classList.toggle('off', it.loop);
      hint.textContent = it.loop
        ? 'It plays over and over until you press Next.'
        : it.stay ? 'Off. When it ends, the last frame stays on the screen until you press Next.'
          : !nextIt ? 'There’s nothing after this video in the Schedule yet, so it just stops at the end.'
            : isVideoItem(nextIt) ? `When it ends, “${itemTitle(nextIt).slice(0, 50)}” starts playing by itself.`
              : `When it ends, “${itemTitle(nextIt).slice(0, 50)}” goes on the screen by itself.`;
    };
    autoBox = checkbox(!it.stay, (on) => { it.stay = !on; changed(); fill(); });
    const box = h('div', { class: 'ps-note auto-next' },
      h('label', { class: 'switch' }, h('span', { text: 'When it ends, go to the next item by itself' }), autoBox),
      h('label', { class: 'switch' }, h('span', { text: 'Play it over and over (loop)' }), checkbox(it.loop, (v) => { it.loop = v; changed(); fill(); })),
      hint);
    fill();
    return box;
  }

  // A slider to move through the video on the projector, plus quick jumps.
  seekBox(isLive) {
    const range = h('input', { type: 'range', class: 'seek-range', min: 0, max: 1, step: 1, value: 0, 'aria-label': 'Move through the video' });
    const now = h('span', { class: 'seek-time', text: '0:00' });
    const total = h('span', { class: 'seek-time', text: '0:00' });
    let last = 0;
    const send = (t) => { this.vSeekHold = Date.now(); try { this.chan?.postMessage({ type: 'vseek', t }); } catch { /* closed */ } };
    range.addEventListener('input', () => {
      this.vDragging = true;
      now.textContent = fmtClock(Number(range.value));
      if (Date.now() - last > 250) { last = Date.now(); send(Number(range.value)); }
    });
    range.addEventListener('change', () => { this.vDragging = false; send(Number(range.value)); });
    const jump = (fn) => () => { const st = this.vStatus || {}; const t = Math.max(0, fn(st.t || 0, st.dur || 0)); range.value = String(t); now.textContent = fmtClock(t); send(t); };
    const b = (text, label, fn) => h('button', { class: 'btn small', type: 'button', text, 'aria-label': label, onclick: jump(fn) });
    this.vSeek = { range, now, total, btns: [
      b('⟲ 10 sec', 'Back 10 seconds', (t) => t - 10),
      b('10 sec ⟳', 'Ahead 10 seconds', (t, d) => (d ? Math.min(d - 1, t + 10) : t + 10)),
      b('Last 10 sec', 'Jump to the last 10 seconds', (t, d) => (d ? d - 10 : t))] };
    const box = h('div', { class: 'seek-box' + (isLive ? '' : ' off') },
      h('div', { class: 'seek-row' }, now, range, total),
      h('div', { class: 'seek-btns' }, ...this.vSeek.btns));
    this.vSeek.box = box;
    this.updateSeek();
    return box;
  }

  updateSeek() {
    const sk = this.vSeek;
    if (!sk || !sk.box.isConnected) return;
    const it = this.item();
    const live = !!it && this.live.itemId === it.id;
    const st = this.vStatus || {};
    const dur = live && st.dur > 0 ? st.dur : 0;
    sk.box.classList.toggle('off', !live);
    sk.range.disabled = !dur;
    sk.btns.forEach((x) => { x.disabled = !live; });
    sk.range.max = String(Math.max(1, Math.floor(dur)));
    sk.total.textContent = dur ? fmtClock(dur) : '–:––';
    // Don't fight the slider while you're dragging it, or right after you let go.
    if (!this.vDragging && Date.now() - (this.vSeekHold || 0) > 1200) {
      const t = live ? Math.min(dur || 0, st.t || 0) : 0;
      sk.range.value = String(Math.floor(t));
      sk.now.textContent = fmtClock(t);
    }
  }

  updateVideoStatus() {
    this.updateSeek();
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
      options: sceneGroups([{ group: 'Same as the rest', items: [{ value: '', label: 'Schedule background' }] }]),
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
    const all = h('button', { class: 'btn small', type: 'button', text: 'Use on everything in the Schedule', onclick: () => {
      const before = JSON.parse(JSON.stringify(this.plan));
      if (it.bg) Object.assign(L, it.bg);
      this.plan.items.forEach((x) => { x.bg = null; });
      this.save(); this.send(); this.renderSlides();
      toast('Everything in the Schedule now uses this background.', 'Undo', () => { this.plan = cleanPlan(before); this.save(); this.build(); });
    } });
    const pick = it.bg && it.bg.scene === 'photo' ? mediaPicker({ get: () => it.bg.media, set: (id) => { it.bg.media = id; changed(); } }) : null;
    return h('div', { class: 'item-look' }, bg, pick, pick ? null : colors, h('div', { class: 'btn-row' }, all));
  }

  // A song picked in the library: its slides, and buttons to add or edit it.
  renderLibrarySong(song, box) {
    if (!song) {
      box.append(h('div', { class: 'sl-empty' }, h('h2', { text: 'Your song library' }), h('p', { text: 'Pick a song on the left to see its slides. Use Find a song online for new ones.' })));
      return;
    }
    const slides = songSlides(song);
    box.append(
      h('div', { class: 'col-head' }, h('h2', { text: song.title || 'Untitled song' }), h('span', { class: 'spacer' }),
        h('button', { class: 'btn small', type: 'button', text: 'Edit song', onclick: () => { this.editSong = song.id; this.renderSlides(); } }),
        h('button', { class: 'btn small primary', type: 'button', text: '+ Add to Schedule', onclick: () => this.addSongToPlan(song.id) })),
      h('p', { class: 'hint', text: [song.artist ? 'Artist: ' + song.artist : '', song.author ? 'Writers: ' + song.author : ''].filter(Boolean).join(' · ') || ' ' }),
      this.slideGrid(slides, this.plan.look, null),
    );
  }

  slideGrid(slides, look, onPick) {
    if (!slides.length) return h('div', { class: 'empty-state', text: 'No words yet.' });
    const grid = h('div', { class: 'sl-grid' + (onPick ? '' : ' static') });
    slides.forEach((s, i) => {
      grid.append(h(onPick ? 'button' : 'div', { class: 'sl-card', type: onPick ? 'button' : undefined, 'data-i': i, style: { background: `linear-gradient(160deg, ${look.c1}66, ${look.base} 72%)` }, onclick: onPick ? () => onPick(i) : undefined },
        h('span', { class: 'sl-num', text: String(i + 1) + (s.label ? ' · ' + s.label : '') }),
        h('span', { class: 'sl-text', text: s.text }), s.sub ? h('span', { class: 'sl-sub', text: s.sub }) : null,
        s.credit ? h('span', { class: 'sl-credit', text: 'Credit line' }) : null));
    });
    return grid;
  }

  // Add or change a song in the library. Paste the whole song and it makes the slides.
  renderSongEditor(song, box) {
    if (!song) { this.editSong = null; this.renderSlides(); return; }
    const field = (id, label, key, max, ph) => {
      const i = h('input', { class: 'input', id, type: 'text', maxlength: max, placeholder: ph });
      i.value = song[key];
      i.addEventListener('input', () => { song[key] = key === 'ccli' ? i.value.replace(/[^0-9]/g, '') : i.value; changed(); });
      return [h('div', { class: 'row stack' }, h('label', { for: id, text: label }), i), i];
    };
    const [titleRow, titleIn] = field('sgTitle', 'Song name', 'title', LIB_LIMITS.title, 'Song name');
    const [authRow, authIn] = field('sgAuthor', 'Writers (for the credit line)', 'author', LIB_LIMITS.meta, 'Who wrote it');
    const [artistRow] = field('sgArtist', 'Artist', 'artist', LIB_LIMITS.meta, 'Who sings it (shows on the title slide)');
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
      // Words with no Verse or Chorus labels get a guess, the same as songs found online.
      const g = guessParts(f.text);
      text.value = song.text = g.text;
      const filled = [];
      if (f.title && !song.title) { song.title = titleIn.value = f.title; filled.push('name'); }
      if (f.author && !song.author) { song.author = authIn.value = f.author; filled.push('writers'); }
      if (f.copyright && !song.copyright) { song.copyright = copyIn.value = f.copyright; filled.push('copyright'); }
      if (f.ccli && !song.ccli) { song.ccli = ccliIn.value = f.ccli; filled.push('CCLI song #'); }
      if (f.license && !library().settings.license) { library().settings.license = f.license; const li = document.getElementById('ccliLic'); if (li) li.value = f.license; filled.push('license #'); }
      changed();
      const bits = [];
      if (filled.length) bits.push(`Filled in the ${filled.join(', ')} for you.`);
      if (g.changed) bits.push('Labeled the Verse, Chorus, and Bridge parts.');
      if (g.changed) toast(bits.join(' ') + ' Check that they look right.', 'Undo labels', () => { text.value = song.text = f.text; changed(); });
      else if (bits.length) toast(bits.join(' ') + ' Check that they look right.');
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
    const labelBtn = h('button', { class: 'btn small', type: 'button', text: 'Label the parts for me', title: 'Guesses Verse, Chorus, and Bridge from the pattern of the song',
      onclick: () => {
        const before = text.value;
        const next = reguess(before);
        if (next === before) { toast('Jericho could not find a pattern in these words. Leave a blank line between parts, then try again.'); return; }
        text.value = song.text = next;
        changed();
        toast('Labeled the parts. Check them, and change any that are wrong.', 'Undo', () => { text.value = song.text = before; changed(); });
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
        this.leftTab === 'library' ? h('button', { class: 'btn small', type: 'button', text: '+ Add to Schedule', onclick: () => this.addSongToPlan(song.id) }) : null,
        h('button', { class: 'btn small primary', type: 'button', text: 'Done', onclick: () => this.closeSongEditor(song) })),
      h('p', { class: 'hint', text: inPlan ? 'Saved as you type. Changes update this song everywhere it is used.' : 'Saved as you type.' }),
      h('div', { class: 'sg-grid' },
        h('div', { class: 'sg-left' },
          titleRow, h('div', { class: 'pair' }, artistRow, ccliRow), authRow, copyRow,
          h('div', { class: 'row stack' }, h('label', { for: 'sgText', text: 'Words' }), text),
          h('div', { class: 'btn-row' }, breakBtn, labelBtn)),
        h('div', { class: 'sg-right' },
          h('div', { class: 'row stack' }, h('span', { class: 'lab', text: 'Slides' }), modeSeg),
          song.split === 'auto'
            ? h('div', { class: 'row' }, h('span', { class: 'lab', text: 'Lines per slide' }), linesSeg)
            : h('p', { class: 'hint', text: 'Each blank line in the words starts a new slide, exactly where you put it.' }),
          h('label', { class: 'switch' }, h('span', { text: 'Start with a title slide (song and artist)' }), checkbox(song.titleSlide !== false, (on) => { song.titleSlide = on; changed(); })),
          this.songBgControl(song, () => { this.saveLib(); changed(); }),
          h('div', { class: 'sg-count-row' }, count, h('span', { class: 'hint', text: 'Here is how it will look:' })),
          preview)),
    );
    changed();
  }

  renderEditor(it, box) {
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
        h('button', { class: 'btn small ghost danger', type: 'button', text: 'Remove from Schedule', onclick: () => this.removeItem(it.id) }),
        h('button', { class: 'btn small primary', type: 'button', text: 'Done', onclick: () => { this.editing = null; this.renderSlides(); if (this.live.itemId === it.id) this.send(); } })),
      h('div', { class: 'row stack' }, h('label', { for: 'itTitle', text: 'Name' }), title),
      h('div', { class: 'row stack' }, h('label', { for: 'itText', text: isSong ? 'Words (a blank line starts a new slide)' : 'Words' }), text),
      h('div', { class: 'ed-foot' }, count,
        isSong ? h('span', { class: 'hint', text: 'Only show songs your church is licensed to use (for example, through CCLI).' }) : null),
    );
  }

  updateCaption() {
    if (!this.caption) return;
    const it = this.item(this.live.itemId);
    const slides = this.liveSlides();
    this.caption.textContent = this.black ? 'Black screen is on' : this.logo ? 'Logo is showing' : this.clear ? 'Words are hidden'
      : !it ? 'Nothing on stage yet' : it.type === 'timer' ? 'Timer & Announcements' : isVideoItem(it) ? `${itemTitle(it)} · ${this.vPlaying ? 'playing' : 'paused'}` : `${itemTitle(it)} · ${this.live.idx + 1} of ${slides.length}`;
  }

  updateNext() {
    const n = this.nextInfo();
    this.nextView.setLook(lookFor(this.plan, n.item));
    this.nextView.show({ text: n.slide && !n.slide.timer ? n.slide.text : n.slide && n.slide.timer ? 'Timer & Announcements' : '', sub: n.slide ? n.slide.sub : '', pic: n.slide ? n.slide.pic || '' : '', credit: '' });
    this.nextLabel.textContent = !n.slide ? 'End of the schedule' : n.item.id !== this.live.itemId ? 'Starts ' + itemTitle(n.item) : `${n.slide.label || 'Slide'} · ${n.idx + 1}`;
  }

  updateButtons() {
    for (const [b, on] of [[this.blackBtn, this.black], [this.clearBtn, this.clear], [this.logoBtn, this.logo]]) {
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }

  // ---------------------------------------------------------------- backup file
  // One file with everything: songs, Schedule, the timer show, pictures, and the song log.
  async exportAll(withVideos) {
    toast('Making your backup file…');
    const media = await exportMedia(withVideos ? ['image', 'video'] : ['image']);
    let timer = null;
    try { timer = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { /* none */ }
    // The Bible and YouTube keys stay on this computer. They don't go into backup files.
    const lib = { ...library(), settings: { ...library().settings, bibleKey: '', bibleList: [], ytKey: '' } };
    const data = { kind: 'jericho-backup', v: 2, saved: new Date().toISOString(), library: lib, plan: this.plan, timer, songLog: songLog(), schedules: schedules(), media };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const church = (library().settings.church || '').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-').slice(0, 30).toLowerCase();
    download(blob, `jericho-backup-${church ? church + '-' : ''}${today()}.json`);
    library().settings.lastBackup = Date.now();
    saveLibrary();
    this.updateBackupNote();
    toast(`Backup file saved (${formatSize(blob.size)}). Keep it somewhere safe, like a USB drive or cloud folder.`);
  }

  importAll() {
    const input = h('input', { type: 'file', accept: '.json,application/json' });
    input.onchange = async () => {
      const f = input.files[0];
      if (!f) return;
      if (f.size > 900e6) { toast('That file is too big to be a Jericho backup.'); return; }
      let data;
      try { data = JSON.parse(await f.text()); } catch { data = null; }
      if (!data || (data.kind !== 'jericho-backup' && data.kind !== 'kairos-backup')) { toast("That file didn't open. Make sure it's a Jericho backup file."); return; }
      const what = ['songs (added to your library)', 'your Schedule'].concat(data.timer ? ['your Timer & Announcements show'] : []).concat(Array.isArray(data.media) && data.media.length ? [`${data.media.length} pictures or videos`] : []);
      if (!confirm(`Open this backup from ${data.saved ? new Date(data.saved).toLocaleDateString() : 'an earlier date'}?\n\nIt brings in ${what.join(', ')}. Your current Schedule${data.timer ? ' and timer show' : ''} will be replaced.`)) return;
      try {
        const incoming = cleanLibrary(data.library);
        const lib = library();
        for (const s of incoming.songs) {
          const i = lib.songs.findIndex((x) => x.id === s.id);
          if (i >= 0) lib.songs[i] = s; else lib.songs.push(s);
        }
        for (const k of ['license', 'church', 'logo']) if (incoming.settings[k] && !lib.settings[k]) lib.settings[k] = incoming.settings[k];
        saveLibrary();
        const plan = cleanPlan(data.plan);
        if (!(data.plan && data.plan.v >= 2) && !plan.items.some((x) => x.type === 'timer')) plan.items.unshift(timerItem());
        migratePlan(plan);
        this.plan = plan;
        // Saved Schedules from the backup are added to the ones here (same name: the backup's wins).
        if (data.schedules && typeof data.schedules === 'object') {
          const cur = schedules();
          const inc = Array.isArray(data.schedules.saved) ? data.schedules.saved : [];
          setSchedules({ saved: [...inc, ...cur.saved.filter((x) => !inc.some((y) => String(y?.name || '').toLowerCase() === x.name.toLowerCase()))], weeks: cur.weeks.length ? cur.weeks : data.schedules.weeks });
        }
        if (data.timer && typeof data.timer === 'object') {
          const cfg = sanitize(data.timer);
          try { localStorage.setItem(DRAFT_KEY, JSON.stringify(cfg)); } catch { /* full */ }
          window.dispatchEvent(new CustomEvent('kairos:draft-restored', { detail: cfg }));
        }
        const n = await importMedia(data.media);
        if (Array.isArray(data.songLog)) mergeSongLog(data.songLog);
        this.sel = this.plan.items[0]?.id || null;
        this.live = { itemId: null, idx: -1 };
        this.screen = 'words';
        this.save();
        this.settingsDlg.close();
        this.build();
        toast(`Opened. ${library().songs.length} songs in your library, ${this.plan.items.length} items in the Schedule${n ? `, ${n} pictures or videos` : ''}.`);
      } catch { toast("Part of that backup didn't open. Your songs that did open are saved."); }
    };
    input.click();
  }

  show() {
    this.root.hidden = false;
    this.send();
    if (!tourDone()) setTimeout(() => { if (!this.root.hidden) this.tour(); }, 700);
  }
  hide() { this.root.hidden = true; this.liveView.stop(); this.nextView.stop(); this.cdStage?.stop(); this.cdRunning = false; clearInterval(this.cdLoop); }
}

function download(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// When each song was last used, and how often in the last 3 months, from the song use log.
function songUse() {
  const cut = new Date(); cut.setMonth(cut.getMonth() - 3);
  const since = cut.toLocaleDateString('en-CA');
  const m = new Map();
  for (const x of songLog()) {
    const r = m.get(x.id) || { last: '', recent: 0 };
    if (x.d > r.last) r.last = x.d;
    if (x.d >= since) r.recent++;
    m.set(x.id, r);
  }
  return m;
}

function usedText(u) {
  if (!u || !u.last) return '';
  const d = new Date(u.last + 'T12:00');
  return 'used ' + new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }).format(d);
}

// Songs with the same name (ignoring case, punctuation, and things like "(Live)").
function findDuplicates(songs) {
  const key = (t) => String(t || '').toLowerCase().replace(/\((live|acoustic|radio version|studio|remastered)[^)]*\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const m = new Map();
  for (const sg of songs) { const k = key(sg.title); if (!k) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(sg); }
  return [...m.values()].filter((g) => g.length > 1);
}

// "Sunday, Dec 6": the next Sunday, or today if it's Sunday.
function serviceDay() {
  const d = new Date();
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' }).format(d);
}

// The Jericho mark: two towers and a wall.
function jerichoMark() {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'brand-mark');
  for (const d of ['M3 20h18', 'M5 20V10l2-2 2 2v10', 'M15 20V10l2-2 2 2v10', 'M9 14h6', 'M9 17h6']) {
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); s.append(p);
  }
  return s;
}

// 95 -> "1:35", 3725 -> "1:02:05"
function fmtClock(t) {
  t = Math.max(0, Math.floor(Number(t) || 0));
  const h2 = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s2 = t % 60;
  return h2 ? `${h2}:${String(m).padStart(2, '0')}:${String(s2).padStart(2, '0')}` : `${m}:${String(s2).padStart(2, '0')}`;
}
// "1:30" or "90" -> 90. Anything else -> null.
function parseClock(v) {
  v = String(v || '').trim();
  if (!v) return 0;
  if (!/^\d{1,5}(:\d{1,2}){0,2}$/.test(v)) return null;
  const t = v.split(':').reduce((a, n) => a * 60 + Number(n), 0);
  return t <= 86400 ? t : null;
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

const mediaIdOk = (v) => (typeof v === 'string' && /^m[a-z0-9]{6,30}$/.test(v) ? v : '');

function svgIcon(name = 'screen') {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  const paths = {
    screen: ['M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M8 21h8M12 17v4'],
    clock: ['M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'M12 9v4l2.5 2', 'M10 2h4'],
    music: ['M9 18V5l12-2v13', 'M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M18 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
    lines: ['M4 6h16M4 12h16M4 18h10'],
    deck: ['M3 5h18v12H3z', 'M8 21h8M12 17v4', 'M7 9h6M7 12h10'],
    book: ['M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z', 'M4 19V5', 'M12 7v6M9.5 9.5h5'],
    live: ['M2 7h20v10H2z', 'M5 14h9'],
    play: ['M6 4l14 8-14 8z'],
    search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M21 21l-4.3-4.3'],
    check: ['M9 11l3 3 8-8', 'M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9'],
    folder: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
    stage: ['M2 5h20v11H2z', 'M7 20h10', 'M6 9h8M6 12h5'],
    broadcast: ['M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4'],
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
    const hint = h('div', { class: 'out-hint' }, h('b', { text: 'Projector screen' }), h('span', { text: 'Press F or double-click for full screen, and Esc to leave it. Run everything from the Worship window.' }));
    // Browsers won't let a new window go full screen or play sound until someone clicks it once.
    // So the projector asks for one click, before the service. After that it never needs the mouse.
    this.ready = false;
    this.startCard = h('button', { class: 'out-start', type: 'button' },
      h('b', { text: 'Click here to start the projector' }),
      h('span', { text: 'One click puts it in full screen and lets videos play with sound. After that, run everything from Jericho. Press Esc to leave full screen.' }));
    root.append(stage, hint, this.startCard);
    this.hint = hint;
    this.view = new LiveView(stage, { animate: true });
    // The Timer & Announcements show: same design as in its own tab, updated live when it changes there.
    this.cdBox = h('div', { class: 'out-countdown', hidden: true });
    root.insertBefore(this.cdBox, hint);
    this.vidBox = h('div', { class: 'out-video', hidden: true });
    root.insertBefore(this.vidBox, hint);
    // Covers a YouTube video that had to start with no sound. Clicks inside YouTube's own player
    // don't reach this window, so this sits on top to catch the one click that turns sound on.
    this.soundBtn = h('button', { class: 'out-sound', type: 'button', hidden: true, 'aria-label': 'Turn sound on' }, h('span', { text: '🔊 Click for sound' }));
    this.soundBtn.addEventListener('click', (e) => { e.stopPropagation(); this.markReady(); this.fullOn(); this.soundOn(); });
    this.soundBtn.addEventListener('pointerdown', () => unlockAudio());
    root.insertBefore(this.soundBtn, hint);
    window.addEventListener('message', (e) => this.onYt(e));
    root.addEventListener('pointerdown', () => { if (this.vEl && this.vEl.tagName === 'VIDEO' && this.vEl.muted) { this.vEl.muted = false; this.report(''); } });
    this.screen = 'words';
    window.addEventListener('storage', (e) => { if (e.key === 'kairos.draft.v1' && this.screen === 'countdown') this.loadCountdown(); });
    root.addEventListener('pointerdown', () => unlockAudio());
    root.addEventListener('click', () => { if (!this.ready) { this.markReady(); this.fullOn(); } });
    this.view.setLook(cleanPlan({}).look);
    this.chan = 'BroadcastChannel' in window ? new BroadcastChannel(CHANNEL) : null;
    if (this.chan) {
      this.chan.onmessage = (e) => {
        const d = e.data;
        if (d && d.type === 'vseek') { this.seekVideo(Number(d.t)); return; }
        if (!d || d.type !== 'state') return;
        // Logo and Black screen go on top of the timer show too.
        const scr = d.screen === 'countdown' && !d.black && !d.logo ? 'countdown' : 'words';
        this.setScreen(scr);
        this.applyVideo(scr === 'countdown' ? null : d.video, !!d.black || !!d.logo);
        this.syncLogo(typeof d.logoId === 'string' ? d.logoId : '');
        if (scr === 'countdown') return;
        const look = cleanPlan({ look: d.look }).look;
        const key = JSON.stringify(look);
        if (key !== this.lookKey) { this.lookKey = key; this.view.setLook(look); }
        document.documentElement.classList.toggle('see-through', look.clear);
        const s = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
        this.view.show({ text: s(d.text, 2000), sub: s(d.sub, 300), credit: s(d.credit, 600), pic: mediaIdOk(d.pic), black: !!d.black, clear: !!d.clear, logo: !!d.logo });
      };
      this.chan.postMessage({ type: 'hello', role: 'projector', ready: false });
      // Let the control screen know this window is still open.
      setInterval(() => { try { this.chan.postMessage({ type: 'here', role: 'projector', ready: this.ready }); } catch { /* closed */ } }, 4000);
      window.addEventListener('pagehide', () => { try { this.chan.postMessage({ type: 'bye', role: 'projector' }); } catch { /* closed */ } });
    }
    document.title = 'Jericho projector';
    const fs = () => {
      const de = document.documentElement;
      if (document.fullscreenElement) document.exitFullscreen?.();
      else (de.requestFullscreen || de.webkitRequestFullscreen)?.call(de);
    };
    document.addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'f') { e.preventDefault(); fs(); } });
    // The first click already went full screen, so its double-click shouldn't undo it.
    root.ondblclick = () => { if (Date.now() - (this.readyAt || 0) > 900) fs(); };
    const poke = () => { root.classList.remove('idle'); clearTimeout(this.t); this.t = setTimeout(() => root.classList.add('idle'), 3000); };
    root.onpointermove = poke;
    poke();
    if ('wakeLock' in navigator) navigator.wakeLock.request('screen').catch(() => {});
    this.tryAutoStart();
  }

  // Some church computers are set up (with a browser policy) to allow full screen and sound with no click.
  // If this one is, skip the start card.
  tryAutoStart() {
    let sound = false;
    try {
      const C = window.AudioContext || window.webkitAudioContext;
      const ctx = new C();
      sound = ctx.state === 'running';
      ctx.close();
    } catch { /* no audio */ }
    const de = document.documentElement;
    const req = de.requestFullscreen || de.webkitRequestFullscreen;
    if (!sound || !req) return;
    Promise.resolve(req.call(de)).then(() => this.markReady()).catch(() => {});
  }

  fullOn() {
    const de = document.documentElement;
    if (document.fullscreenElement || document.webkitFullscreenElement) return;
    try { Promise.resolve((de.requestFullscreen || de.webkitRequestFullscreen)?.call(de)).catch(() => {}); } catch { /* not allowed */ }
  }

  markReady() {
    if (this.ready) return;
    this.ready = true;
    this.startCard.hidden = true;
    this.readyAt = Date.now();
    unlockAudio();
    try { this.chan?.postMessage({ type: 'here', role: 'projector', ready: true }); } catch { /* closed */ }
    // A video that was waiting for the click can start now, with sound.
    if (this.vEl && this.vEl.tagName === 'VIDEO') {
      this.vEl.muted = false;
      if (this.vState?.playing && this.vEl.paused) this.vEl.play().catch(() => {});
    } else if (this.yt) this.soundOn();
    this.report('');
  }

  // Turn YouTube sound back on after it had to start muted.
  soundOn() {
    this.soundBtn.hidden = true;
    if (!this.yt) return;
    this.yt.muted = false;
    this.yt.blocked = false;
    this.ytCmd('unMute');
    this.ytApply();
    this.report('');
  }

  async syncLogo(id) {
    if (id === this.logoId) return;
    this.logoId = id;
    const url = id ? await mediaUrl(id) : null;
    if (this.logoId === id) this.view.setLogo(url);
  }

  // ---- video on the projector
  report(err) {
    const v = this.vEl;
    const msg = { type: 'vstatus', err: err || '' };
    if (v && v.tagName === 'VIDEO') Object.assign(msg, { t: v.currentTime, dur: Number.isFinite(v.duration) ? v.duration : 0 });
    else if (this.yt) Object.assign(msg, { t: this.yt.t || 0, dur: this.yt.dur || 0 });
    try { this.chan?.postMessage(msg); } catch { /* closed */ }
  }

  // Jump the video on the projector to a spot (in seconds).
  seekVideo(t) {
    if (!Number.isFinite(t) || !this.vEl) return;
    t = Math.max(0, Math.min(86400, t));
    if (this.vEl.tagName === 'VIDEO') {
      const dur = Number.isFinite(this.vEl.duration) ? this.vEl.duration : t;
      try { this.vEl.currentTime = Math.min(t, Math.max(0, dur - 0.2)); } catch { /* not loaded */ }
    } else if (this.yt) {
      this.yt.endedSeq = -1;
      this.yt.t = t;
      this.ytCmd('seekTo', [t, true]);
    }
    this.report('');
  }

  sendEnded() {
    try { this.chan?.postMessage({ type: 'vended', seq: this.vState ? this.vState.seq : -1 }); } catch { /* closed */ }
  }

  ytCmd(func, args = []) {
    try { this.vEl?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), YT_ORIGIN); } catch { /* not ready */ }
  }

  // The video got to its end: loop it, or tell the Worship window so it can go on to the next item.
  ytEnded() {
    if (!this.yt || this.yt.endedSeq === this.vState?.seq) return;
    if (this.vState?.loop) { this.ytCmd('seekTo', [this.vState.start || 0, true]); this.ytCmd('playVideo'); return; }
    this.yt.endedSeq = this.vState?.seq;
    this.sendEnded();
  }

  ytState(n) {
    const was = this.yt.state;
    this.yt.state = n;
    // 0 means the YouTube video got to its end. A new play (1) after that can end again.
    if (n === 1 && this.yt.endedSeq === this.vState?.seq && was === 0) this.yt.endedSeq = -1;
    if (n === 0 && was !== 0) this.ytEnded();
  }

  onYt(e) {
    if (!YT_ORIGINS.includes(e.origin) || !this.yt || !this.vEl || e.source !== this.vEl.contentWindow) return;
    let d;
    try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
    if (!d || typeof d !== 'object') return;
    if (d.event === 'onReady' || d.event === 'initialDelivery') this.ytApply();
    if (d.event === 'onError') { this.report("YouTube won't let this video play outside YouTube. Try another video, or use a saved video file."); return; }
    if (d.event === 'onStateChange' && typeof d.info === 'number') { this.ytState(d.info); return; }
    const info = d.info && typeof d.info === 'object' ? d.info : null;
    if (!info) return;
    if (typeof info.currentTime === 'number') this.yt.t = info.currentTime;
    if (typeof info.duration === 'number') this.yt.dur = info.duration;
    if (typeof info.playerState === 'number') this.ytState(info.playerState);
    // Backup: if the player sits at the very end and stops moving, count it as ended too.
    if (this.yt.dur > 1 && this.yt.t >= this.yt.dur - 0.6 && this.yt.state !== 1 && this.yt.state !== 3) this.ytEnded();
    const now = Date.now();
    if (now - (this.yt.sent || 0) > 700) { this.yt.sent = now; this.report(this.yt.blocked && this.yt.state !== 1 ? 'Click the projector window once so the video can play with sound.' : ''); }
  }

  ytApply() {
    const v = this.vState;
    if (!v || !this.yt) return;
    if (this.yt.seq !== v.seq) { this.yt.seq = v.seq; this.ytCmd('seekTo', [v.start || 0, true]); }
    if (this.yt.muted) this.ytCmd('mute');
    this.ytCmd(v.playing ? 'playVideo' : 'pauseVideo');
  }

  async applyVideo(v, black) {
    const ok = v && typeof v === 'object' && (v.kind === 'yt' ? /^[\w-]{11}$/.test(v.ref) : /^m[a-z0-9]{6,30}$/.test(v.ref));
    this.vidBox.hidden = !ok || black;
    if (black) this.soundBtn.hidden = true;
    if (!ok) {
      if (this.vEl) { this.vEl.remove(); this.vEl = null; this.vKey = ''; this.yt = null; clearInterval(this.ytPoll); }
      this.soundBtn.hidden = true;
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
        el.onended = () => { this.report(''); this.sendEnded(); };
        el.onerror = () => this.report("This video file can't be played. MP4 (H.264) works best.");
        // Once it has loaded enough, start it if it should be playing (the first play() can come too early).
        el.addEventListener('canplay', () => { if (this.vEl === el && this.vState?.playing && el.paused && !this.vidBox.hidden) el.play().catch(() => {}); }, { once: true });
        this.vEl = el;
        this.vSeqDone = -1;
        this.vidBox.replaceChildren(el);
      } else {
        if (!navigator.onLine) { this.report('No internet right now, so YouTube videos cannot play. A saved video file works without internet.'); this.vidBox.hidden = true; this.vKey = ''; return; }
        // Nobody has clicked this window yet, so the browser won't allow sound. Start with no sound
        // right away (so it still plays by itself) instead of waiting to find out.
        const startMuted = !this.ready && v.playing;
        const el = h('iframe', {
          class: 'out-yt', title: 'YouTube video', allow: 'autoplay; encrypted-media; picture-in-picture', referrerpolicy: 'strict-origin-when-cross-origin',
          src: `${YT_ORIGIN}/embed/${v.ref}?autoplay=${v.playing ? 1 : 0}${startMuted ? '&mute=1' : ''}&controls=0&rel=0&playsinline=1&enablejsapi=1&start=${Math.floor(v.start)}&origin=${encodeURIComponent(location.origin)}`,
        });
        this.yt = { seq: v.seq, t: 0, dur: 0, state: -1, muted: startMuted, blocked: startMuted };
        this.soundBtn.hidden = !startMuted;
        // Don't cover the video with the big start card: the small sound button does the same job.
        if (startMuted) this.startCard.hidden = true;
        if (startMuted) this.report('The video is playing with no sound. Click the projector window one time, and from then on videos play with sound.');
        el.addEventListener('load', () => {
          // Ask the YouTube player to tell us its time, so the control screen can show it.
          const hello = () => { try { el.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), YT_ORIGIN); } catch { /* ignore */ } };
          hello();
          // Ask the player to tell us when it plays, pauses, or ends.
          this.ytCmd('addEventListener', ['onStateChange']);
          this.ytCmd('addEventListener', ['onError']);
          clearInterval(this.ytPoll);
          this.ytPoll = setInterval(hello, 2000);
          // Don't count on autoplay in the link alone: tell the player to play a few times until it does.
          [400, 1200, 2500].forEach((ms) => setTimeout(() => { if (this.vEl === el && this.vState?.playing && this.yt && this.yt.state !== 1) this.ytApply(); }, ms));
          // Still not playing? The browser blocked sound because nobody has clicked this window yet.
          // Play it with no sound instead (always allowed), so the video still starts by itself.
          // One click on the projector (or the Sound button on the screen) turns the sound on.
          setTimeout(() => {
            if (this.vEl !== el || !this.yt || !this.vState?.playing || this.yt.state === 1) return;
            this.yt.blocked = true;
            this.yt.muted = true;
            this.ytCmd('mute');
            this.ytCmd('playVideo');
            this.soundBtn.hidden = false;
            this.report('The video is playing with no sound. Click the projector window one time, and from then on videos play with sound.');
          }, 1800);
        });
        this.vEl = el;
        this.vidBox.replaceChildren(el);
        return;
      }
    }
    if (v.kind === 'yt') {
      this.ytApply();
      if (!this.ready && v.playing) this.report('The projector window needs one click before YouTube can play. Click it one time (before the service is best). After that, Play works from here.');
      return;
    }
    const el = this.vEl;
    if (!el) return;
    el.loop = v.loop;
    if (this.vSeqDone !== v.seq) { this.vSeqDone = v.seq; try { el.currentTime = v.start; } catch { /* not loaded */ } }
    if (v.playing && !black) {
      el.play().catch((err) => {
        if (err && err.name === 'NotAllowedError') { el.muted = true; el.play().catch(() => {}); this.report('The video is playing with no sound. Click the projector window one time (before the service is best), and from then on videos play with sound.'); }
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
