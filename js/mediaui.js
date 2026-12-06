// Picker for your own pictures and videos: thumbnails of what's saved, plus an Add button.
import { h } from './ui.js?v=2.16.0';
import { addMedia, listMedia, mediaUrl, deleteMedia, onMediaChange, formatSize } from './media.js?v=2.16.0';

const toast = (text) => window.dispatchEvent(new CustomEvent('kairos:toast', { detail: { text } }));

// Opens the file chooser. Resolves to the new file's id, or '' if nothing was picked.
export function chooseFile(accept = 'image/*,video/*') {
  return new Promise((resolve) => {
    const inp = h('input', { type: 'file', accept, hidden: true });
    document.body.append(inp);
    inp.addEventListener('change', async () => {
      const f = inp.files && inp.files[0];
      inp.remove();
      if (!f) { resolve(''); return; }
      toast(f.size > 50e6 ? 'Saving the file on this computer. Big videos take a moment.' : 'Saving…');
      try { resolve(await addMedia(f)); toast('Saved on this computer.'); } catch (e) { toast(e.message || "Couldn't save that file."); resolve(''); }
    }, { once: true });
    inp.click();
  });
}

// Where a saved file is used right now, in plain words (like "your church logo").
// Reads the saved data directly so it also sees the Timer & Announcements show.
export function whereUsed(id) {
  const out = [];
  if (!id) return out;
  const read = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
  try {
    const lib = JSON.parse(read('kairos.library.v1') || 'null');
    if (lib && lib.settings && lib.settings.logo === id) out.push('as your church logo');
    if (lib && JSON.stringify(lib.songs || []).includes(id)) out.push('in a song');
  } catch { /* ignore */ }
  if (read('kairos.service.v1').includes(id)) out.push('in your Schedule');
  if (read('kairos.draft.v1').includes(id)) out.push('in your Timer & Announcements show');
  if (read('jericho.schedules.v1').includes(id)) out.push('in a saved Schedule');
  return out;
}
const joinWords = (a) => a.length < 2 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];

// One picture (or video) spot, like the church logo or one slide's background.
// Each spot keeps its own choice: adding or picking a picture here never changes
// any other spot. Saved files are shared only when you pick one on purpose.
// opts: { get() -> id, set(id), kinds: ['image','video'], insert: true for "add one more" spots }
export function mediaPicker({ get, set, kinds = ['image', 'video'], insert = false }) {
  const accept = kinds.map((k) => k + '/*').join(',');
  const noun = kinds.length === 2 ? 'picture or video' : kinds[0] === 'video' ? 'video' : 'picture';
  const current = h('div', { class: 'mp-current' });
  const grid = h('div', { class: 'media-grid', role: 'listbox', 'aria-label': `Your saved ${noun}s` });
  const saved = h('div', { class: 'mp-saved', hidden: !insert },
    h('p', { class: 'hint', text: insert
      ? `Or click one you already saved.`
      : `Click one to use it here. This only changes this spot. Every other spot keeps its own ${noun}.` }),
    grid);
  const addBtn = h('button', { class: 'btn small primary', type: 'button', text: `+ Add a new ${noun}`,
    onclick: async () => { const id = await chooseFile(accept); if (id) { set(id); if (!insert) saved.hidden = true; fill(); } } });
  const savedBtn = h('button', { class: 'btn small', type: 'button', 'aria-expanded': 'false',
    onclick: () => { saved.hidden = !saved.hidden; fill(); } });
  const removeBtn = h('button', { class: 'btn small ghost', type: 'button', text: 'Take it off here',
    title: 'Clears this spot only. The file stays saved on this computer.',
    onclick: () => { set(''); fill(); } });
  const root = h('div', { class: 'media-picker' + (insert ? ' insert' : '') },
    insert ? null : current,
    h('div', { class: 'btn-row' }, addBtn, insert ? null : savedBtn, insert ? null : removeBtn),
    saved,
    h('p', { class: 'hint', text: 'Saved on this computer only, so it works without internet. Settings → Backup keeps a copy of every one.' }));

  const thumbFor = (m) => {
    const thumb = h('span', { class: 'media-thumb' });
    mediaUrl(m.id).then((u) => {
      if (!u) return;
      thumb.append(m.kind === 'image'
        ? h('img', { src: u, alt: '', loading: 'lazy', decoding: 'async' })
        : h('video', { src: u + '#t=1', muted: true, preload: 'metadata', playsinline: true, 'aria-hidden': 'true' }));
      if (m.kind === 'video') thumb.append(h('span', { class: 'media-badge', text: '▶' }));
    });
    return thumb;
  };

  const fill = async () => {
    const all = (await listMedia()).filter((m) => kinds.includes(m.kind));
    const cur = insert ? '' : get();
    const mine = cur ? all.find((m) => m.id === cur) : null;
    // This spot's own picture, on its own.
    if (!insert) {
      current.textContent = '';
      if (mine) current.append(thumbFor(mine), h('div', { class: 'mp-cur-text' }, h('b', { text: mine.name }), h('span', { class: 'hint', text: `In use here (${formatSize(mine.size)})` })));
      else current.append(h('span', { class: 'media-thumb mp-none', text: cur ? 'Not on this computer' : `No ${noun} here yet` }),
        h('div', { class: 'mp-cur-text' }, h('span', { class: 'hint', text: cur ? `This ${noun} isn't saved on this computer. Add it again, or open a backup that has it.` : `Add a new ${noun}, or choose one you already saved.` })));
      removeBtn.hidden = !cur;
      savedBtn.hidden = !all.length;
      savedBtn.textContent = saved.hidden ? `Choose a saved ${noun} (${all.length})` : `Hide saved ${noun}s`;
      savedBtn.setAttribute('aria-expanded', String(!saved.hidden));
      addBtn.textContent = cur ? `+ Add a different ${noun}` : `+ Add a new ${noun}`;
    }
    if (saved.hidden) return;
    grid.textContent = '';
    if (!all.length) { grid.append(h('p', { class: 'hint media-empty', text: `No saved ${noun}s yet.` })); return; }
    for (const m of all) {
      const pick = h('button', { class: 'media-item', type: 'button', role: 'option', 'aria-selected': String(m.id === cur), title: `${m.name} (${formatSize(m.size)})`,
        onclick: () => { set(m.id); if (!insert) saved.hidden = true; fill(); } }, thumbFor(m), h('span', { class: 'media-name', text: m.id === cur ? `✔ ${m.name}` : m.name }));
      const del = h('button', { class: 'media-del', type: 'button', 'aria-label': `Delete ${m.name} from this computer`, title: 'Delete from this computer', text: '×',
        onclick: async (e) => {
          e.stopPropagation();
          const used = whereUsed(m.id);
          const msg = used.length
            ? `“${m.name}” is used ${joinWords(used)}.\n\nIf you delete it from this computer, those spots lose it too. Delete it anyway?`
            : `Delete “${m.name}” from this computer? Nothing is using it right now.`;
          if (!confirm(msg)) return;
          await deleteMedia(m.id);
          if (!insert && get() === m.id) set('');
          fill();
        } });
      grid.append(h('div', { class: 'media-cell' }, pick, del));
    }
  };
  fill();
  const off = onMediaChange(() => { if (!root.isConnected) { off(); return; } fill(); });
  return root;
}
