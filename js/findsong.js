// "Find a song online": search a free lyrics library (LRCLIB), pick the right
// song, check the words, and turn them into slides. No account or key needed.
// The words come from recordings, so they can have extra repeats and no
// Verse or Chorus labels. The editor step lets you fix that before saving.
import { h } from './ui.js?v=2.15.0';
import { cleanSong, songSlides, LIB_LIMITS } from './live.js?v=2.15.0';
import { guessParts, readParts, writeParts, reguess, PART_NAMES } from './songparts.js?v=2.15.0';

const API = 'https://lrclib.net/api/search';
const norm = (s) => String(s || '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

async function search(q) {
  const url = API + '?q=' + encodeURIComponent(q);
  const opts = { headers: { 'Lrclib-Client': 'Jericho church app (github.com/hbuhrmanlll/church-countdown)' } };
  let res;
  try { res = await fetch(url, opts); } catch {
    // Some setups refuse the extra header. Try once more without it.
    res = await fetch(url);
  }
  if (res.status === 429) throw new Error('busy');
  if (!res.ok) throw new Error('bad');
  const data = await res.json();
  const seen = new Set();
  const out = [];
  for (const r of Array.isArray(data) ? data : []) {
    if (!r || r.instrumental || typeof r.plainLyrics !== 'string' || !r.plainLyrics.trim()) continue;
    const key = norm(r.trackName) + '|' + norm(r.artistName);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      title: String(r.trackName || '').slice(0, LIB_LIMITS.title),
      artist: String(r.artistName || '').slice(0, LIB_LIMITS.meta),
      album: String(r.albumName || '').slice(0, 120),
      lyrics: String(r.plainLyrics).replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, LIB_LIMITS.text),
    });
    if (out.length >= 12) break;
  }
  return out;
}

