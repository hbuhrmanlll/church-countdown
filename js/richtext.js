// Details on announcement slides can mix plain lines, bullets, numbers, bold and italics.
// It is stored as plain text with small marks, so it stays safe and small:
//   **bold**   _italics_   "• " starts a bullet line   "1. " starts a numbered line
//   [picture:<id>:s|m|l] on its own line puts one of your saved pictures there
import { h, seg } from './ui.js?v=2.16.0';
import { mediaUrl } from './media.js?v=2.16.0';
import { mediaPicker } from './mediaui.js?v=2.16.0';

const BULLET = /^\s*[•\-*]\s+/;
const NUMBER = /^\s*(\d+)[.)]\s+/;
const PIC = /^\s*\[picture:(m[a-z0-9]{6,30})(?::([sml]))?\]\s*$/;
const PICS_ALL = /^[ \t]*\[picture:m[a-z0-9]{6,30}(?::[sml])?\][ \t]*$/gm;

// Older slides had one "List" switch for the whole slide. Turn that into marks on each line.
export function listToText(s) {
  if (!s.list) return s.body || '';
  let n = 0;
  return (s.body || '').split('\n').map((line) => {
    const t = line.replace(BULLET, '').replace(NUMBER, '').trim();
    if (!t) return '';
    return s.list === 'number' ? `${++n}. ${t}` : `• ${t}`;
  }).join('\n');
}

export function migrateList(s) {
  if (!s.list) return false;
  s.body = listToText(s);
  s.list = '';
  return true;
}

// Bold and italics inside one line, built as real elements (never as HTML text).
function inline(text) {
  const out = [];
  const re = /\*\*([^*\n]+?)\*\*|_([^_\n]+?)_/g;
  let at = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > at) out.push(document.createTextNode(text.slice(at, m.index)));
    const el = document.createElement(m[1] != null ? 'strong' : 'em');
    el.append(...inline(m[1] != null ? m[1] : m[2]));
    out.push(el);
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(document.createTextNode(text.slice(at)));
  return out;
}

export function renderRich(box, text) {
  box.textContent = '';
  let list = null;
  let kind = '';
  for (const line of String(text || '').split('\n')) {
    const p = line.match(PIC);
    if (p) {
      list = null; kind = '';
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      const div = document.createElement('div');
      div.className = 'ann-pic size-' + (p[2] || 'm');
      div.append(img);
      box.append(div);
      // If the picture isn't saved on this computer, nothing shows.
      mediaUrl(p[1]).then((u) => { if (u) img.src = u; else div.remove(); });
      continue;
    }
    const b = line.match(BULLET);
    const n = !b && line.match(NUMBER);
    const k = b ? 'ul' : n ? 'ol' : '';
    if (!k) {
      list = null; kind = '';
      const div = document.createElement('div');
      div.className = 'ann-line';
      if (line.trim()) div.append(...inline(line)); else div.innerHTML = '&nbsp;';
      box.append(div);
      continue;
    }
    if (kind !== k) {
      list = document.createElement(k);
      if (k === 'ol' && Number(n[1]) > 1) list.start = Number(n[1]);
      box.append(list);
      kind = k;
    }
    const li = document.createElement('li');
    li.append(...inline(line.replace(b ? BULLET : NUMBER, '')));
    list.append(li);
  }
}

// For small previews: the words without the marks.
export function plainText(text) {
  return String(text || '').replace(PICS_ALL, '(picture)').replace(/\*\*([^*\n]+?)\*\*/g, '$1').replace(/_([^_\n]+?)_/g, '$1');
}

