// Picker for your own pictures and videos: thumbnails of what's saved, plus an Add button.
import { h } from './ui.js?v=1.9.0';
import { addMedia, listMedia, mediaUrl, deleteMedia, onMediaChange, formatSize } from './media.js?v=1.9.0';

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

// opts: { get() -> id, set(id), kinds: ['image','video'] }
export function mediaPicker({ get, set, kinds = ['image', 'video'] }) {
  const grid = h('div', { class: 'media-grid', role: 'listbox', 'aria-label': 'Your pictures and videos' });
  const accept = kinds.map((k) => k + '/*').join(',');
  const addLabel = kinds.length === 2 ? '+ Add a picture or video' : kinds[0] === 'video' ? '+ Add a video file' : '+ Add a picture';
  const addBtn = h('button', { class: 'btn small primary', type: 'button', text: addLabel,
    onclick: async () => { const id = await chooseFile(accept); if (id) { set(id); fill(); } } });
  const root = h('div', { class: 'media-picker' }, grid, h('div', { class: 'btn-row' }, addBtn),
    h('p', { class: 'hint', text: 'Saved on this computer only, so it works without internet. Share links and backup files do not include your pictures or videos.' }));

  const fill = async () => {
    const all = (await listMedia()).filter((m) => kinds.includes(m.kind));
    grid.textContent = '';
    if (!all.length) { grid.append(h('p', { class: 'hint media-empty', text: kinds.includes('image') ? 'No pictures or videos yet.' : 'No videos yet.' })); return; }
    const cur = get();
    for (const m of all) {
      const thumb = h('span', { class: 'media-thumb' });
      mediaUrl(m.id).then((u) => {
        if (!u) return;
        thumb.append(m.kind === 'image'
          ? h('img', { src: u, alt: '', loading: 'lazy', decoding: 'async' })
          : h('video', { src: u + '#t=1', muted: true, preload: 'metadata', playsinline: true, 'aria-hidden': 'true' }));
        if (m.kind === 'video') thumb.append(h('span', { class: 'media-badge', text: '▶' }));
      });
      const pick = h('button', { class: 'media-item', type: 'button', role: 'option', 'aria-selected': String(m.id === cur), title: `${m.name} (${formatSize(m.size)})`,
        onclick: () => { set(m.id); fill(); } }, thumb, h('span', { class: 'media-name', text: m.name }));
      const del = h('button', { class: 'media-del', type: 'button', 'aria-label': `Delete ${m.name} from this computer`, title: 'Delete from this computer', text: '×',
        onclick: async (e) => {
          e.stopPropagation();
          if (!confirm(`Delete “${m.name}” from this computer? Anything using it will go back to a plain background.`)) return;
          await deleteMedia(m.id);
          if (get() === m.id) set('');
          fill();
        } });
      grid.append(h('div', { class: 'media-cell' }, pick, del));
    }
  };
  fill();
  const off = onMediaChange(() => { if (!root.isConnected) { off(); return; } fill(); });
  return root;
}
