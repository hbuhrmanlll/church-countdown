// The stage screen: a second window for a TV the worship team can see.
// It shows the words on screen now in big letters, the next words smaller,
// and a clock. It only listens to the control screen. It never changes anything.
import { h } from './ui.js?v=2.14.2';
import { CHANNEL } from './live.js?v=2.14.2';
import { loadDraft } from './editor.js?v=2.14.2';
import { Clock } from './render.js?v=2.14.2';
import { sanitize } from './config.js?v=2.14.2';
import { mediaUrl } from './media.js?v=2.14.2';

export class StageScreen {
  constructor(root) {
    this.root = root;
    root.textContent = '';
    this.clock = h('div', { class: 'ss-clock', 'aria-label': 'Time now' });
    this.item = h('div', { class: 'ss-item' });
    this.status = h('div', { class: 'ss-status', role: 'status' });
    this.now = h('div', { class: 'ss-now' });
    this.nextLab = h('div', { class: 'ss-next-lab', text: 'Up next →' });
    this.next = h('div', { class: 'ss-next' });
    this.hint = h('div', { class: 'ss-hint' }, h('b', { text: 'Stage screen' }), h('span', { text: 'For the worship team. Press F for full screen. Run everything from the Worship window.' }));
    root.append(
      h('header', { class: 'ss-top' }, this.item, this.status, this.clock),
      h('main', { class: 'ss-main' }, this.now),
      h('footer', { class: 'ss-foot' }, this.nextLab, this.next),
      this.hint);
    document.title = 'Jericho stage screen';
    this.cdClock = new Clock();
    this.st = null;
    this.tick();
    this.t = setInterval(() => this.tick(), 500);
    this.chan = 'BroadcastChannel' in window ? new BroadcastChannel(CHANNEL) : null;
    if (this.chan) {
      this.chan.onmessage = (e) => { const d = e.data; if (d && d.type === 'state') { this.st = d; this.draw(); } };
      this.chan.postMessage({ type: 'hello', role: 'stage' });
      this.beat = setInterval(() => { try { this.chan.postMessage({ type: 'here', role: 'stage' }); } catch { /* closed */ } }, 4000);
    }
    this.draw();
    const fs = () => {
      const de = document.documentElement;
      if (document.fullscreenElement) document.exitFullscreen?.();
      else (de.requestFullscreen || de.webkitRequestFullscreen)?.call(de);
    };
    document.addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'f') { e.preventDefault(); fs(); } });
    root.ondblclick = fs;
    const poke = () => { root.classList.remove('idle'); clearTimeout(this.idleT); this.idleT = setTimeout(() => root.classList.add('idle'), 3000); };
    root.onpointermove = poke;
    poke();
    if ('wakeLock' in navigator) navigator.wakeLock.request('screen').catch(() => {});
  }

  tick() {
    this.clock.textContent = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date());
    if (this.st && this.st.screen === 'countdown') this.drawCountdown();
  }

  drawCountdown() {
    const cfg = loadDraft() || sanitize({});
    this.cdClock.sync(cfg.time, true);
    const ms = Math.max(0, this.cdClock.remaining(cfg.time));
    const t = Math.ceil(ms / 1000), hh = Math.floor(t / 3600), mm = Math.floor((t % 3600) / 60), ss = t % 60;
    const txt = cfg.time.mode === 'duration' ? '' : ms > 0 ? (hh ? hh + ':' + String(mm).padStart(2, '0') : mm) + ':' + String(ss).padStart(2, '0') : 'Time is up';
    this.now.replaceChildren(...[h('span', { class: 'ss-cd-lab', text: 'Timer & Announcements' }), txt ? h('span', { class: 'ss-cd', text: txt }) : null].filter(Boolean));
  }

  draw() {
    const d = this.st;
    this.root.classList.toggle('waiting', !d);
    if (!d) {
      this.item.textContent = '';
      this.status.textContent = '';
      this.now.replaceChildren(h('span', { class: 'ss-wait', text: 'Waiting for the Worship window…' }));
      this.next.textContent = '';
      return;
    }
    this.item.textContent = d.itemTitle || '';
    const flags = [d.black ? 'Screen is black' : '', d.clear ? 'Words hidden' : '', d.logo ? 'Logo showing' : ''].filter(Boolean);
    this.status.textContent = flags.join(' · ');
    this.status.hidden = !flags.length;
    if (d.screen === 'countdown') this.drawCountdown();
    else {
      const text = typeof d.text === 'string' ? d.text.slice(0, 2000) : '';
      const sub = typeof d.sub === 'string' ? d.sub.slice(0, 300) : '';
      const pic = typeof d.pic === 'string' && /^m[a-z0-9]{6,30}$/.test(d.pic) ? d.pic : '';
      if (pic && !d.clear && !d.logo) {
        if (this.picId !== pic) {
          this.picId = pic;
          const img = h('img', { class: 'ss-pic', alt: (d.label || 'Slide') + ' picture' });
          mediaUrl(pic).then((u) => { if (u && this.picId === pic) img.src = u; });
          this.now.replaceChildren(img);
        }
      } else {
      this.picId = '';
      this.now.replaceChildren(...[text ? h('span', { class: 'ss-words', text }) : h('span', { class: 'ss-wait', text: d.video ? 'Video playing' : '—' }), sub ? h('span', { class: 'ss-sub', text: sub }) : null].filter(Boolean));
      }
    }
    const n = d.next && typeof d.next === 'object' ? d.next : null;
    this.nextLab.textContent = n && n.itemTitle ? 'Up next → ' + String(n.itemTitle).slice(0, 80) : 'Up next →';
    this.next.textContent = n ? String(n.text || (n.sub ? '' : n.pic ? (n.label || 'Next slide') + ' (picture)' : n.label || '')).slice(0, 1000) + (n.sub ? (n.text ? '\n' : '') + String(n.sub).slice(0, 200) : '') : 'End of the schedule';
  }
}