// opts: { look, slideGrid(slides, look), bgControl(song, onChange), onSave(song, addToSchedule), onPaste(title) }
export function openFindSong(opts) {
  const dlg = h('dialog', { class: 'dlg find-dlg', 'aria-label': 'Find a song online' });
  const body = h('div', { class: 'dlg-body' });
  dlg.append(body);
  document.body.append(dlg);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  let query = '';
  let results = null;

  const head = (title, back) => h('div', { class: 'dlg-head' },
    h('div', { class: 'find-title' }, back ? h('button', { class: 'btn small ghost', type: 'button', text: '◀ Back', onclick: back }) : null, h('h2', { text: title })),
    h('button', { class: 'btn ghost icon', type: 'button', 'aria-label': 'Close', text: '✕', onclick: () => dlg.close() }));

  const google = () => h('a', { class: 'btn small', href: 'https://www.google.com/search?q=' + encodeURIComponent((query || '') + ' lyrics'), target: '_blank', rel: 'noopener noreferrer', text: 'Search Google ↗' });
  const paste = () => h('button', { class: 'btn small', type: 'button', text: 'Paste lyrics myself', onclick: () => { dlg.close(); opts.onPaste(query); } });

  // Step 1: search and pick.
  function stepSearch() {
    const input = h('input', { class: 'input find-input', type: 'search', placeholder: 'Song name, and the singer if you know it', 'aria-label': 'Song to find', value: query, maxlength: 120 });
    const list = h('div', { class: 'find-results', role: 'list', 'aria-live': 'polite' });
    const go = h('button', { class: 'btn primary', type: 'submit', text: 'Search' });
    const fill = () => {
      list.textContent = '';
      if (results === null) {
        list.append(h('p', { class: 'hint', text: 'Type a song name and press Search. Adding the singer helps, like “Goodness of God Bethel”.' }));
        return;
      }
      if (!results.length) {
        list.append(h('div', { class: 'empty-state' }, h('p', { text: 'No songs found with words for that search. Try fewer words, check the spelling, or try one of these:' }), h('div', { class: 'btn-row' }, google(), paste())));
        return;
      }
      for (const r of results) {
        list.append(h('button', { class: 'find-row', type: 'button', role: 'listitem', onclick: () => stepPreview(r) },
          h('span', { class: 'pl-icon', 'aria-hidden': 'true', text: '♪' }),
          h('span', { class: 'pl-txt' }, h('b', { text: r.title || 'Untitled' }), h('small', { text: r.artist ? 'Sung by ' + r.artist : 'Singer not listed' })),
          h('span', { class: 'find-go', text: 'Look ▸' })));
      }
    };
    const form = h('form', { class: 'find-form', onsubmit: async (e) => {
      e.preventDefault();
      query = input.value.trim();
      if (!query) { input.focus(); return; }
      if (!navigator.onLine) { results = null; list.replaceChildren(h('div', { class: 'empty-state' }, h('p', { text: 'No internet right now. You can paste the words in yourself instead.' }), h('div', { class: 'btn-row' }, paste()))); return; }
      go.disabled = true;
      go.textContent = 'Searching…';
      try { results = await search(query); fill(); } catch (err) {
        results = null;
        list.replaceChildren(h('div', { class: 'empty-state' },
          h('p', { text: err.message === 'busy' ? 'The lyrics library is busy. Wait a minute and try again.' : "Couldn't reach the lyrics library. Check the internet, or try one of these:" }),
          h('div', { class: 'btn-row' }, google(), paste())));
      } finally { go.disabled = false; go.textContent = 'Search'; }
    } }, input, go);
    body.replaceChildren(head('Find a song online'), form, list,
      h('div', { class: 'find-foot' }, h('span', { class: 'hint', text: 'Words come from LRCLIB, a free lyrics library. Not there?' }), google(), paste()));
    fill();
    setTimeout(() => input.focus(), 30);
  }

  // Step 2: read the words before making slides.
  function stepPreview(r) {
    body.replaceChildren(
      head(r.title || 'Untitled', stepSearch),
      h('p', { class: 'find-sub', text: r.artist ? 'Sung by ' + r.artist + (r.album ? ' · ' + r.album : '') : 'Singer not listed' }),
      h('pre', { class: 'find-lyrics', text: r.lyrics }),
      h('p', { class: 'hint', text: 'Check that these are the right words. Online lyrics can have mistakes or extra repeats. You can fix them on the next step.' }),
      h('div', { class: 'dlg-actions' },
        h('button', { class: 'btn', type: 'button', text: 'Not this one', onclick: stepSearch }),
        h('button', { class: 'btn primary', type: 'button', text: 'Looks right, make slides', onclick: () => stepEdit(r) })));
  }

  // Step 3: name, artist, lines per slide, background, then save.
  function stepEdit(r) {
    // Online lyrics have no Verse or Chorus labels. Guess them, and let people fix the guess.
    const guessed = guessParts(r.lyrics);
    const song = cleanSong({ title: r.title, artist: r.artist, text: guessed.text, lines: 2, titleSlide: true });
    const preview = h('div', { class: 'sg-preview' });
    const count = h('b', { class: 'sg-count' });
    const redraw = () => {
      const slides = songSlides(song);
      count.textContent = `${slides.length} slide${slides.length === 1 ? '' : 's'}`;
      preview.replaceChildren(opts.slideGrid(slides, song.bg ? { ...opts.look, ...song.bg } : opts.look));
    };
    const field = (label, key, max, ph) => {
      const i = h('input', { class: 'input', type: 'text', maxlength: max, placeholder: ph, value: song[key] });
      i.addEventListener('input', () => { song[key] = key === 'ccli' ? i.value.replace(/[^0-9]/g, '') : i.value; if (key === 'ccli') i.value = song.ccli; redraw(); });
      return h('label', { class: 'row stack' }, h('span', { class: 'lab', text: label }), i);
    };
    const words = h('textarea', { class: 'input lyrics', rows: 10, maxlength: LIB_LIMITS.text, 'aria-label': 'Words' });
    words.value = song.text;
    const partsBox = h('div', { class: 'parts-list', role: 'list', 'aria-label': 'Song parts' });
    const drawParts = () => {
      const parts = readParts(song.text);
      partsBox.replaceChildren(...parts.map((p, i) => {
        const names = PART_NAMES.includes(p.label) || !p.label ? PART_NAMES : [p.label, ...PART_NAMES];
        const sel = h('select', { class: 'input part-sel', 'aria-label': `Label for part ${i + 1}, which starts “${p.lines[0].slice(0, 40)}”` },
          h('option', { value: '', text: 'No label' }), ...names.map((nm) => h('option', { value: nm, text: nm })));
        sel.value = p.label;
        sel.addEventListener('change', () => { parts[i].label = sel.value; song.text = writeParts(parts); words.value = song.text; redraw(); });
        return h('div', { class: 'part-row', role: 'listitem' }, sel,
          h('span', { class: 'part-first', text: p.lines[0] }),
          h('small', { class: 'part-n', text: `${p.lines.length} line${p.lines.length === 1 ? '' : 's'}` }));
      }));
    };
    let partsT;
    words.addEventListener('input', () => { song.text = words.value; redraw(); clearTimeout(partsT); partsT = setTimeout(drawParts, 400); });
    const regBtn = h('button', { class: 'btn small', type: 'button', text: 'Guess the parts again', onclick: () => { song.text = reguess(song.text); words.value = song.text; drawParts(); redraw(); } });
    const lines = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Lines on each slide' },
      ...[2, 3, 4].map((n) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(song.lines === n), text: String(n),
        onclick: (e) => { song.lines = n; lines.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === e.currentTarget))); redraw(); } })));
    const titleBox = h('input', { type: 'checkbox', checked: true });
    titleBox.addEventListener('change', () => { song.titleSlide = titleBox.checked; redraw(); });
    const save = (add) => {
      if (!song.title.trim()) { toastLocal('Give the song a name first.'); return; }
      opts.onSave(song, add);
      dlg.close();
    };
    body.replaceChildren(
      head('Make the slides', () => stepPreview(r)),
      h('div', { class: 'sg-grid' },
        h('div', { class: 'sg-left' },
          field('Song name', 'title', LIB_LIMITS.title, 'Song name'),
          h('div', { class: 'pair' }, field('Artist', 'artist', LIB_LIMITS.meta, 'Who sings it'), field('CCLI song #', 'ccli', 20, 'Optional')),
          h('div', { class: 'parts-box' },
            h('div', { class: 'parts-head' }, h('span', { class: 'lab', text: 'Song parts' }), regBtn),
            h('p', { class: 'hint', text: guessed.changed ? 'Jericho guessed these from the pattern: the part that repeats is the Chorus, and a new part late in the song is the Bridge. Change any that are wrong.' : 'Pick a label for each part. They become the Jump to buttons when you run the service.' }),
            partsBox),
          h('label', { class: 'row stack' }, h('span', { class: 'lab', text: 'Words (a blank line starts a new part)' }), words)),
        h('div', { class: 'sg-right' },
          h('div', { class: 'row' }, h('span', { class: 'lab', text: 'Lines per slide' }), lines),
          h('label', { class: 'switch' }, h('span', { text: 'Start with a title slide (song and artist)' }), titleBox),
          opts.bgControl(song, redraw),
          h('div', { class: 'sg-count-row' }, count, h('span', { class: 'hint', text: 'Here is how it will look:' })),
          preview)),
      h('p', { class: 'hint', text: 'Only show songs your church is licensed to use, for example through CCLI. Add the writers and copyright later with Edit whole song if you want them in the credit line.' }),
      h('div', { class: 'dlg-actions' },
        h('button', { class: 'btn', type: 'button', text: 'Save to library', onclick: () => save(false) }),
        h('button', { class: 'btn primary', type: 'button', text: 'Save and add to Schedule', onclick: () => save(true) })));
    drawParts();
    redraw();
  }

  const toastLocal = (text) => window.dispatchEvent(new CustomEvent('kairos:toast', { detail: { text } }));
  stepSearch();
  dlg.showModal();
}
