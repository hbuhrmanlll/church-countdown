// The editor: preview on the left, settings on the right.
import {
  FONTS, SCENE_LIST, PALETTES, LIMITS, WEEKDAYS, APP_VERSION,
  defaultText, sanitize, encodeConfig, localTimeZone, weeklyTarget, ANIMS,
} from './config.js?v=2.16.0';
import { Stage, Clock, unlockAudio, playChime } from './render.js?v=2.16.0';
import { renderStill, hexToRgb } from './scenes.js?v=2.16.0';
import { mediaPicker, chooseFile } from './mediaui.js?v=2.16.0';
import { mediaUrl } from './media.js?v=2.16.0';
import { TEMPLATES } from './templates.js?v=2.16.0';
import qrcode from './vendor/qrcode.js?v=2.16.0';
import { richToolbar, migrateList, plainText } from './richtext.js?v=2.16.0';
import { h, group, rangeRow, colorRow, selectRow, seg, segRow, switchRow, textRow, row, contrast, sortable } from './ui.js?v=2.16.0';

const DRAFT_KEY = 'kairos.draft.v1';
const $ = (id) => document.getElementById(id);

const fontOptions = [
  { group: 'Clean', items: ['outfit', 'montserrat', 'spacegrotesk'].map((k) => ({ value: k, label: FONTS[k].name })) },
  { group: 'Tall and bold', items: ['oswald', 'bebas'].map((k) => ({ value: k, label: FONTS[k].name })) },
  { group: 'Classic', items: ['fraunces', 'playfair', 'cormorant', 'dmserif'].map((k) => ({ value: k, label: FONTS[k].name })) },
  { group: 'Handwritten', items: [{ value: 'greatvibes', label: FONTS.greatvibes.name }] },
];
// Backgrounds grouped the same way as the Background tab.
export const sceneGroups = (extra = []) => [
  ...extra,
  { group: 'Your own', items: [{ value: 'photo', label: 'My picture or video' }] },
  { group: 'Still (no motion)', items: SCENE_LIST.filter((x) => x.feel === 'Still').map((x) => ({ value: x.id, label: x.name })) },
  { group: 'Calm and classic', items: SCENE_LIST.filter((x) => !['Still', 'Epic', 'Yours'].includes(x.feel)).map((x) => ({ value: x.id, label: x.name })) },
  { group: 'Epic', items: SCENE_LIST.filter((x) => x.feel === 'Epic').map((x) => ({ value: x.id, label: x.name })) },
];
const weightName = { 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' };
const weightOptions = (font) => FONTS[font].weights.map((w) => ({ value: String(w), label: weightName[w] || String(w) }));

function assignDeep(target, src) {
  for (const k of Object.keys(target)) if (!(k in src)) delete target[k];
  for (const [k, v] of Object.entries(src)) {
    const cur = target[k];
    if (Array.isArray(v)) {
      const arr = Array.isArray(cur) ? cur : [];
      arr.length = v.length;
      v.forEach((item, i) => {
        if (item && typeof item === 'object' && arr[i] && typeof arr[i] === 'object') assignDeep(arr[i], item);
        else arr[i] = item;
      });
      target[k] = arr;
    } else if (v && typeof v === 'object') {
      if (cur && typeof cur === 'object' && !Array.isArray(cur)) assignDeep(cur, v); else target[k] = v;
    } else target[k] = v;
  }
}

export function loadDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw || raw.length > LIMITS.maxJson) return null;
    return sanitize(JSON.parse(raw));
  } catch { return null; }
}

export class Editor {
  constructor(cfg) {
    this.cfg = cfg;
    this.sel = 'timer';
    this.tab = 'start';
    this.history = [JSON.stringify(cfg)];
    this.hIndex = 0;
    this.clock = new Clock();
    this.phase = 'live';
    this.stage = new Stage($('editStage'), { editable: true });
    this.stage.root.classList.add('editable');
    this.stage.onEnd = () => { if (this.cfg.end.chime) playChime(this.cfg.end.volume / 100); };
    this.stage.setConfig(cfg);
    this.stage.start();
    this.clock.sync(cfg.time, false);
    this.bindChrome();
    this.bindDrag();
    this.renderPane();
    this.markSelection();
    this.updatePreviewBar();
    this.tick = setInterval(() => this.stage.update(this.left()), 100);
    this.stage.update(this.left(), true);
  }

  // Time left for the preview. A "last minute" demo overrides the real time.
  left() {
    if (this.demoEnd) {
      const l = this.demoEnd - Date.now();
      if (l < -6000) this.stopDemo(); else return l;
    }
    return this.clock.remaining(this.cfg.time);
  }

