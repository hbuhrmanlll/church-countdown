// Worship mode control screen: the service plan on the left, the slides in
// the middle, and what the projector shows on the right.
import { h, selectRow } from './ui.js';
import { FONTS, PALETTES, ANIMS } from './config.js';
import { sceneGroups } from './editor.js';
import { CHANNEL, PLAN_LIMITS, LiveView, slidesFor, loadPlan, savePlan, cleanPlan, itemId, lookFor } from './live.js';

const toast = (text, action, onAction) => window.dispatchEvent(new CustomEvent('kairos:toast', { detail: { text, action, onAction } }));

const fontOptions = Object.entries(FONTS).filter(([k]) => k !== 'greatvibes').map(([k, f]) => ({ value: k, label: f.name }));

export class Presenter {
  constructor(root) {
    this.root = root;
    this.plan = loadPlan();
    this.sel = this.plan.items[0]?.id || null;
    this.live = { itemId: null, idx: -1 };
    this.black = false;
    this.clear = false;
    this.editing = null;
    this.chan = 'BroadcastChannel' in window ? new BroadcastChannel(CHANNEL) : null;
    if (this.chan) this.chan.onmessage = (e) => { if (e.data && e.data.type === 'hello') this.send(); };
    this.build();
    this.keys = (e) => this.onKey(e);
    document.addEventListener('keydown', this.keys);
  }

  // ---------------------------------------------------------------- state
  item(id = this.sel) { return this.plan.items.find((x) => x.id === id) || null; }
  liveSlides() { return slidesFor(this.item(this.live.itemId)); }
  liveText() { const s = this.liveSlides()[this.live.idx]; return s ? s.text : ''; }

  state() { return { type: 'state', text: this.liveText(), black: this.black, clear: this.clear, look: lookFor(this.plan, this.item(this.live.itemId)) }; }

