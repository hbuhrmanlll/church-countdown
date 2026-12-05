// Details on announcement slides can mix plain lines, bullets, numbers, bold and italics.
// It is stored as plain text with small marks, so it stays safe and small:
//   **bold**   _italics_   "• " starts a bullet line   "1. " starts a numbered line
import { h } from './ui.js?v=2.8.0';

const BULLET = /^\s*[•\-*]\s+/;
const NUMBER = /^\s*(\d+)[.)]\s+/;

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
  return String(text || '').replace(/\*\*([^*\n]+?)\*\*/g, '$1').replace(/_([^_\n]+?)_/g, '$1');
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
    const filled = block.filter((l) => l.trim());
    const allSame = filled.length && filled.every(is);
    let n = 0;
    const next = block.map((l) => {
      const t = l.replace(BULLET, '').replace(NUMBER, '');
      if (!l.trim()) return l;
      if (kind === 'plain' || allSame) return t;
      return kind === 'ul' ? `• ${t}` : `${++n}. ${t}`;
    }).join('\n');
    done(v.slice(0, a) + next + v.slice(z), a, a + next.length);
  };
  const btn = (text, label, fn, cls = '') => h('button', { class: 'btn small ghost rt-btn ' + cls, type: 'button', text, title: label, 'aria-label': label,
    onmousedown: (e) => e.preventDefault(), onclick: fn });
  return h('div', { class: 'rt-bar', role: 'toolbar', 'aria-label': 'Details style' },
    btn('B', 'Bold: select words, then press', () => wrap('**'), 'rt-b'),
    btn('I', 'Italics: select words, then press', () => wrap('_'), 'rt-i'),
    h('span', { class: 'rt-sep', 'aria-hidden': 'true' }),
    btn('• Bullet', 'Make the lines you picked bullets', () => lines('ul')),
    btn('1. Number', 'Number the lines you picked', () => lines('ol')),
    btn('Plain', 'Take bullets or numbers off the lines you picked', () => lines('plain')));
}