  startDemo(seconds = 65) {
    this.demoEnd = Date.now() + seconds * 1000;
    this.stage.force = null;
    document.querySelectorAll('#phaseSeg button').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.v === 'live')));
    this.phase = 'live';
    $('demoBar').hidden = false;
    unlockAudio();
  }

  stopDemo() {
    this.demoEnd = null;
    $('demoBar').hidden = true;
    this.stage.update(this.clock.remaining(this.cfg.time), true);
  }

  // ---------------------------------------------------------------- setup walk-through
  startWizard() {
    this.wiz = 0;
    this.wizSteps = ['start', 'time', 'words'];
    document.querySelector('.panel').classList.add('wizard');
    this.showWizStep();
  }

  showWizStep() {
    const step = this.wizSteps[this.wiz];
    const titles = ['Pick a look', 'When does it end?', 'Your words'];
    $('wizStep').textContent = `Step ${this.wiz + 1} of ${this.wizSteps.length}`;
    $('wizTitle').textContent = titles[this.wiz];
    $('wizBack').hidden = this.wiz === 0;
    $('wizNext').textContent = this.wiz === this.wizSteps.length - 1 ? 'Done' : 'Next';
    this.setTab(step);
  }

  wizNext(delta = 1) {
    this.wiz += delta;
    if (this.wiz < 0) this.wiz = 0;
    if (this.wiz >= this.wizSteps.length) { this.endWizard(); return; }
    this.showWizStep();
  }

  endWizard() {
    this.wiz = null;
    document.querySelector('.panel').classList.remove('wizard');
    this.setTab('share');
    this.flashHint('All set. Copy your link to share it, or press Show it.');
  }

  // ---------------------------------------------------------------- state
  // `final` = the change is finished (mouse let go, field left), so it goes in undo history.
  commit(final = true, rerender = false) {
    // Clean the values but keep the same objects, so open controls stay linked.
    assignDeep(this.cfg, sanitize(this.cfg));
    this.stage.setConfig(this.cfg);
    this.clock.sync(this.cfg.time, false);
    this.markSelection();
    this.updatePreviewBar();
    if (final) this.pushHistory();
    this.saveDraft();
    if (rerender) this.renderPane();
    if (this.tab === 'slides') this.syncSlidePreview();
  }

  pushHistory() {
    const snap = JSON.stringify(this.cfg);
    if (snap === this.history[this.hIndex]) return;
    this.history = this.history.slice(0, this.hIndex + 1);
    this.history.push(snap);
    if (this.history.length > 80) this.history.shift();
    this.hIndex = this.history.length - 1;
    this.updateUndo();
  }

  undo() { if (this.hIndex > 0) { this.hIndex--; this.restore(); } }
  redo() { if (this.hIndex < this.history.length - 1) { this.hIndex++; this.restore(); } }
  restore() {
    this.cfg = sanitize(JSON.parse(this.history[this.hIndex]));
    if (this.sel !== 'timer' && !this.cfg.texts.some((t) => t.id === this.sel)) this.sel = 'timer';
    this.stage.setConfig(this.cfg);
    this.clock.sync(this.cfg.time, false);
    this.saveDraft();
    this.renderPane();
    this.syncSlidePreview();
    this.markSelection();
    this.updatePreviewBar();
    this.updateUndo();
  }
  updateUndo() {
    $('undoBtn').disabled = this.hIndex <= 0;
    $('redoBtn').disabled = this.hIndex >= this.history.length - 1;
  }

  saveDraft() {
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => {
      try { localStorage.setItem(DRAFT_KEY, JSON.stringify(this.cfg)); } catch { /* private mode: fine */ }
    }, 300);
  }

  // ---------------------------------------------------------------- chrome
  bindChrome() {
    $('undoBtn').onclick = () => this.undo();
    $('redoBtn').onclick = () => this.redo();
    $('copyBtn').onclick = () => this.copyLink('show');
    $('presentBtn').onclick = async () => { location.hash = 'show=' + await encodeConfig(this.cfg); };
    document.querySelectorAll('.tabs [role="tab"]').forEach((b) => {
      b.onclick = () => this.setTab(b.id.replace('tab-', ''));
      b.onkeydown = (e) => {
        const tabs = [...document.querySelectorAll('.tabs [role="tab"]')];
        const i = tabs.indexOf(b);
        const n = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length : -1;
        if (n >= 0) { tabs[n].focus(); tabs[n].click(); e.preventDefault(); }
      };
    });
    const segBtns = [...document.querySelectorAll('#phaseSeg button')];
    segBtns.forEach((b) => {
      b.onclick = () => {
        segBtns.forEach((x) => x.setAttribute('aria-checked', String(x === b)));
        this.phase = b.dataset.v;
        this.stage.force = this.phase === 'live' ? null : this.phase;
        this.stage.update(this.left(), true);
        if (this.phase === 'after' && this.sel === 'timer' && this.cfg.timer.hideAtEnd) this.flashHint('The numbers hide at zero. You can change that in Numbers.');
      };
    });
    $('prevPlay').onclick = () => {
      unlockAudio();
      if (this.clock.running) this.clock.pause(); else {
        if (this.clock.remaining(this.cfg.time) <= 0) this.clock.restart(this.cfg.time, false);
        this.clock.play();
      }
      this.updatePreviewBar();
    };
    $('prevReset').onclick = () => { this.clock.restart(this.cfg.time, false); this.updatePreviewBar(); };
    $('demoStop').onclick = () => this.stopDemo();
    $('setupBtn').onclick = () => this.startWizard();
    $('wizNext').onclick = () => this.wizNext(1);
    $('wizBack').onclick = () => this.wizNext(-1);
    $('wizSkip').onclick = () => this.endWizard();
    const prev = document.querySelector('.preview');
    const setCollapsed = (v) => {
      prev.classList.toggle('collapsed', v);
      $('collapseBtn').textContent = v ? 'Show preview' : 'Hide preview';
      $('collapseBtn').setAttribute('aria-expanded', String(!v));
      try { localStorage.setItem('kairos.previewCollapsed', v ? '1' : '0'); } catch { /* ignore */ }
    };
    $('collapseBtn').onclick = () => setCollapsed(!prev.classList.contains('collapsed'));
    $('miniBtn').onclick = (e) => { e.stopPropagation(); setCollapsed(true); };
    $('miniBtn').onpointerdown = (e) => e.stopPropagation();
    try { if (localStorage.getItem('kairos.previewCollapsed') === '1') setCollapsed(true); } catch { /* ignore */ }

    document.addEventListener('keydown', (e) => {
      if (document.getElementById('editor').hidden) return;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); }
      else if (mod && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); this.redo(); }
      else if (document.activeElement === this.stage.root && e.key.startsWith('Arrow')) {
        e.preventDefault();
        const step = e.shiftKey ? 5 : 0.5;
        const obj = this.selObj();
        if (e.key === 'ArrowLeft') obj.x -= step;
        if (e.key === 'ArrowRight') obj.x += step;
        if (e.key === 'ArrowUp') obj.y -= step;
        if (e.key === 'ArrowDown') obj.y += step;
        this.commit(true, false);
        this.syncPositionInputs();
      } else if (document.activeElement === this.stage.root && (e.key === 'Delete' || e.key === 'Backspace') && this.sel !== 'timer') {
        e.preventDefault();
        this.removeText(this.sel);
      }
    });
    document.addEventListener('pointerdown', () => unlockAudio(), { once: true });
  }

  setTab(name) {
    this.tab = name;
    if (name === 'words' && this.sel === 'timer' && this.cfg.texts.length) { this.sel = this.cfg.texts[0].id; this.markSelection(); }
    document.querySelectorAll('.tabs [role="tab"]').forEach((b) => b.setAttribute('aria-selected', String(b.id === 'tab-' + name)));
    document.querySelectorAll('.pane').forEach((p) => { p.hidden = p.id !== 'pane-' + name; });
    this.syncSlidePreview();
    this.renderPane();
    document.querySelector('.panes').scrollTop = 0; const pnl = document.querySelector('.panel'); if (pnl) pnl.scrollTop = 0;
  }

  // While the Slides tab is open, the preview shows the slide being edited.
  syncSlidePreview() {
    const sl = this.cfg.slides;
    const on = this.tab === 'slides' && sl.on && sl.list.length > 0;
    this.slideSel = Math.min(this.slideSel || 0, Math.max(0, sl.list.length - 1));
    this.stage.slidePreview = on ? this.slideSel : null;
    // On Words and Numbers, show the countdown screen you are changing.
    this.stage.slidesOff = this.tab === 'words' || this.tab === 'timer';
    if (on && this.stage.force) {
      this.stage.force = null;
      this.phase = 'live';
      document.querySelectorAll('#phaseSeg button').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.v === 'live')));
    }
    this.stage.annIdx = -1;
    this.stage.update(this.left(), true);
  }

  selObj() { return this.sel === 'timer' ? this.cfg.timer : this.cfg.texts.find((t) => t.id === this.sel) || this.cfg.timer; }

  select(id, openTab = true) {
    this.sel = id;
    this.markSelection();
    if (openTab) {
      const want = id === 'timer' ? 'timer' : 'words';
      if (this.tab !== want) this.setTab(want); else this.renderPane();
    }
  }

  markSelection() {
    this.stage.root.querySelectorAll('.layer').forEach((e) => e.classList.toggle('sel', e.dataset.id === this.sel));
  }

  updatePreviewBar() {
    const t = this.cfg.time;
    const note = $('previewNote');
    const fmtTime = (ms, opts) => new Intl.DateTimeFormat(undefined, { ...opts }).format(new Date(ms));
    if (t.mode === 'date') {
      note.textContent = 'Counting to ' + fmtTime(t.at, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + '.';
    } else if (t.mode === 'weekly') {
      const next = weeklyTarget(t);
      note.textContent = `Every ${WEEKDAYS[t.wd]}. Next one: ${new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: t.tz, timeZoneName: 'short' }).format(new Date(next))}.`;
    } else {
      const mm = Math.floor(t.dur / 60), ss = t.dur % 60;
      note.textContent = `A ${mm}:${String(ss).padStart(2, '0')} timer. ${t.start === 'click' ? 'On the big screen it waits for you to press Start.' : 'On the big screen it starts as soon as it opens.'}`;
    }
    $('durControls').hidden = t.mode !== 'duration';
    $('prevPlay').textContent = this.clock.running ? 'Pause' : 'Start';
  }

  flashHint(text) { window.dispatchEvent(new CustomEvent('kairos:toast', { detail: { text } })); }

  async copyLink(kind) {
    const code = await encodeConfig(this.cfg);
    const url = location.origin + location.pathname + '#' + kind + '=' + code;
    try {
      await navigator.clipboard.writeText(url);
      this.flashHint(kind === 'show' ? 'Link copied. Anyone who opens it sees your countdown.' : 'Edit link copied.');
    } catch {
      this.setTab('share');
      this.flashHint('Copy the link from the box below.');
    }
    return url;
  }

  // ---------------------------------------------------------------- drag on preview
  bindDrag() {
    const root = this.stage.root;
    const gv = document.querySelector('.guide.v'), gh = document.querySelector('.guide.h');
    let drag = null;
    root.addEventListener('pointerdown', (e) => {
      const pic = e.target.closest('.ann-free-pic');
      const slide = this.tab === 'slides' && this.cfg.slides.list[this.slideSel];
      if (pic && slide && slide.pics && slide.pics[pic.dataset.i]) {
        e.preventDefault();
        const q = slide.pics[pic.dataset.i];
        drag = { pic: q, rect: root.getBoundingClientRect(), sx: e.clientX, sy: e.clientY, ox: q.x, oy: q.y, moved: false, el: pic };
        pic.setPointerCapture(e.pointerId);
        pic.classList.add('dragging');
        return;
      }
      const layer = e.target.closest('.layer');
      if (!layer || layer.classList.contains('hidden')) return;
      e.preventDefault();
      const id = layer.dataset.id;
      this.select(id);
      const rect = root.getBoundingClientRect();
      const obj = this.selObj();
      drag = { id, rect, sx: e.clientX, sy: e.clientY, ox: obj.x, oy: obj.y, moved: false, el: layer };
      layer.setPointerCapture(e.pointerId);
      layer.classList.add('dragging');
    });
    root.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = (e.clientX - drag.sx) / drag.rect.width * 100;
      const dy = (e.clientY - drag.sy) / drag.rect.height * 100;
      if (!drag.moved && Math.hypot(dx, dy) < 0.4) return;
      drag.moved = true;
      if (drag.pic) {
        const q = drag.pic;
        q.x = Math.round(Math.max(0, Math.min(100, drag.ox + dx)) * 10) / 10;
        q.y = Math.round(Math.max(0, Math.min(100, drag.oy + dy)) * 10) / 10;
        this.stage.placeFree(drag.el, q);
        return;
      }
      const obj = this.selObj();
      let x = drag.ox + dx, y = drag.oy + dy;
      const snapX = obj.align === 'left' || obj.align === 'right' ? false : Math.abs(x - 50) < 1.6;
      const snapY = Math.abs(y - 50) < 1.6;
      if (snapX) x = 50;
      if (snapY) y = 50;
      gv.classList.toggle('on', snapX);
      gh.classList.toggle('on', snapY);
      obj.x = Math.round(Math.max(-5, Math.min(105, x)) * 10) / 10;
      obj.y = Math.round(Math.max(-5, Math.min(105, y)) * 10) / 10;
      this.commit(false, false);
      this.syncPositionInputs();
    });
    const end = () => {
      if (!drag) return;
      drag.el.classList.remove('dragging');
      if (drag.moved) this.commit(true, false);
      if (drag.pic) { drag = null; return; }
      gv.classList.remove('on'); gh.classList.remove('on');
      drag = null;
    };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);
    root.addEventListener('dblclick', (e) => {
      const layer = e.target.closest('.layer.text');
      if (!layer) return;
      this.select(layer.dataset.id);
      setTimeout(() => document.querySelector('#pane-words textarea')?.focus(), 30);
    });
  }

  syncPositionInputs() {
    const pane = document.querySelector('.pane:not([hidden])');
    const obj = this.selObj();
    pane?.querySelectorAll('[data-pos]').forEach((input) => {
      const v = obj[input.dataset.pos];
      input.value = v;
      const out = input.parentElement.querySelector('output');
      if (out) out.textContent = Math.round(v) + '%';
    });
  }

  // ---------------------------------------------------------------- panes
  renderPane() {
    const pane = $('pane-' + this.tab);
    pane.textContent = '';
    const fn = { start: this.paneStart, time: this.paneTime, words: this.paneWords, slides: this.paneSlides, timer: this.paneTimer, bg: this.paneBg, share: this.paneShare }[this.tab];
    fn.call(this, pane);
    this.tuckAdvanced(pane);
  }

  // Keep each tab calm: the main choices show, the rest wait under "More options".
  tuckAdvanced(pane) {
    const ADV = {
      time: ['At zero', 'Page name'],
      words: ['Look', 'Position'],
      slides: ['Add a bunch at once', 'Look'],
      timer: ['Look', 'The last minute', 'Position'],
      bg: ['Feel', ...(this.cfg.bg.clear ? [] : ['Livestream overlay'])],
      share: ['Save a copy you can edit later', 'On the church screen', 'Good to know'],
    }[this.tab];
    if (!ADV) return;
    const groups = [...pane.children].filter((g) => g.classList.contains('group') && ADV.includes(g.querySelector(':scope > h3')?.textContent));
    if (!groups.length) return;
    this.moreOpen = this.moreOpen || {};
    const names = groups.map((g) => g.querySelector(':scope > h3').textContent.toLowerCase());
    const det = h('details', { class: 'more', open: !!this.moreOpen[this.tab] },
      h('summary', {}, h('span', { text: 'More options' }), h('small', { text: names.join(', ') })), ...groups);
    det.addEventListener('toggle', () => { this.moreOpen[this.tab] = det.open; });
    pane.append(det);
  }

  positionRows(obj) {
    const r1 = rangeRow('Left / right', { min: -5, max: 105, step: 0.5, get: () => obj.x, set: (v, f) => { obj.x = v; this.commit(f); }, fmt: (v) => Math.round(v) + '%' });
    const r2 = rangeRow('Up / down', { min: -5, max: 105, step: 0.5, get: () => obj.y, set: (v, f) => { obj.y = v; this.commit(f); }, fmt: (v) => Math.round(v) + '%' });
    r1.querySelector('input').dataset.pos = 'x';
    r2.querySelector('input').dataset.pos = 'y';
    const center = h('button', { class: 'btn small ghost', type: 'button', text: 'Center left to right', onclick: () => { obj.x = 50; if (obj.align) obj.align = 'center'; this.commit(true, true); } });
    return [r1, r2, h('div', { class: 'btn-row' }, center)];
  }

  readability(color) {
    const bg = this.cfg.bg;
    const dimmed = hexToRgb(bg.base).map((c) => Math.round(c * (1 - bg.dim / 100)));
    const baseHex = '#' + dimmed.map((c) => c.toString(16).padStart(2, '0')).join('');
    const brightest = [bg.c1, bg.c2, bg.c3].map((c) => hexToRgb(c).map((v, i) => Math.round(dimmed[i] + (v - dimmed[i]) * 0.35 * (bg.amount / 100) * (1 - bg.dim / 100))))
      .map((rgb) => '#' + rgb.map((c) => c.toString(16).padStart(2, '0')).join(''));
    const worst = Math.min(contrast(color, baseHex), ...brightest.map((b) => contrast(color, b)));
    return worst < 3 ? h('p', { class: 'warn', text: 'This color may be hard to read from the back of the room. Try a lighter color, or darken the background.' }) : null;
  }

  paneStart(pane) {
    const cards = h('div', { class: 'cards' });
    for (const tpl of TEMPLATES) {
      const pv = tpl.build();
      const cv = h('canvas', { width: 192, height: 108, 'aria-hidden': 'true' });
      const card = h('button', { class: 'card', type: 'button', 'aria-label': 'Start from ' + tpl.name },
        h('span', { class: 'thumb' }, cv, h('span', { class: 'tt', text: pv.texts[0]?.text || '12:00' })),
        h('span', { class: 'meta' }, h('b', { text: tpl.name })));
      card.onclick = () => {
        const prev = this.cfg;
        // Keep the announcement slides you already made.
        pv.slides = JSON.parse(JSON.stringify(prev.slides));
        this.cfg = pv;
        this.sel = 'timer';
        this.clock.reset();
        this.commit(true, true);
        if (this.wiz === 0) { this.wizNext(1); return; }
        this.flashHintUndo(`Started from “${tpl.name}”.`, prev);
      };
      cards.append(card);
      requestAnimationFrame(() => renderStill(cv, pv.bg, 5));
    }
    pane.append(
      group('Pick a starting point', 'Everything can be changed after you pick one. Your work saves on this device as you go.', cards),
      this.wiz != null ? null : group('How it works', null, h('ol', { class: 'steps' },
        h('li', { text: 'Set the time in Time.' }),
        h('li', { text: 'Change or add words in Words. Drag anything on the preview to move it.' }),
        h('li', { text: 'Pick an animation and colors in Background.' }),
        h('li', { text: 'Press Copy link and share it. Open it on the church screen and press F for full screen.' }),
      )),
    );
  }

  flashHintUndo(text, prevCfg) {
    window.dispatchEvent(new CustomEvent('kairos:toast', {
      detail: { text, action: 'Undo', onAction: () => { this.cfg = prevCfg; this.commit(true, true); } },
    }));
  }

  paneTime(pane) {
    const t = this.cfg.time;
    const mode = seg('Kind of countdown', {
      full: true,
      options: [{ value: 'weekly', label: 'Every week' }, { value: 'date', label: 'One date' }, { value: 'duration', label: 'Set length' }],
      get: () => t.mode,
      set: (v) => { t.mode = v; this.clock.reset(); this.commit(true, true); },
    });
    pane.append(group('What are you counting down to?', null, mode));

    if (t.mode === 'date') {
      const toLocal = (ms) => { const d = new Date(ms); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
      const input = h('input', { class: 'input', type: 'datetime-local', id: 'dtAt', value: toLocal(t.at) });
      input.addEventListener('change', () => {
        const ms = new Date(input.value).getTime();
        if (Number.isFinite(ms)) { t.at = ms; this.commit(true); }
      });
      const past = t.at < Date.now();
      pane.append(group('Date and time', 'Use your own time. People in other time zones will still see the right amount of time left.',
        row('Counts down to', input, 'dtAt'),
        past ? h('p', { class: 'warn', text: 'That time has already passed, so the countdown shows the zero screen.' }) : null));
    }

    if (t.mode === 'weekly') {
      const zones = (() => {
        let list = [];
        try { list = Intl.supportedValuesOf('timeZone'); } catch { list = []; }
        const common = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu'];
        const set = new Set([t.tz, localTimeZone(), ...common]);
        return [
          { group: 'Common', items: [...set].map((z) => ({ value: z, label: z.replace(/_/g, ' ') })) },
          ...(list.length ? [{ group: 'All', items: list.filter((z) => !set.has(z)).map((z) => ({ value: z, label: z.replace(/_/g, ' ') })) }] : []),
        ];
      })();
      const timeInput = h('input', { class: 'input', type: 'time', id: 'wkTime', value: t.tm, step: 60 });
      timeInput.addEventListener('change', () => { if (/^\d\d:\d\d$/.test(timeInput.value)) { t.tm = timeInput.value; this.commit(true); } });
      pane.append(group('Every week', 'Great for Sunday services or youth night. It resets for next week by itself.',
        selectRow('Day', { options: WEEKDAYS.map((d, i) => ({ value: String(i), label: d })), get: () => t.wd, set: (v) => { t.wd = Number(v); this.commit(true); } }),
        row('Time', timeInput, 'wkTime'),
        selectRow('Time zone', { options: zones, get: () => t.tz, set: (v) => { t.tz = v; this.commit(true); } }),
        rangeRow('Show zero screen for', { min: 0, max: 240, step: 5, get: () => t.hold, set: (v, f) => { t.hold = v; this.commit(f); }, fmt: (v) => v + 'm' }),
        h('p', { class: 'hint', text: 'After it hits zero, the zero screen stays up for this many minutes. Then it starts counting to next week.' }),
      ));
    }

    if (t.mode === 'duration') {
      const mm = h('input', { class: 'input', type: 'number', min: 0, max: 5999, id: 'durM', value: Math.floor(t.dur / 60), inputmode: 'numeric' });
      const ss = h('input', { class: 'input', type: 'number', min: 0, max: 59, id: 'durS', value: t.dur % 60, inputmode: 'numeric' });
      const upd = () => {
        const v = Math.max(1, Math.min(359999, (parseInt(mm.value, 10) || 0) * 60 + Math.min(59, parseInt(ss.value, 10) || 0)));
        t.dur = v; this.clock.reset(); this.commit(true);
      };
      mm.addEventListener('change', upd); ss.addEventListener('change', upd);
      const quick = h('div', { class: 'btn-row' }, ...[1, 3, 5, 10, 15, 30].map((m) => h('button', {
        class: 'btn small', type: 'button', text: m + ' min',
        onclick: () => { t.dur = m * 60; this.clock.reset(); this.commit(true, true); },
      })));
      pane.append(group('Set length', 'Counts down a set amount of time, like a 10 minute break or a 3 minute prayer time.',
        h('div', { class: 'pair' }, h('div', { class: 'row stack' }, h('label', { for: 'durM', text: 'Minutes' }), mm), h('div', { class: 'row stack' }, h('label', { for: 'durS', text: 'Seconds' }), ss)),
        quick,
        segRow('Starts', { options: [{ value: 'click', label: 'When I press Start' }, { value: 'open', label: 'Right away' }], get: () => t.start, set: (v) => { t.start = v; this.commit(true); } }),
      ));
    }

    const e = this.cfg.end;
    pane.append(group('At zero', 'Words set to "At zero" in Words show up here. Use the "At zero" button under the preview to see it.',
      switchRow('Hide the numbers at zero', { get: () => this.cfg.timer.hideAtEnd, set: (v) => { this.cfg.timer.hideAtEnd = v; this.commit(true); } }),
      switchRow('Play a soft chime at zero', { get: () => e.chime, set: (v) => { e.chime = v; this.commit(true, true); } }),
      e.chime ? rangeRow('Chime volume', { min: 0, max: 100, step: 5, get: () => e.volume, set: (v, f) => { e.volume = v; this.commit(f); }, fmt: (v) => v + '%' }) : null,
      e.chime ? h('div', { class: 'btn-row' }, h('button', { class: 'btn small', type: 'button', text: 'Play chime', onclick: () => playChime(e.volume / 100) })) : null,
      e.chime ? h('p', { class: 'hint', text: 'Browsers only allow sound after someone clicks the page once. On the big screen, click anywhere once after it opens.' }) : null,
    ));

    pane.append(group('Page name', 'Shows in the browser tab.', textRow('Name', { max: LIMITS.maxTitleLen, get: () => this.cfg.title, set: (v, f) => { this.cfg.title = v; this.commit(f); } })));
  }

  paneWords(pane) {
    const list = h('div', { class: 'layer-list' });
    const whenLabel = { always: 'Always', before: 'While counting', after: 'At zero' };
    for (const t of this.cfg.texts) {
      list.append(h('button', {
        class: 'layer-item', type: 'button', 'aria-current': String(this.sel === t.id),
        onclick: () => this.select(t.id),
      }, h('span', { class: 'nm', text: t.text || '(empty)' }), h('span', { class: 'when', text: whenLabel[t.show] })));
    }
    const add = h('button', {
      class: 'btn small', type: 'button', text: '+ Add words', disabled: this.cfg.texts.length >= LIMITS.maxTexts,
      onclick: () => {
        const n = defaultText({ text: 'New words', y: 20 + (this.cfg.texts.length % 5) * 14, show: this.phase === 'after' ? 'after' : 'before' });
        this.cfg.texts.push(n);
        this.sel = n.id;
        this.commit(true, true);
        setTimeout(() => { const ta = document.querySelector('#pane-words textarea'); ta?.focus(); ta?.select(); }, 30);
      },
    });
    pane.append(group('Your words', 'Click words in the list or on the preview to change them. Drag on the preview to move them.',
      this.cfg.texts.length ? list : h('div', { class: 'empty-state', text: 'No words yet, so only the numbers show. Add words any time.' }),
      h('div', { class: 'btn-row' }, add)));

    const t = this.cfg.texts.find((x) => x.id === this.sel);
    if (!t) {
      if (this.cfg.texts.length) pane.append(h('p', { class: 'hint', text: 'Pick words above to change them.' }));
      return;
    }
    pane.append(group('Edit these words', null,
      textRow('Words', { multiline: true, max: LIMITS.maxTextLen, get: () => t.text, set: (v, f) => { t.text = v; this.commit(f); if (f) this.renderPane(); } }),
      segRow('Show', {
        options: [{ value: 'before', label: 'While counting' }, { value: 'after', label: 'At zero' }, { value: 'always', label: 'Always' }],
        get: () => t.show, set: (v) => { t.show = v; this.commit(true, true); },
      }),
    ));
    pane.append(group('Look', null,
      selectRow('Font', { options: fontOptions, get: () => t.font, set: (v) => { t.font = v; this.commit(true, true); } }),
      selectRow('Thickness', { options: weightOptions(t.font), get: () => t.weight, set: (v) => { t.weight = Number(v); this.commit(true); } }),
      rangeRow('Size', { min: 1, max: 40, step: 0.5, get: () => t.size, set: (v, f) => { t.size = v; this.commit(f); } }),
      colorRow('Color', { get: () => t.color, set: (v, f) => { t.color = v; this.commit(f, f); } }),
      this.readability(t.color),
      segRow('Line up', { options: [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' }], get: () => t.align, set: (v) => { t.align = v; this.commit(true); } }),
      rangeRow('Letter spacing', { min: -5, max: 40, step: 1, get: () => t.spacing, set: (v, f) => { t.spacing = v; this.commit(f); } }),
      rangeRow('See-through', { min: 10, max: 100, step: 5, get: () => t.opacity, set: (v, f) => { t.opacity = v; this.commit(f); }, fmt: (v) => v + '%' }),
      switchRow('Italic', { get: () => t.italic, set: (v) => { t.italic = v; this.commit(true); } }),
      switchRow('All capital letters', { get: () => t.upper, set: (v) => { t.upper = v; this.commit(true); } }),
      switchRow('Soft shadow (easier to read)', { get: () => t.shadow, set: (v) => { t.shadow = v; this.commit(true); } }),
    ));
    pane.append(group('Position', 'Or drag it on the preview. With the preview selected, arrow keys nudge it.', ...this.positionRows(t)));
    pane.append(h('div', { class: 'btn-row' },
      h('button', { class: 'btn small', type: 'button', text: 'Duplicate', disabled: this.cfg.texts.length >= LIMITS.maxTexts, onclick: () => {
        const c = { ...t, id: undefined };
        const n = defaultText({ ...c, y: Math.min(100, t.y + 10) });
        this.cfg.texts.push(n); this.sel = n.id; this.commit(true, true);
      } }),
      h('button', { class: 'btn small ghost danger', type: 'button', text: 'Remove', onclick: () => this.removeText(t.id) }),
    ));
  }

  removeText(id) {
    const prev = JSON.parse(JSON.stringify(this.cfg));
    const t = this.cfg.texts.find((x) => x.id === id);
    this.cfg.texts = this.cfg.texts.filter((x) => x.id !== id);
    this.sel = this.cfg.texts[0]?.id || 'timer';
    this.commit(true, true);
    this.flashHintUndo(`Removed “${(t?.text || '').slice(0, 30)}”.`, sanitize(prev));
  }

  paneSlides(pane) {
    const sl = this.cfg.slides;
    pane.append(group('Announcement slides', 'Show your announcements on the screen before service starts.',
      switchRow('Show announcement slides', { get: () => sl.on, set: (v) => { sl.on = v; this.commit(true, true); } }),
    ));
    if (!sl.on) {
      pane.append(h('p', { class: 'hint', text: 'Turn this on to add announcements, like events, welcome words, or giving info.' }));
      return;
    }
    // How it plays folds up so a long list of slides is quick to reach. It stays the way you left it.
    const how = this.howItPlays();
    how.querySelector(':scope > h3')?.remove();
    const loop = (sl.clock ? sl.secs : 0) + sl.list.reduce((a, x) => a + (x.secs || sl.secs), 0);
    const loopTxt = loop >= 60 ? `${Math.floor(loop / 60)} min${loop % 60 ? ` ${loop % 60} sec` : ''}` : `${loop} sec`;
    let howOpen = false;
    try { howOpen = localStorage.getItem('jericho.howOpen') === '1'; } catch { /* fine */ }
    const howBox = h('details', { class: 'more how-more', open: howOpen },
      h('summary', {}, h('span', { text: 'How it plays' }),
        h('small', { text: `${sl.list.length} slide${sl.list.length === 1 ? '' : 's'}, ${sl.secs} sec each, around once in ${loopTxt}. Timing and small timer settings are in here.` })),
      how);
    howBox.addEventListener('toggle', () => { try { localStorage.setItem('jericho.howOpen', howBox.open ? '1' : '0'); } catch { /* fine */ } });
    pane.append(howBox);

    const list = h('div', { class: 'slide-list' });
    sortable(list, { items: '.slide-row, .slide-item', handle: '.slide-row, .slide-head', onMove: (from, to) => {
      const keep = sl.list[Math.min(this.slideSel || 0, sl.list.length - 1)];
      const [m] = sl.list.splice(from, 1);
      sl.list.splice(to, 0, m);
      this.slideSel = sl.list.indexOf(keep);
      this.commit(true, true);
      this.flashHint(`Moved to spot ${to + 1}.`);
    } });
    // Click the open slide's top bar (or Close) to fold it back into the list.
    const sel = Math.min(this.slideSel || 0, sl.list.length - 1);
    const cur = this.slideClosed ? -1 : sel;
    const close = () => { this.slideClosed = true; this.renderPane(); };
    const pick = (i) => {
      if (i === cur) { close(); return; }
      this.slideClosed = false;
      this.slideSel = i; this.renderPane(); this.syncSlidePreview(); this.replaySlide();
      setTimeout(() => { document.querySelector('.slide-item.on')?.scrollIntoView({ block: 'nearest' }); document.getElementById('slT')?.focus({ preventScroll: true }); }, 30);
    };
    sl.list.forEach((s, i) => {
      if (i !== cur) {
        // Closed slides are one tidy line. Click to open one.
        list.append(h('button', { class: 'slide-row' + (i === sel ? ' sel' : ''), type: 'button', 'aria-label': `Edit slide ${i + 1}: ${s.title || 'no big words'}`, title: i === sel ? 'Showing in the preview. Click to open it.' : undefined, onclick: () => pick(i) },
          h('span', { class: 'drag-grip', 'aria-hidden': 'true', title: 'Drag to move', text: '⠿' }), h('span', { class: 'slide-num', text: String(i + 1) }),
          h('span', { class: 'slide-txt' }, h('b', { text: s.title || (s.bg && s.bg.scene === 'photo' ? 'Picture slide' : '(no big words)') }), s.body ? h('small', { text: plainText(s.body) }) : null)));
        return;
      }
      migrateList(s);
      const title = h('textarea', { class: 'input', id: 'slT', rows: 2, maxlength: LIMITS.maxSlideTitle, placeholder: 'Big words (like Youth Night)' });
      title.value = s.title;
      const body = h('textarea', { class: 'input', id: 'slB', rows: 6, maxlength: LIMITS.maxSlideBody, placeholder: 'Details (like Friday at 7 PM in the youth room)' });
      body.value = s.body;
      const fitNote = h('p', { class: 'hint fit-note', 'aria-live': 'polite' });
      const noteFit = () => {
        const n = title.value.length + body.value.length;
        fitNote.textContent = n > 220 ? `${n.toLocaleString()} letters. Long words get smaller so the whole slide fits on the screen. Check the preview to make sure it's easy to read.` : '';
        fitNote.hidden = !fitNote.textContent;
      };
      noteFit();
      for (const [input, key] of [[title, 'title'], [body, 'body']]) {
        input.addEventListener('input', () => { s[key] = input.value; noteFit(); this.commit(false); });
        input.addEventListener('change', () => { s[key] = input.value; this.commit(true); });
      }
      const move = (d) => {
        const j = i + d;
        if (j < 0 || j >= sl.list.length) return;
        [sl.list[i], sl.list[j]] = [sl.list[j], sl.list[i]];
        this.slideSel = j;
        this.commit(true, true);
      };
      const remove = () => {
        const prev = sanitize(JSON.parse(JSON.stringify(this.cfg)));
        sl.list.splice(i, 1);
        this.slideSel = Math.max(0, i - 1);
        this.commit(true, true);
        this.flashHintUndo(`Removed slide ${i + 1}.`, prev);
      };
      // It stays open or closed until you click it yourself, even after you pick something inside it.
      const look = h('details', { class: 'more inner', open: this.slideLookOpen ?? !!(s.bg && s.bg.scene === 'photo') },
        h('summary', {}, h('span', { text: 'Background and animation' }), h('small', { text: s.bg ? 'This slide has its own background' : 'Same as the rest' })),
        this.slideLook(s));
      look.addEventListener('toggle', () => { this.slideLookOpen = look.open; });
      const pics = h('details', { class: 'more inner', open: this.slidePicsOpen ?? !!(s.pics && s.pics.length) },
        h('summary', {}, h('span', { text: 'Pictures you place anywhere' }), h('small', { text: s.pics && s.pics.length ? `${s.pics.length} on this slide` : 'None' })),
        this.slidePics(s));
      pics.addEventListener('toggle', () => { this.slidePicsOpen = pics.open; });
      list.append(h('div', { class: 'slide-item on' },
        h('div', { class: 'slide-head', title: 'Click to close this slide, or drag to move it', onclick: (e) => { if (!e.target.closest('.btn')) close(); } },
          h('span', { class: 'drag-grip', 'aria-hidden': 'true', title: 'Drag to move', text: '⠿' }), h('span', { class: 'slide-num', text: String(i + 1) }),
          h('b', { text: 'Slide ' + (i + 1) }),
          h('span', { class: 'spacer' }),
          h('button', { class: 'btn small ghost icon', type: 'button', 'aria-label': 'Move this slide up', title: 'Move up', disabled: i === 0, onclick: () => move(-1), text: '↑' }),
          h('button', { class: 'btn small ghost icon', type: 'button', 'aria-label': 'Move this slide down', title: 'Move down', disabled: i === sl.list.length - 1, onclick: () => move(1), text: '↓' }),
          h('button', { class: 'btn small ghost danger', type: 'button', text: 'Remove', onclick: remove }),
          h('button', { class: 'btn small ghost', type: 'button', text: 'Close', 'aria-label': 'Close this slide', onclick: close }),
        ),
        h('label', { for: 'slT', class: 'mini-lab', text: 'Big words' }), title,
        h('label', { for: 'slB', class: 'mini-lab', text: 'Details (optional)' }), richToolbar(body), body,
        h('p', { class: 'hint rt-hint', text: 'Select words and press B or I. Put your cursor on a line (or select a few) and press Bullet or Number. Lines without one stay plain.' }),
        fitNote, this.slideFormat(s),
        this.slideTime(s),
        pics,
        look,
      ));
    });
    const room = LIMITS.maxSlides - sl.list.length;
    const add = h('button', {
      class: 'btn small', type: 'button', text: '+ Add a slide', disabled: room <= 0,
      onclick: () => {
        sl.list.push({ title: '', body: '' });
        this.slideSel = sl.list.length - 1;
        this.slideClosed = false;
        this.commit(true, true);
        setTimeout(() => document.getElementById('slT')?.focus(), 30);
      },
    });
    const addPic = h('button', {
      class: 'btn small', type: 'button', text: '+ Add a picture slide', disabled: room <= 0,
      onclick: async () => {
        const id = await chooseFile('image/*,video/*');
        if (!id) return;
        const m = this.cfg.bg;
        sl.list.push({ title: '', body: '', bg: { scene: 'photo', palette: m.palette, base: m.base, c1: m.c1, c2: m.c2, c3: m.c3, media: id, fit: 'contain' } });
        this.slideClosed = false;
        this.slideSel = sl.list.length - 1;
        this.commit(true, true);
        this.syncSlidePreview();
      },
    });
    pane.append(group('Your slides', `${sl.list.length} of ${LIMITS.maxSlides} slides. Click one to change it and see it in the preview.`,
      sl.list.length ? list : h('div', { class: 'empty-state', text: 'No slides yet. Add one below, or paste a bunch at once.' }),
      h('div', { class: 'btn-row' }, add, addPic),
      h('p', { class: 'hint', text: 'Have a ready-made announcement graphic? Add a picture slide. The whole picture shows, and the timer stays at the bottom.' }),
      null));

    // Paste many slides at once: a blank line starts a new slide.
    const bulk = h('textarea', { class: 'input', id: 'slBulk', rows: 7, placeholder: 'Youth Night\nFriday at 7 PM in the youth room\n\nMen\'s Breakfast\nSaturday at 8 AM in the fellowship hall\n\nGive Online\nUse the church app or website' });
    const bulkBtn = h('button', { class: 'btn small primary', type: 'button', text: 'Add these slides', disabled: room <= 0 });
    bulkBtn.onclick = () => {
      const blocks = bulk.value.replace(/\r/g, '').split(/\n\s*\n/).map((b) => b.split('\n').map((x) => x.trim()).filter(Boolean)).filter((b) => b.length);
      if (!blocks.length) { this.flashHint('Type or paste some slides first.'); return; }
      const prev = sanitize(JSON.parse(JSON.stringify(this.cfg)));
      const take = blocks.slice(0, room);
      take.forEach((b) => sl.list.push({ title: b[0].slice(0, LIMITS.maxSlideTitle), body: b.slice(1).join('\n').slice(0, LIMITS.maxSlideBody) }));
      this.slideSel = sl.list.length - take.length;
      this.commit(true, true);
      const left = blocks.length - take.length;
      this.flashHintUndo(`Added ${take.length} slide${take.length === 1 ? '' : 's'}.${left ? ` ${left} didn't fit (the limit is ${LIMITS.maxSlides}).` : ''}`, prev);
    };
    pane.append(group('Add a bunch at once', 'Type or paste your announcements. Put the big words on the first line and details on the next lines. Leave a blank line between slides.',
      h('label', { for: 'slBulk', class: 'sr-only', text: 'Slides to add' }), bulk,
      h('div', { class: 'btn-row' }, bulkBtn,
        sl.list.length ? h('button', { class: 'btn small ghost danger', type: 'button', text: 'Remove all slides', onclick: () => {
          const prev = sanitize(JSON.parse(JSON.stringify(this.cfg)));
          sl.list = []; this.slideSel = 0; this.commit(true, true);
          this.flashHintUndo('Removed all slides.', prev);
        } }) : null)));

    pane.append(group('Look', null,
      selectRow('Font for big words', { options: fontOptions, get: () => sl.font, set: (v) => { sl.font = v; this.commit(true); } }),
      colorRow('Words color', { get: () => sl.color, set: (v, f) => { sl.color = v; this.commit(f, f); } }),
      this.readability(sl.color),
      selectRow('Slides come in', { options: ANIMS.map((a) => ({ value: a.id, label: a.name })), get: () => sl.anim, set: (v) => { sl.anim = v; this.commit(true, true); this.replaySlide(); } }),
    ));
  }

  // A plain picture of what happens on the screen, in order, with the settings right under it.
  howItPlays() {
    const sl = this.cfg.slides;
    const fmtMin = (v) => (v < 1 ? (v * 60) + ' seconds' : v === 1 ? '1 minute' : v + ' minutes');
    const fmtLen = (sec) => (sec >= 60 ? Math.floor(sec / 60) + ' min' + (sec % 60 ? ' ' + (sec % 60) + ' sec' : '') : sec + ' sec');
    const chips = h('div', { class: 'loop-strip', role: 'list', 'aria-label': 'The order your slides take turns' });
    const chip = (num, text, extra) => h('span', { class: 'loop-chip' + (extra ? ' ' + extra : ''), role: 'listitem' }, num ? h('b', { text: num }) : null, h('span', { text }));
    const arrow = () => h('span', { class: 'loop-arrow', 'aria-hidden': 'true', text: '→' });
    const items = [];
    if (sl.clock) items.push(chip('⏱', 'Big countdown', 'is-clock'));
    const short = (t) => (t.length > 28 ? t.slice(0, 27) + '…' : t);
    // With lots of slides, the loop shows just the numbers so it stays short.
    const many = sl.list.length > 6;
    sl.list.forEach((x, i) => {
      const name = x.title || (x.bg && x.bg.scene === 'photo' ? 'Picture' : 'Slide ' + (i + 1));
      const c = chip(String(i + 1), many ? (x.secs ? `${x.secs}s` : '') : short(name) + (x.secs ? ` · ${x.secs}s` : ''));
      c.title = name;
      items.push(c);
    });
    items.forEach((c, i) => { if (i) chips.append(arrow()); chips.append(c); });
    if (items.length > 1) chips.append(arrow(), chip('↻', 'starts over', 'is-again'));
    const steps = sl.list.length + (sl.clock ? 1 : 0);
    const own = sl.list.some((x) => x.secs);
    const loopSecs = (sl.clock ? sl.secs : 0) + sl.list.reduce((a, x) => a + (x.secs || sl.secs), 0);
    const t = this.cfg.time;
    const tooShort = t.mode === 'duration' && t.dur <= sl.until * 60;
    const step = (n, head, body, extra) => h('li', { class: 'play-step' },
      h('span', { class: 'play-num', 'aria-hidden': 'true', text: n }),
      h('div', {}, h('b', { text: head }), body ? h('p', { text: body }) : null, extra || null));
    return group('How it plays', 'What the screen shows, from start to finish:',
      h('ol', { class: 'play-steps' },
        step('1', `Until ${fmtMin(sl.until)} before start`,
          `These take turns, ${sl.secs} seconds each${own ? ' unless a slide has its own time' : ''}${steps > 1 ? ` (${fmtLen(loopSecs)} to go around once)` : ''}. Every announcement shows a small timer.`, chips),
        step('2', `The last ${fmtMin(sl.until)}`, 'Announcements stop. Only the big countdown shows.'),
        step('3', 'At zero', 'Service starts. To see what shows then, press At zero under the preview.')),
      tooShort ? h('p', { class: 'warn', text: 'Your timer is shorter than step 2, so the announcements will never show. Make the timer longer, or make step 2 shorter.' }) : null,
      h('h4', { class: 'sub-head', text: 'Change how it plays' }),
      rangeRow('Each slide shows for', { min: 3, max: 60, step: 1, get: () => sl.secs, set: (v, f) => { sl.secs = v; this.commit(f, f); }, fmt: (v) => v + ' sec' }),
      rangeRow('Big countdown only, for the last', { min: 0.5, max: 30, step: 0.5, get: () => sl.until, set: (v, f) => { sl.until = v; this.commit(f, f); }, fmt: (v) => (v < 1 ? (v * 60) + ' sec' : v + ' min') }),
      switchRow('Big countdown takes a turn with the announcements', { get: () => sl.clock, set: (v) => { sl.clock = v; this.commit(true, true); } }),
      segRow('Small timer on announcements', { options: [{ value: 'bottom', label: 'Bottom' }, { value: 'right', label: 'Corner' }, { value: 'top', label: 'Top' }], get: () => sl.bar, set: (v) => { sl.bar = v; this.commit(true); } }),
      textRow('Words before the small timer', { max: LIMITS.maxLabelLen * 2, get: () => sl.label, set: (v, f) => { sl.label = v; this.commit(f); } }),
    );
  }

  // Make the details easier to read: a list, a font, a size, and bold.
  slideFormat(s) {
    const set = (k) => (v) => { s[k] = v; this.commit(true, k === 'list'); this.replaySlide(); };
    return h('div', { class: 'slide-fmt', role: 'group', 'aria-label': 'How the details look' },
      selectRow('Font', { options: [{ group: 'Default', items: [{ value: '', label: 'Easy to read (default)' }] }, ...fontOptions], get: () => s.bfont || '', set: set('bfont') }),
      segRow('Size', { options: [{ value: 's', label: 'Smaller' }, { value: 'm', label: 'Normal' }, { value: 'l', label: 'Bigger' }], get: () => s.bsize || 'm', set: set('bsize') }),
      switchRow('All details bold', { get: () => !!s.bbold, set: set('bbold') }));
  }

  // Pictures that sit anywhere on the slide. Drag them on the preview to move them.
  slidePics(s) {
    if (!Array.isArray(s.pics)) s.pics = [];
    const box = h('div', { class: 'free-pics' });
    s.pics.forEach((q, i) => {
      const thumb = h('span', { class: 'thumb' });
      mediaUrl(q.id).then((u) => { if (u) thumb.append(h('img', { src: u, alt: '' })); });
      box.append(h('div', { class: 'free-pic-row' }, thumb,
        rangeRow('Size', { min: 5, max: 90, step: 1, get: () => q.w, set: (v, f) => { q.w = v; this.commit(f); }, fmt: (v) => v + '% wide' }),
        h('button', { class: 'btn small ghost danger', type: 'button', text: 'Remove', 'aria-label': `Remove picture ${i + 1}`, onclick: () => { s.pics.splice(i, 1); this.commit(true, true); } })));
    });
    const room = LIMITS.maxSlidePics - s.pics.length;
    let picker = null;
    const add = h('button', { class: 'btn small', type: 'button', text: '+ Add a picture', disabled: room <= 0, onclick: () => {
      if (picker) { picker.remove(); picker = null; return; }
      picker = mediaPicker({ kinds: ['image'], insert: true, get: () => '', set: (id) => {
        if (!id) return;
        // New pictures start in the top right, away from the words. Drag them where you want.
        s.pics.push({ id, x: 80, y: 24, w: 22 });
        this.slidePicsOpen = true;
        this.commit(true, true);
      } });
      add.after(picker);
    } });
    box.append(h('div', { class: 'btn-row' }, add),
      h('p', { class: 'hint', text: s.pics.length
        ? 'Drag a picture on the preview to put it where you want. It stays in the same spot on any screen size.'
        : `Add up to ${LIMITS.maxSlidePics} pictures. Then drag them on the preview to place them. To put a picture between lines of text instead, use the Picture button above Details.` }));
    return box;
  }

  // How long one slide stays up. Off means it uses the main time.
  slideTime(s) {
    const sl = this.cfg.slides;
    const own = !!s.secs;
    const sw = switchRow('Give this slide its own time', { get: () => !!s.secs, set: (v) => { s.secs = v ? Math.max(2, Math.min(60, sl.secs <= 5 ? 10 : 5)) : 0; this.commit(true, true); } });
    const kids = [sw];
    if (own) kids.push(rangeRow('Show this slide for', { min: 2, max: 60, step: 1, get: () => s.secs, set: (v, f) => { s.secs = v; this.commit(f, f); }, fmt: (v) => v + ' sec' }));
    else kids.push(h('p', { class: 'hint', text: `Shows for ${sl.secs} seconds, like the rest.` }));
    return h('div', { class: 'slide-time' }, ...kids);
  }

  // Background and animation for one announcement slide.
  slideLook(s) {
    const sl = this.cfg.slides;
    const main = this.cfg.bg;
    const animName = (id) => ANIMS.find((a) => a.id === id)?.name || id;
    const bgSel = selectRow('Background', {
      options: sceneGroups([{ group: 'Same as the rest', items: [{ value: '', label: 'Main background' }] }]),
      get: () => (s.bg ? s.bg.scene : ''),
      set: (v) => {
        if (!v) s.bg = null;
        else s.bg = { scene: v, palette: (s.bg || main).palette, base: (s.bg || main).base, c1: (s.bg || main).c1, c2: (s.bg || main).c2, c3: (s.bg || main).c3, media: (s.bg || main).media || '' };
        this.commit(true, true);
      },
    });
    const colors = s.bg ? selectRow('Colors', {
      options: PALETTES.map((p) => ({ value: p.id, label: p.name })).concat(s.bg.palette === 'custom' ? [{ value: 'custom', label: 'Custom' }] : []),
      get: () => s.bg.palette,
      set: (v) => { const p = PALETTES.find((x) => x.id === v); if (p) Object.assign(s.bg, { palette: p.id, base: p.base, c1: p.c1, c2: p.c2, c3: p.c3 }); this.commit(true, true); },
    }) : null;
    const anim = selectRow('Comes in', {
      options: [{ value: '', label: `Like the rest (${animName(sl.anim)})` }, ...ANIMS.map((a) => ({ value: a.id, label: a.name }))],
      get: () => s.anim || '',
      set: (v) => { s.anim = v; this.commit(true, true); this.replaySlide(); },
    });
    const allBg = h('button', { class: 'btn small', type: 'button', text: 'Use this background on all slides', onclick: () => {
      const prev = sanitize(JSON.parse(JSON.stringify(this.cfg)));
      sl.list.forEach((x) => { x.bg = s.bg ? { ...s.bg } : null; });
      this.commit(true, true);
      this.flashHintUndo('All slides now use this background.', prev);
    } });
    const allAnim = h('button', { class: 'btn small', type: 'button', text: 'Use this animation on all slides', onclick: () => {
      const prev = sanitize(JSON.parse(JSON.stringify(this.cfg)));
      if (s.anim) sl.anim = s.anim;
      sl.list.forEach((x) => { x.anim = ''; });
      this.commit(true, true);
      this.flashHintUndo('All slides now come in the same way.', prev);
    } });
    const pick = s.bg && s.bg.scene === 'photo'
      ? h('div', {},
        mediaPicker({ get: () => s.bg.media, set: (id) => { s.bg.media = id; this.commit(true); } }),
        switchRow('Show the whole picture (no cropping)', { get: () => s.bg.fit === 'contain', set: (v) => { s.bg.fit = v ? 'contain' : 'cover'; this.commit(true, true); } }))
      : null;
    return h('div', { class: 'slide-look' }, bgSel, pick, pick ? null : colors, anim, h('div', { class: 'btn-row' }, allBg, allAnim));
  }

  // Show the open slide coming in again, so you can see its animation.
  replaySlide() {
    const st = this.stage;
    if (st.slidePreview == null) return;
    const keep = st.slidePreview;
    st.annIdx = -2; // forces the "change slide" path with animation
    st.slidePreview = keep;
    st.update(this.left(), true);
  }

  paneTimer(pane) {
    const tm = this.cfg.timer;
    pane.append(group('Numbers', null,
      switchRow('Show the numbers', { get: () => tm.show, set: (v) => { tm.show = v; this.commit(true, true); } }),
    ));
    if (!tm.show) { pane.append(h('p', { class: 'hint', text: 'The numbers are hidden. Only your words and background will show.' })); return; }
    pane.append(group('Style', null,
      seg('Style', {
        full: true,
        options: [{ value: 'clock', label: '4:59' }, { value: 'labels', label: 'With labels' }, { value: 'tiles', label: 'Tiles' }],
        get: () => tm.style,
        set: (v) => { tm.style = v; if (v !== 'clock') tm.labels = true; this.commit(true, true); },
      }),
      selectRow('Show', {
        options: [
          { value: 'auto', label: 'Only what is needed' },
          { value: 'dhms', label: 'Days, hours, minutes, seconds' },
          { value: 'hms', label: 'Hours, minutes, seconds' },
          { value: 'ms', label: 'Minutes and seconds' },
        ],
        get: () => tm.units, set: (v) => { tm.units = v; this.commit(true); },
      }),
      switchRow('Labels under the numbers', { get: () => tm.labels, set: (v) => { tm.labels = v; this.commit(true, true); } }),
      tm.labels ? h('div', { class: 'pair' },
        textRow('Days', { max: LIMITS.maxLabelLen, get: () => tm.lbl.d, set: (v, f) => { tm.lbl.d = v; this.commit(f); } }),
        textRow('Hours', { max: LIMITS.maxLabelLen, get: () => tm.lbl.h, set: (v, f) => { tm.lbl.h = v; this.commit(f); } }),
        textRow('Minutes', { max: LIMITS.maxLabelLen, get: () => tm.lbl.m, set: (v, f) => { tm.lbl.m = v; this.commit(f); } }),
        textRow('Seconds', { max: LIMITS.maxLabelLen, get: () => tm.lbl.s, set: (v, f) => { tm.lbl.s = v; this.commit(f); } }),
      ) : null,
      selectRow('When numbers change', {
        options: [{ value: 'slide', label: 'Slide down' }, { value: 'rise', label: 'Rise up' }, { value: 'fade', label: 'Fade' }, { value: 'none', label: 'No motion' }],
        get: () => tm.motion, set: (v) => { tm.motion = v; this.commit(true); },
      }),
      switchRow('Gentle pulse in the last 10 seconds', { get: () => tm.pulse, set: (v) => { tm.pulse = v; this.commit(true); } }),
    ));
    pane.append(group('Look', null,
      selectRow('Font', { options: fontOptions, get: () => tm.font, set: (v) => { tm.font = v; this.commit(true, true); } }),
      selectRow('Thickness', { options: weightOptions(tm.font), get: () => tm.weight, set: (v) => { tm.weight = Number(v); this.commit(true); } }),
      rangeRow('Size', { min: 4, max: 60, step: 0.5, get: () => tm.size, set: (v, f) => { tm.size = v; this.commit(f); } }),
      colorRow('Color', { get: () => tm.color, set: (v, f) => { tm.color = v; this.commit(f, f); } }),
      this.readability(tm.color),
      rangeRow('Glow', { min: 0, max: 100, step: 5, get: () => tm.glow, set: (v, f) => { tm.glow = v; this.commit(f); }, fmt: (v) => v + '%' }),
      tm.style === 'tiles' ? colorRow('Tile color', { get: () => tm.tile, set: (v, f) => { tm.tile = v; this.commit(f); } }) : null,
    ));
    pane.append(group('The last minute', 'Make the end of the countdown feel like an event.',
      selectRow('Each second', {
        options: [
          { value: 'fly', label: 'Numbers fly off and back on' },
          { value: 'zoom', label: 'Numbers zoom past you' },
          { value: 'flip', label: 'Numbers flip over' },
          { value: 'none', label: 'Normal' },
        ],
        get: () => tm.finale, set: (v) => { tm.finale = v; this.commit(true); },
      }),
      switchRow('Giant numbers for the last 10 seconds', { get: () => tm.big10, set: (v) => { tm.big10 = v; this.commit(true); } }),
      switchRow('Background builds up to zero', { get: () => this.cfg.bg.build, set: (v) => { this.cfg.bg.build = v; this.commit(true); } }),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn small primary', type: 'button', text: 'Watch the last minute', onclick: () => this.startDemo(65) })),
      h('p', { class: 'hint', text: 'Plays the final minute in the preview so you can see it. Your real time is not changed.' }),
    ));
    pane.append(group('Position', 'Or drag the numbers on the preview.', ...this.positionRows(tm)));
  }

  paneBg(pane) {
    const bg = this.cfg.bg;
    const cards = h('div', { class: 'cards' });
    const epicCards = h('div', { class: 'cards' });
    const stillCards = h('div', { class: 'cards' });
    for (const s of SCENE_LIST) {
      if (s.feel === 'Yours') continue;
      const cv = h('canvas', { width: 192, height: 108, 'aria-hidden': 'true' });
      const card = h('button', { class: 'card', type: 'button', 'aria-pressed': String(bg.scene === s.id), 'aria-label': `${s.name}, ${s.feel}` },
        h('span', { class: 'thumb' }, cv),
        h('span', { class: 'meta' }, h('b', { text: s.name }), h('small', { text: s.feel })));
      card.onclick = () => { bg.scene = s.id; this.commit(true, true); };
      (s.feel === 'Epic' ? epicCards : s.feel === 'Still' ? stillCards : cards).append(card);
      requestAnimationFrame(() => renderStill(cv, { ...bg, scene: s.id }, 5));
    }
    pane.append(group('Livestream overlay', null,
      switchRow('See-through background', { get: () => bg.clear, set: (v) => { bg.clear = v; this.commit(true, true); } }),
      h('p', { class: 'hint', text: bg.clear
        ? 'Only your words and numbers show, so you can lay them over your own video. In OBS, add your link as a Browser Source. The checkerboard in the preview means see-through.'
        : 'Turn this on to put the countdown on top of your own video in OBS or other streaming tools.' }),
    ));
    if (bg.clear) return;
    const mine = mediaPicker({ get: () => (bg.scene === 'photo' ? bg.media : ''), set: (id) => {
      bg.media = id;
      if (id) bg.scene = 'photo';
      else if (bg.scene === 'photo') bg.scene = 'none';
      this.commit(true, true);
    } });
    pane.append(
      group('Your own picture or video', bg.scene === 'photo' ? 'Showing your own background. Pick another below to change it.' : 'Use a photo, graphic, or motion video from your computer.', mine),
      group('Epic', 'Big and bold. Made to grab the room and look great on a livestream.', epicCards),
      group('Calm and classic', 'Softer motion that sits quietly behind your words.', cards),
      group('Still', 'No motion at all. Easiest to read, and easy on older computers.', stillCards),
    );

    const sw = h('div', { class: 'swatches' });
    for (const p of PALETTES) {
      const b = h('button', {
        class: 'swatch', type: 'button', 'aria-pressed': String(bg.palette === p.id), 'aria-label': p.name + ' colors',
        style: { background: `conic-gradient(from 200deg, ${p.c1}, ${p.c2}, ${p.c3}, ${p.c1})`, boxShadow: `inset 0 0 0 9px ${p.base}` },
        onclick: () => { Object.assign(bg, { palette: p.id, base: p.base, c1: p.c1, c2: p.c2, c3: p.c3 }); this.commit(true, true); },
      });
      sw.append(h('div', { class: 'swatch-wrap' }, b, h('span', { text: p.name })));
    }
    const custom = (k, label) => colorRow(label, { get: () => bg[k], set: (v, f) => { bg[k] = v; bg.palette = 'custom'; this.commit(f, f); } });
    pane.append(group('Colors', 'Pick a set, or choose your own below.', sw,
      custom('base', 'Background'), custom('c1', 'Color 1'), custom('c2', 'Color 2'), custom('c3', 'Color 3')));

    pane.append(group('Feel', null,
      rangeRow('Speed', { min: 0.2, max: 3, step: 0.1, get: () => bg.speed, set: (v, f) => { bg.speed = v; this.commit(f); }, fmt: (v) => v.toFixed(1) + 'x' }),
      rangeRow('Amount', { min: 0, max: 100, step: 5, get: () => bg.amount, set: (v, f) => { bg.amount = v; this.commit(f, f); }, fmt: (v) => v + '%' }),
      rangeRow('Darken', { min: 0, max: 85, step: 5, get: () => bg.dim, set: (v, f) => { bg.dim = v; this.commit(f, f); }, fmt: (v) => v + '%' }),
      h('p', { class: 'hint', text: 'Darken makes words easier to read on bright projectors and livestreams.' }),
      switchRow('Build up to zero', { get: () => bg.build, set: (v) => { bg.build = v; this.commit(true); } }),
      h('p', { class: 'hint', text: 'In the last minute the animation speeds up and brightens, then a soft burst of light fills the screen at zero.' }),
    ));
  }

  async paneShare(pane) {
    const box = h('input', { class: 'input', type: 'text', readonly: true, 'aria-label': 'Countdown link', value: 'Making your link…' });
    const editBox = h('input', { class: 'input', type: 'text', readonly: true, 'aria-label': 'Edit link', value: '' });
    const qrBox = h('div', { class: 'qr' }, h('span', { class: 'hint', text: 'Making the code…' }));
    const saveQr = h('button', { class: 'btn small', type: 'button', text: 'Save QR image', disabled: true });
    pane.append(
      group('Share your countdown', 'This link holds all of your settings. Anyone who opens it sees the countdown, and it keeps working as long as this site is up.',
        h('div', { class: 'linkbox' }, box, h('button', { class: 'btn primary small', type: 'button', text: 'Copy', onclick: () => this.copyLink('show') })),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn small', type: 'button', text: 'Open it now', onclick: async () => { location.hash = 'show=' + await encodeConfig(this.cfg); } }),
        )),
      group('Open it on another screen', 'Scan this with a phone camera, or show it to the person running the church screen.',
        h('div', { class: 'qr-wrap' }, qrBox),
        h('div', { class: 'btn-row' }, saveQr)),
      group('Save a copy you can edit later', 'Bookmark this link, or keep it in your notes. It opens this editor with everything set up.',
        h('div', { class: 'linkbox' }, editBox, h('button', { class: 'btn small', type: 'button', text: 'Copy', onclick: () => this.copyLink('edit') }))),
      group('On the church screen', null, h('ol', { class: 'steps' },
        h('li', { text: 'Open the link in Chrome, Edge, Safari, or Firefox.' }),
        h('li', { text: 'Press F (or the Full screen button) to fill the screen.' }),
        h('li', { text: 'Move the mouse to see the buttons again. Press Esc to leave full screen.' }),
        h('li', { text: 'For "Set length" timers, press the space bar to start or pause and R to restart.' }),
      )),
      group('Good to know', null, h('ul', { class: 'steps' },
        h('li', { text: 'Changing the countdown makes a new link. Old links keep showing the old version.' }),
        h('li', { text: 'Nothing is uploaded. The settings ride inside the link itself.' }),
      )),
    );
    const code = await encodeConfig(this.cfg);
    const base = location.origin + location.pathname;
    box.value = base + '#show=' + code;
    editBox.value = base + '#edit=' + code;
    const cv = drawQr(box.value);
    qrBox.replaceChildren(cv || h('p', { class: 'warn', text: 'This link is too long for a QR code. Try shorter slides or fewer words.' }));
    if (cv) {
      cv.setAttribute('role', 'img');
      cv.setAttribute('aria-label', 'QR code for your countdown link');
      saveQr.disabled = false;
      saveQr.onclick = () => {
        const a = h('a', { href: cv.toDataURL('image/png'), download: (this.cfg.title || 'countdown').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) + '-qr.png' });
        document.body.append(a); a.click(); a.remove();
      };
    }
    box.onfocus = () => box.select();
    editBox.onfocus = () => editBox.select();
  }
}

// Draws a QR code for `text` on a canvas. Returns null if it won't fit.
function drawQr(text) {
  try {
    const qr = qrcode(0, 'L');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const quiet = 4;
    const cell = Math.max(3, Math.floor(640 / (n + quiet * 2)));
    const size = (n + quiet * 2) * cell;
    const cv = h('canvas', { width: size, height: size, class: 'qr-canvas' });
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#0b1026';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
    return cv;
  } catch { return null; }
}

export { APP_VERSION };