// Buttons above the Details box: Bold, Italics, Bullet, Number, Plain.
export function richToolbar(ta) {
  const done = (value, a, b) => {
    ta.value = value;
    ta.focus();
    ta.setSelectionRange(a, b);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const wrap = (mark) => {
    const v = ta.value;
    let a = ta.selectionStart;
    let z = ta.selectionEnd;
    // Leave out spaces at the edges of the selection.
    while (a < z && /\s/.test(v[a])) a++;
    while (z > a && /\s/.test(v[z - 1])) z--;
    const L = mark.length;
    if (v.slice(a - L, a) === mark && v.slice(z, z + L) === mark) {
      done(v.slice(0, a - L) + v.slice(a, z) + v.slice(z + L), a - L, z - L);
    } else if (a === z) {
      done(v.slice(0, a) + mark + mark + v.slice(a), a + L, a + L);
    } else {
      done(v.slice(0, a) + mark + v.slice(a, z) + mark + v.slice(z), a + L, z + L);
    }
  };
  const lines = (kind) => {
    const v = ta.value;
    const a = v.lastIndexOf('\n', ta.selectionStart - 1) + 1;
    let z = v.indexOf('\n', Math.max(ta.selectionEnd - (ta.selectionEnd > ta.selectionStart && v[ta.selectionEnd - 1] === '\n' ? 1 : 0), a));
    if (z < 0) z = v.length;
    const block = v.slice(a, z).split('\n');
    const is = (l) => (kind === 'ul' ? BULLET.test(l) : kind === 'ol' ? NUMBER.test(l) : false);
    const filled = block.filter((l) => l.trim() && !PIC.test(l));
    const allSame = filled.length && filled.every(is);
    let n = 0;
    const next = block.map((l) => {
      const t = l.replace(BULLET, '').replace(NUMBER, '');
      if (!l.trim() || PIC.test(l)) return l;
      if (kind === 'plain' || allSame) return t;
      return kind === 'ul' ? `• ${t}` : `${++n}. ${t}`;
    }).join('\n');
    done(v.slice(0, a) + next + v.slice(z), a, a + next.length);
  };
  // Picture: pick one of your saved pictures and it goes on its own line where the cursor is.
  // With the cursor on a picture line, the same button changes its size or takes it out.
  let panel = null;
  const lineAt = () => {
    const v = ta.value;
    const a = v.lastIndexOf('\n', ta.selectionStart - 1) + 1;
    let z = v.indexOf('\n', a);
    if (z < 0) z = v.length;
    return { a, z, m: v.slice(a, z).match(PIC) };
  };
  const picture = () => {
    if (panel) { panel.remove(); panel = null; return; }
    const here = lineAt();
    let size = here.m ? (here.m[2] || 'm') : 'm';
    const close = () => { panel?.remove(); panel = null; };
    const sizeSeg = seg('Picture size', { options: [{ value: 's', label: 'Small' }, { value: 'm', label: 'Medium' }, { value: 'l', label: 'Large' }], get: () => size,
      set: (v) => {
        size = v;
        const cur = lineAt();
        if (cur.m) { const t = `[picture:${cur.m[1]}:${v}]`; done(ta.value.slice(0, cur.a) + t + ta.value.slice(cur.z), cur.a, cur.a + t.length); }
      } });
    const kids = [h('div', { class: 'rt-pic-head' }, h('b', { text: here.m ? 'This picture' : 'Put a picture in the details' }), h('span', { class: 'spacer' }),
      h('button', { class: 'btn small ghost', type: 'button', text: 'Close', onclick: close })),
    h('div', { class: 'rt-pic-size' }, h('span', { class: 'mini-lab', text: 'Size' }), sizeSeg)];
    if (here.m) {
      kids.push(h('button', { class: 'btn small ghost danger', type: 'button', text: 'Take this picture out', onclick: () => {
        const cur = lineAt();
        if (cur.m) { const v = ta.value; const z = v[cur.z] === '\n' ? cur.z + 1 : cur.z; done(v.slice(0, cur.a) + v.slice(z), cur.a, cur.a); }
        close();
      } }));
    } else {
      kids.push(h('p', { class: 'hint', text: 'Click a picture to put it on its own line where your cursor is. Text above and below it stays the same.' }));
      kids.push(mediaPicker({ kinds: ['image'], insert: true, get: () => '', set: (id) => {
        if (!id) return;
        const v = ta.value;
        const pos = ta.selectionStart;
        const a = v.lastIndexOf('\n', pos - 1) + 1;
        let z = v.indexOf('\n', pos);
        if (z < 0) z = v.length;
        const t = `[picture:${id}:${size}]`;
        // On an empty line it goes right there. Otherwise it goes on a new line after this one.
        const out = v.slice(a, z).trim() ? v.slice(0, z) + '\n' + t + v.slice(z) : v.slice(0, a) + t + v.slice(z);
        const at = v.slice(a, z).trim() ? z + 1 : a;
        done(out, at, at + t.length);
        close();
      } }));
    }
    panel = h('div', { class: 'rt-pic', role: 'group', 'aria-label': 'Picture in the details' }, ...kids);
    bar.after(panel);
  };
  const btn = (text, label, fn, cls = '') => h('button', { class: 'btn small ghost rt-btn ' + cls, type: 'button', text, title: label, 'aria-label': label,
    onmousedown: (e) => e.preventDefault(), onclick: fn });
  const bar = h('div', { class: 'rt-bar', role: 'toolbar', 'aria-label': 'Details style' },
    btn('B', 'Bold: select words, then press', () => wrap('**'), 'rt-b'),
    btn('I', 'Italics: select words, then press', () => wrap('_'), 'rt-i'),
    h('span', { class: 'rt-sep', 'aria-hidden': 'true' }),
    btn('• Bullet', 'Make the lines you picked bullets', () => lines('ul')),
    btn('1. Number', 'Number the lines you picked', () => lines('ol')),
    btn('Plain', 'Take bullets or numbers off the lines you picked', () => lines('plain')),
    h('span', { class: 'rt-sep', 'aria-hidden': 'true' }),
    btn('🖼 Picture', 'Put a picture in the details, or change the one your cursor is on', picture));
  return bar;
}
