// Help page and the first-time tour for the Worship screen.
import { h } from './ui.js?v=2.13.2';

const TOUR_KEY = 'jericho.tour.v1';

// The words live in helpdocs.js, so they're easy to keep up to date.
import { AREAS, TOPICS, KEYS } from './helpdocs.js?v=2.13.2';

export function keysList() {
  return h('ul', { class: 'keys-list' }, ...KEYS.map(([k, d]) => h('li', {}, h('kbd', { text: k }), h('span', { text: d }))));
}

// Small words like "my" or "not" don't help a search, so they're left out.
const STOP = new Set('a an the my i is it to do does dont doesnt cant wont not no how what why when where can of on in for and or with this that me you be get'.split(' '));
const fold = (t) => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '');

function topicBody(tp) {
  const out = [];
  let ul = null;
  for (const line of tp.x) {
    if (line.startsWith('• ')) {
      if (!ul) { ul = h('ul', { class: 'help-list' }); out.push(ul); }
      ul.append(h('li', { text: line.slice(2) }));
    } else { ul = null; out.push(h('p', { text: line })); }
  }
  return out;
}

// Help: search box, then every topic grouped by area. Typing filters as you go.
export function openHelp({ onTour, area } = {}) {
  const dlg = h('dialog', { class: 'dlg help-dlg', 'aria-label': 'Help' });
  const search = h('input', { class: 'input help-search', type: 'search', placeholder: 'Search help, like “sound”, “projector blank”, or “why”', 'aria-label': 'Search help', autocomplete: 'off' });
  const count = h('p', { class: 'hint help-count', 'aria-live': 'polite' });
  const list = h('div', { class: 'help-topics' });
  const index = TOPICS.map((tp) => ({ tp, hay: fold(tp.t + ' ' + tp.x.join(' ') + ' ' + (tp.k || '') + ' ' + AREAS[tp.a]) }));
  const topicEl = (tp, open) => h('details', { class: 'help-topic', open }, h('summary', { text: tp.t }), h('div', { class: 'help-text' }, ...topicBody(tp)));
  const fill = () => {
    const all = fold(search.value).split(/[^a-z0-9.+]+/).filter(Boolean);
    const words = all.filter((w) => !STOP.has(w)).length ? all.filter((w) => !STOP.has(w)) : all;
    list.textContent = '';
    if (!words.length) {
      count.textContent = `${TOPICS.length} topics. Type to search, or open a section.`;
      AREAS.forEach((name, i) => {
        const tps = TOPICS.filter((tp) => tp.a === i);
        list.append(h('details', { class: 'look help-area', open: area != null ? area === i : i === 0 },
          h('summary', {}, h('span', { text: name }), h('small', { text: `${tps.length} topics` })),
          ...tps.map((tp) => topicEl(tp, false))));
      });
      list.append(h('details', { class: 'look help-area' }, h('summary', {}, h('span', { text: 'Keyboard shortcuts' })), keysList()));
      return;
    }
    // Best matches first: words in the title count most.
    let found = index.filter((r) => words.every((w) => r.hay.includes(w)));
    // Nothing has every word? Show topics that have most of them.
    if (!found.length && words.length > 1) found = index.filter((r) => words.filter((w) => r.hay.includes(w)).length >= Math.ceil(words.length / 2));
    const hits = found
      .map((r) => ({ ...r, score: words.reduce((n, w) => n + (fold(r.tp.t).includes(w) ? 3 : 0) + (fold(r.tp.k || '').includes(w) ? 1 : 0) + (r.hay.includes(w) ? 1 : 0), 0) }))
      .sort((x, y) => y.score - x.score);
    if (!hits.length) {
      count.textContent = 'Nothing found.';
      list.append(h('p', { class: 'help-empty', text: 'Try fewer or different words, like “video”, “sound”, or “backup”. Or open a section below.' }));
      const trouble = AREAS.length - 1;
      list.append(h('button', { class: 'btn small', type: 'button', text: `Show “${AREAS[trouble]}”`, onclick: () => { search.value = ''; area = trouble; fill(); } }));
      return;
    }
    count.textContent = hits.length === 1 ? '1 topic found.' : `${hits.length} topics found.`;
    hits.forEach((r, i) => list.append(h('div', { class: 'help-hit' }, h('small', { class: 'help-where', text: AREAS[r.tp.a] }), topicEl(r.tp, i < 3))));
  };
  search.addEventListener('input', fill);
  fill();
  dlg.append(h('div', { class: 'dlg-body' },
    h('div', { class: 'dlg-head' }, h('h2', { text: 'Help' }), h('button', { class: 'btn ghost icon', type: 'button', 'aria-label': 'Close', text: '✕', onclick: () => dlg.close() })),
    search, count,
    onTour ? h('div', { class: 'btn-row' }, h('button', { class: 'btn small primary', type: 'button', text: 'Show me the tour', onclick: () => { dlg.close(); onTour(); } })) : '',
    list,
  ));
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  document.body.append(dlg);
  dlg.showModal();
  search.focus();
}