  send() {
    const st = this.state();
    try { this.chan?.postMessage(st); } catch { /* window closed */ }
    this.liveView.setLook(st.look);
    this.liveView.show(st);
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
        h('a', { class: 'brand', href: './', 'aria-label': 'Back to the countdown maker' },
          h('img', { src: 'assets/icon.svg', alt: '', width: 28, height: 28 }), h('span', { text: 'Kairos' }), h('span', { class: 'brand-sub', text: 'Worship' })),
        h('div', { class: 'top-actions' },
          h('a', { class: 'btn ghost', href: './', text: 'Countdown maker' }),
          h('button', { class: 'btn primary', type: 'button', onclick: () => this.openOutput() }, svgIcon('screen'), h('span', { text: 'Open projector screen' })),
        )),
      h('main', { class: 'pr-work' },
        h('section', { class: 'pr-col pr-plan', 'aria-label': 'Service plan' },
          h('div', { class: 'col-head' }, h('h2', { text: 'Service plan' })),
          this.planList,
          h('div', { class: 'pl-add' },
            h('button', { class: 'btn small', type: 'button', text: '+ Song', onclick: () => this.addItem('song') }),
            h('button', { class: 'btn small', type: 'button', text: '+ Words', onclick: () => this.addItem('text') }),
          ),
          h('div', { class: 'pl-foot' },
            h('button', { class: 'btn small ghost', type: 'button', text: 'Save backup file', onclick: () => this.exportPlan() }),
            h('button', { class: 'btn small ghost', type: 'button', text: 'Open backup file', onclick: () => this.importPlan() }),
          )),
        h('section', { class: 'pr-col pr-slides', 'aria-label': 'Slides' }, this.slidesBox),
        h('section', { class: 'pr-col pr-mon', 'aria-label': 'What the projector shows' },
          h('div', { class: 'mon' }, h('div', { class: 'mon-head' }, h('b', { class: 'live-dot', text: 'Live' }), this.liveLabel), liveMon),
          h('div', { class: 'mon-ctl' },
            h('button', { class: 'btn', type: 'button', 'aria-label': 'Back one slide', onclick: () => this.step(-1) }, h('span', { text: '◀ Back' })),
            h('button', { class: 'btn primary', type: 'button', 'aria-label': 'Next slide', onclick: () => this.step(1) }, h('span', { text: 'Next ▶' })),
          ),
          h('div', { class: 'mon-ctl' }, this.clearBtn, this.blackBtn),
          h('div', { class: 'mon small' }, h('div', { class: 'mon-head' }, h('b', { text: 'Next up' }), this.nextLabel), nextMon),
          this.lookPanel(),
          h('p', { class: 'hint keys', text: 'Keys: → or space for next, ← for back, B for black screen, C to clear the words.' }),
        )),
    );
    this.liveView.setLook(this.plan.look);
    this.nextView.setLook(this.plan.look);
    this.renderPlan();
    this.renderSlides();
    this.send();
  }

  lookPanel() {
    const L = this.plan.look;
    const apply = () => { this.save(); this.send(); this.renderSlides(); };
    const pal = PALETTES.map((p) => ({ value: p.id, label: p.name }));
    return h('details', { class: 'look' },
      h('summary', { text: 'Background and words look' }),
      h('p', { class: 'hint', text: 'This is the look for everything in your plan. Any song can have its own background too.' }),
      selectRow('Background', { options: sceneGroups(), get: () => L.scene, set: (v) => { L.scene = v; apply(); } }),
      selectRow('Colors', { options: pal, get: () => L.palette, set: (v) => { const p = PALETTES.find((x) => x.id === v); Object.assign(L, { palette: p.id, base: p.base, c1: p.c1, c2: p.c2, c3: p.c3 }); apply(); } }),
      selectRow('Font', { options: fontOptions, get: () => L.font, set: (v) => { L.font = v; apply(); } }),
      selectRow('Words come in', { options: ANIMS.map((a) => ({ value: a.id, label: a.name })), get: () => L.anim, set: (v) => { L.anim = v; apply(); } }),
      selectRow('Darken', { options: [0, 20, 35, 50, 65].map((n) => ({ value: String(n), label: n ? n + '%' : 'None' })), get: () => L.dim, set: (v) => { L.dim = Number(v); apply(); } }),
      h('label', { class: 'switch' }, h('span', { text: 'All capital letters' }), checkbox(L.upper, (v) => { L.upper = v; apply(); })),
      h('label', { class: 'switch' }, h('span', { text: 'See-through (for OBS)' }), checkbox(L.clear, (v) => { L.clear = v; apply(); })),
    );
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
          h('span', { class: 'pl-icon', text: it.type === 'song' ? '♪' : '¶', 'aria-hidden': 'true' }),
          h('span', { class: 'pl-txt' }, h('b', { text: it.title || (it.type === 'song' ? 'Untitled song' : 'Untitled words') }), h('small', { text: `${n} slide${n === 1 ? '' : 's'}${isLive ? ' · live now' : ''}` }))),
        h('span', { class: 'pl-move' },
          h('button', { class: 'btn small ghost icon', type: 'button', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0, onclick: () => this.moveItem(i, -1), text: '↑' }),
          h('button', { class: 'btn small ghost icon', type: 'button', title: 'Move down', 'aria-label': 'Move down', disabled: i === this.plan.items.length - 1, onclick: () => this.moveItem(i, 1), text: '↓' })));
      this.planList.append(row);
    });
  }

  addItem(type) {
    if (this.plan.items.length >= PLAN_LIMITS.items) { toast(`The plan can hold ${PLAN_LIMITS.items} items.`); return; }
    const it = { id: itemId(), type, title: '', text: '' };
    const at = this.plan.items.findIndex((x) => x.id === this.sel);
    this.plan.items.splice(at < 0 ? this.plan.items.length : at + 1, 0, it);
    this.sel = it.id;
    this.editing = it.id;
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
    toast(`Removed “${(it.title || 'item').slice(0, 30)}”.`, 'Undo', () => { this.plan.items = before; this.sel = id; this.save(); this.renderPlan(); this.renderSlides(); });
  }

  // ---------------------------------------------------------------- slides (middle)
  renderSlides() {
    const box = this.slidesBox;
    box.textContent = '';
    const it = this.item();
    if (!it) {
      box.append(h('div', { class: 'sl-empty' }, h('h2', { text: 'Pick something from your plan' }), h('p', { text: 'Or add a song or some words on the left.' })));
      return;
    }
    if (this.editing === it.id) { this.renderEditor(it); return; }
    const slides = slidesFor(it);
    box.append(h('div', { class: 'col-head' },
      h('h2', { text: it.title || 'Untitled' }),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn small', type: 'button', text: 'Edit words', onclick: () => { this.editing = it.id; this.renderSlides(); } })));
    if (!slides.length) {
      box.append(h('div', { class: 'empty-state', text: 'No words yet. Press Edit words to add them.' }));
      return;
    }
    box.append(this.itemLook(it));
    box.append(h('p', { class: 'hint', text: 'Click a slide to show it on the projector.' }));
    const grid = h('div', { class: 'sl-grid' });
    const look = lookFor(this.plan, it);
    slides.forEach((s, i) => {
      grid.append(h('button', { class: 'sl-card', type: 'button', 'data-i': i, style: { background: `linear-gradient(160deg, ${look.c1}66, ${look.base} 72%)` }, onclick: () => this.goLive(it.id, i), 'aria-label': `Show slide ${i + 1}${s.label ? ', ' + s.label : ''}` },
        h('span', { class: 'sl-num', text: String(i + 1) + (s.label ? ' · ' + s.label : '') }),
        h('span', { class: 'sl-text', text: s.text })));
    });
    box.append(grid);
    this.markLive();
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
        it.bg = v ? { scene: v, palette: from.palette, base: from.base, c1: from.c1, c2: from.c2, c3: from.c3 } : null;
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
    return h('div', { class: 'item-look' }, bg, colors, h('div', { class: 'btn-row' }, all));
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
      if (items[k]) { next = slidesFor(items[k])[0]; note = items[k].title || ''; nextItem = items[k]; }
    }
    if (!this.live.itemId) { nextItem = this.item(); next = slidesFor(nextItem)[0]; }
    this.nextView.setLook(lookFor(this.plan, nextItem));
    this.nextView.show({ text: next ? next.text : '' });
    this.nextLabel.textContent = next ? (note ? 'Starts ' + note : next.label || '') : 'End of plan';
    const it = this.item(this.live.itemId);
    this.liveLabel.textContent = this.black ? 'Black screen is on' : this.clear ? 'Words are cleared' : it ? `${it.title || 'Untitled'} · ${this.live.idx + 1} of ${slides.length}` : 'Nothing showing yet';
  }

  updateButtons() {
    this.blackBtn.classList.toggle('on', this.black);
    this.blackBtn.setAttribute('aria-pressed', String(this.black));
    this.clearBtn.classList.toggle('on', this.clear);
    this.clearBtn.setAttribute('aria-pressed', String(this.clear));
  }

  // ---------------------------------------------------------------- backup file
  exportPlan() {
    const blob = new Blob([JSON.stringify(this.plan, null, 2)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'kairos-worship-plan.json' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Backup file saved. Keep it somewhere safe, like a USB drive or cloud folder.');
  }

  importPlan() {
    const input = h('input', { type: 'file', accept: '.json,application/json' });
    input.onchange = async () => {
      const f = input.files[0];
      if (!f) return;
      if (f.size > 600000) { toast('That file is too big to be a Kairos backup.'); return; }
      try {
        const prev = this.plan;
        this.plan = cleanPlan(JSON.parse(await f.text()));
        this.sel = this.plan.items[0]?.id || null;
        this.live = { itemId: null, idx: -1 };
        this.save();
        this.build();
        toast(`Opened ${this.plan.items.length} items.`, 'Undo', () => { this.plan = prev; this.save(); this.build(); });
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

function svgIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  const r = document.createElementNS(ns, 'rect');
  Object.entries({ x: 3, y: 4, width: 18, height: 13, rx: 2 }).forEach(([k, v]) => r.setAttribute(k, v));
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M8 21h8M12 17v4');
  s.append(r, p);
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
    this.view.setLook(cleanPlan({}).look);
    this.chan = 'BroadcastChannel' in window ? new BroadcastChannel(CHANNEL) : null;
    if (this.chan) {
      this.chan.onmessage = (e) => {
        const d = e.data;
        if (!d || d.type !== 'state') return;
        const look = cleanPlan({ look: d.look }).look;
        const key = JSON.stringify(look);
        if (key !== this.lookKey) { this.lookKey = key; this.view.setLook(look); }
        document.documentElement.classList.toggle('see-through', look.clear);
        this.view.show({ text: typeof d.text === 'string' ? d.text.slice(0, 2000) : '', black: !!d.black, clear: !!d.clear });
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
}
