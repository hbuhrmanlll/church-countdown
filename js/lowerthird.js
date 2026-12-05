// Livestream lyrics bar: a window that shows the words on stage in a bar
// along the bottom, over a plain green (or blue, or black) background.
// In OBS, add it with Window Capture, then a Chroma Key filter removes the
// green so only the bar sits on top of your camera shot.
// (OBS's own Browser source can't hear this app, because OBS runs its own
// separate browser. Window Capture of this window always works.)
import { h } from './ui.js?v=2.10.0';
import { CHANNEL, cleanPlan } from './live.js?v=2.10.0';
import { FONTS } from './config.js?v=2.10.0';

const KEY = 'jericho.lower.v1';
const BGS = [['green', 'Green', '#00b140'], ['blue', 'Blue', '#0047bb'], ['black', 'Black', '#000000'], ['clear', 'See-through', 'transparent']];
const SIZES = [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']];

function load() {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { bg: BGS.some((b) => b[0] === o.bg) ? o.bg : 'green', size: SIZES.some((x) => x[0] === o.size) ? o.size : 'm', pos: o.pos === 'top' ? 'top' : 'bottom' };
  } catch { return { bg: 'green', size: 'm', pos: 'bottom' }; }
}

export class LowerThird {
  constructor(root) {
    this.root = root;
    root.textContent = '';
    this.opt = load();
    this.bar = h('div', { class: 'lt-bar' });
    this.words = h('div', { class: 'lt-words' });
    this.bar.append(this.words);
    const seg = (label, list, key) => h('div', { class: 'lt-seg' }, h('span', { text: label }),
      ...list.map(([v, l]) => h('button', { type: 'button', 'data-k': key, 'data-v': v, text: l, onclick: () => { this.opt[key] = v; this.saveOpt(); this.apply(); } })));
    this.panel = h('div', { class: 'lt-panel' },
      h('b', { text: 'Livestream lyrics bar' }),
      h('p', { text: 'In OBS: add a Window Capture of this window, then right-click it → Filters → add Chroma Key (Green). Only the bar stays. Press F for full screen.' }),
      h('p', { class: 'lt-lic', text: 'Song words on a livestream need a CCLI Streaming License (an add-on to your church license).' }),
      seg('Background', BGS, 'bg'), seg('Text size', SIZES, 'size'), seg('Bar at', [['bottom', 'Bottom'], ['top', 'Top']], 'pos'));
    root.append(this.bar, this.panel);
    document.title = 'Jericho livestream bar';
    this.apply();
    this.show(null);
    this.chan = 'BroadcastChannel' in window ? new BroadcastChannel(CHANNEL) : null;
    if (this.chan) {
      this.chan.onmessage = (e) => { const d = e.data; if (d && d.type === 'state') this.show(d); };
      this.chan.postMessage({ type: 'hello', role: 'lower' });
    }
    const fs = () => {
      const de = document.documentElement;
      if (document.fullscreenElement) document.exitFullscreen?.();
      else (de.requestFullscreen || de.webkitRequestFullscreen)?.call(de);
    };
    document.addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'f') { e.preventDefault(); fs(); } });
    const poke = () => { root.classList.remove('idle'); clearTimeout(this.t); this.t = setTimeout(() => root.classList.add('idle'), 3500); };
    root.onpointermove = poke;
    poke();
  }

  saveOpt() { try { localStorage.setItem(KEY, JSON.stringify(this.opt)); } catch { /* ignore */ } }

  apply() {
    const bg = BGS.find((b) => b[0] === this.opt.bg);
    this.root.style.background = bg[2];
    document.documentElement.classList.toggle('see-through', this.opt.bg === 'clear');
    this.root.dataset.size = this.opt.size;
    this.root.dataset.pos = this.opt.pos;
    this.panel.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(this.opt[b.dataset.k] === b.dataset.v)));
  }

  // Words only: nothing shows during the timer show, a video, Black screen, Hide words, or Logo.
  show(d) {
    const s = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
    const text = d && d.screen !== 'countdown' && !d.black && !d.clear && !d.logo && !d.video ? s(d.text, 1000) : '';
    const sub = text ? s(d.sub, 200) : '';
    const look = d ? cleanPlan({ look: d.look }).look : null;
    if (look) this.words.style.fontFamily = FONTS[look.font].css;
    const key = text + '|' + sub;
    if (key === this.key) return;
    this.key = key;
    // A title slide reads as one line: "Song: name · Artist: name".
    this.words.textContent = sub ? text.replace(/\n/g, ' ') + '  ·  ' + sub : text;
    this.bar.classList.toggle('on', !!text);
  }
}