export const tourDone = () => { try { return localStorage.getItem(TOUR_KEY) === '1'; } catch { return true; } };

// steps: [{ el: () => Element, title, text }]
export function startTour(steps) {
  let i = 0;
  const ring = h('div', { class: 'tour-ring', 'aria-hidden': 'true' });
  const card = h('div', { class: 'tour-card', role: 'dialog', 'aria-modal': 'false', 'aria-live': 'polite' });
  const shade = h('div', { class: 'tour-shade' });
  document.body.append(shade, ring, card);
  const end = () => {
    try { localStorage.setItem(TOUR_KEY, '1'); } catch { /* ignore */ }
    shade.remove(); ring.remove(); card.remove();
    window.removeEventListener('resize', place);
    document.removeEventListener('keydown', esc);
  };
  const esc = (e) => { if (e.key === 'Escape') end(); };
  function place() {
    const s = steps[i];
    const el = s.el();
    const r = el ? el.getBoundingClientRect() : { left: innerWidth / 2 - 150, top: innerHeight / 2 - 60, width: 300, height: 120 };
    const pad = 6;
    Object.assign(ring.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
    const cw = Math.min(340, innerWidth - 24);
    card.style.width = cw + 'px';
    const ch = card.offsetHeight || 180;
    // Beside the spot if there's room, else under it, else over it.
    let left = r.left + r.width + 16, top = r.top + 12;
    if (left + cw > innerWidth - 12) { left = r.left - cw - 16; }
    if (left < 12) { left = Math.min(Math.max(12, r.left), innerWidth - cw - 12); top = r.top + r.height + 14; if (top + ch > innerHeight - 12) top = Math.max(12, r.top - ch - 14); }
    top = Math.min(Math.max(12, top), innerHeight - ch - 12);
    Object.assign(card.style, { left: left + 'px', top: top + 'px' });
  }
  function show() {
    const s = steps[i];
    card.replaceChildren(
      h('small', { class: 'tour-step', text: `${i + 1} of ${steps.length}` }),
      h('h3', { text: s.title }),
      h('p', { text: s.text }),
      h('div', { class: 'tour-btns' },
        h('button', { class: 'btn small ghost', type: 'button', text: 'Skip tour', onclick: end }),
        i > 0 ? h('button', { class: 'btn small', type: 'button', text: 'Back', onclick: () => { i--; show(); } }) : null,
        h('button', { class: 'btn small primary', type: 'button', text: i === steps.length - 1 ? 'Done' : 'Next tip', onclick: () => { if (i === steps.length - 1) end(); else { i++; show(); } } })));
    place();
    card.querySelector('.btn.primary')?.focus();
  }
  window.addEventListener('resize', place);
  document.addEventListener('keydown', esc);
  show();
}
