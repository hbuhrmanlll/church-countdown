// "Add slides": bring in a PowerPoint (.pptx), a PDF, or pictures of slides.
// Each slide becomes a picture saved on this computer. Nothing is uploaded.
import { h } from './ui.js?v=2.10.0';
import { addMedia, deleteGroup } from './media.js?v=2.10.0';

const MAX_SLIDES = 300;
const friendly = (msg) => Object.assign(new Error(msg), { friendly: true });
const PIC = /^image\/(png|jpe?g|webp|gif)$/;
const baseName = (f) => String(f.name || 'Slides').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 80) || 'Slides';

function kindOfFiles(files) {
  if (!files.length) return null;
  if (files.every((f) => PIC.test(f.type))) return 'pics';
  if (files.length > 1) return 'mixed';
  const n = files[0].name.toLowerCase();
  if (n.endsWith('.pptx') || files[0].type === 'application/vnd.openxmlformats-officedocument.presentationml.presentation') return 'pptx';
  if (n.endsWith('.pdf') || files[0].type === 'application/pdf') return 'pdf';
  if (/\.(ppt|pps|pot)$/.test(n)) return 'oldppt';
  if (n.endsWith('.key')) return 'keynote';
  if (/\.(odp|ppsx|potx|pptm)$/.test(n)) return 'other';
  return 'unknown';
}

const MESSAGES = {
  mixed: 'Pick one PowerPoint or one PDF, or pick only pictures.',
  oldppt: 'That’s an older PowerPoint file (.ppt). Open it in PowerPoint, choose File → Save As → PowerPoint Presentation (.pptx), then add that file.',
  keynote: 'That’s a Keynote file. In Keynote, choose File → Export To → PDF, then add the PDF.',
  other: 'Jericho can’t open that kind of file yet. Save it as a PowerPoint (.pptx) or a PDF, then add it.',
  unknown: 'Pick a PowerPoint (.pptx), a PDF, or pictures (PNG or JPG).',
};

// opts: { onAdd({ id, title, pics }), newId() }
export function openSlideImport(opts) {
  const dlg = h('dialog', { class: 'dlg find-dlg import-dlg', 'aria-label': 'Add slides' });
  const body = h('div', { class: 'dlg-body' });
  dlg.append(body);
  document.body.append(dlg);
  let job = null; // { group, cancel, thumbs: [] }
  const cleanup = () => {
    if (job && !job.saved) deleteGroup(job.group);
    if (job) job.thumbs.forEach((u) => URL.revokeObjectURL(u));
  };
  dlg.addEventListener('close', () => { if (job) job.cancel = true; cleanup(); dlg.remove(); });

  const head = (title) => h('div', { class: 'dlg-head' },
    h('div', { class: 'find-title' }, h('h2', { text: title })),
    h('button', { class: 'btn ghost icon', type: 'button', 'aria-label': 'Close', text: '✕', onclick: () => dlg.close() }));

  function stepPick(err) {
    const input = h('input', { type: 'file', accept: '.pptx,.pdf,image/png,image/jpeg,image/webp,image/gif', multiple: true, hidden: true });
    input.addEventListener('change', () => { if (input.files.length) start([...input.files]); });
    const zone = h('button', { class: 'drop-zone', type: 'button', onclick: () => input.click() },
      h('b', { text: 'Drop a PowerPoint, a PDF, or slide pictures here' }),
      h('span', { text: 'or click to choose a file' }));
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('over'));
    zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); const f = [...(e.dataTransfer?.files || [])]; if (f.length) start(f); });
    body.replaceChildren(
      head('Add slides'),
      h('p', { class: 'find-sub', text: 'Got slides from the pastor or a speaker? Bring them in here. Each slide becomes a picture, saved on this computer.' }),
      err ? h('p', { class: 'form-err', role: 'alert', text: err }) : '',
      zone, input,
      h('div', { class: 'import-ways' },
        h('div', {}, h('b', { text: 'PowerPoint (.pptx)' }), h('p', { class: 'hint', text: 'Jericho rebuilds each slide: words, pictures, shapes, and backgrounds. Most slides look just like PowerPoint. Charts and diagrams may not show.' })),
        h('div', {}, h('b', { text: 'PDF' }), h('p', { class: 'hint', text: 'Every page comes in exactly as it looks. In PowerPoint or Keynote you can save any deck as a PDF.' })),
        h('div', {}, h('b', { text: 'Pictures (exact copy)' }), h('p', { class: 'hint' }, 'In PowerPoint: ', h('b', { text: 'File → Export → PNG → All Slides' }), '. Then pick all the pictures here. They go in order by name.'))),
      h('p', { class: 'hint import-anim' }, h('b', { text: 'Animations: ' }), 'they don’t carry over. Each slide shows its finished look, with every bullet showing. Videos inside slides don’t come over either. Add them with + Video.'));
  }

  async function start(files) {
    const kind = kindOfFiles(files);
    if (MESSAGES[kind]) { stepPick(MESSAGES[kind]); return; }
    job = { group: opts.newId(), cancel: false, saved: false, thumbs: [], pics: [], notes: [] };
    const bar = h('div', { class: 'import-bar' }, h('span'));
    const status = h('p', { class: 'import-status', 'aria-live': 'polite', text: 'Opening…' });
    body.replaceChildren(head('Adding slides…'), status, bar,
      h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', type: 'button', text: 'Cancel', onclick: () => dlg.close() })));
    const progress = (i, n) => { status.textContent = `Making slide ${i} of ${n}…`; bar.firstChild.style.width = `${Math.round((i / n) * 100)}%`; };
    const title = kind === 'pics' ? 'Slides' : baseName(files[0]);
    try {
      if (kind === 'pics') {
        const list = files.slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })).slice(0, MAX_SLIDES);
        for (let i = 0; i < list.length; i++) {
          if (job.cancel) return;
          progress(i + 1, list.length);
          job.pics.push(await addMedia(list[i], { group: job.group }));
          job.thumbs.push(URL.createObjectURL(list[i]));
        }
        if (files.length > MAX_SLIDES) job.notes.push(`Only the first ${MAX_SLIDES} pictures came in.`);
      } else {
        const mod = kind === 'pptx' ? await import('./pptx.js?v=2.10.0') : await import('./pdfslides.js?v=2.10.0');
        const deck = kind === 'pptx' ? await mod.openPptx(files[0]) : await mod.openPdf(files[0]);
        const n = Math.min(deck.count, MAX_SLIDES);
        if (!n) throw friendly('That file has no slides.');
        let hidden = 0;
        const failed = [];
        for (let i = 0; i < n; i++) {
          if (job.cancel) { deck.close?.(); return; }
          progress(i + 1, n);
          let r;
          try { r = await deck.render(i, 1920); } catch { failed.push(i + 1); continue; }
          if (r.hidden) { hidden++; continue; }
          const file = new File([r.blob], `${title} ${i + 1}.webp`, { type: 'image/webp' });
          job.pics.push(await addMedia(file, { group: job.group }));
          job.thumbs.push(URL.createObjectURL(r.blob));
        }
        deck.close?.();
        const list = (k) => [...new Set(deck.notes.filter((x) => x.kind === k).map((x) => x.slide))];
        const say = (arr) => (arr.length === 1 ? 'Slide ' : 'Slides ') + arr.join(', ');
        if (list('anim').length) job.notes.push(`${say(list('anim'))} had animations. They show their finished look, with everything showing.`);
        if (list('chart').length) job.notes.push(`${say(list('chart'))} had a chart or diagram that couldn’t be drawn. If it matters, save the deck as a PDF or export pictures, and add that instead.`);
        if (list('video').length) job.notes.push(`${say(list('video'))} had a video inside. Add the video with + Video.`);
        if (hidden) job.notes.push(`${hidden} hidden slide${hidden === 1 ? ' was' : 's were'} left out, like in PowerPoint.`);
        if (failed.length) job.notes.push(`${say(failed)} couldn’t be read and ${failed.length === 1 ? 'was' : 'were'} left out.`);
        if (deck.count > MAX_SLIDES) job.notes.push(`Only the first ${MAX_SLIDES} slides came in.`);
      }
      if (!job.pics.length) throw friendly('No slides came in from that file.');
      if (!job.cancel) stepReview(title, kind);
    } catch (e) {
      if (job.cancel) return;
      deleteGroup(job.group);
      job.thumbs.forEach((u) => URL.revokeObjectURL(u));
      job = null;
      stepPick(e && e.friendly ? e.message : 'That file couldn’t be opened. It may be damaged, or it may be a kind Jericho can’t read. Try saving it as a PDF.');
    }
  }

  function stepReview(title, kind) {
    const name = h('input', { class: 'input', id: 'impTitle', maxlength: 80, value: title, 'aria-label': 'Name in the Schedule' });
    const grid = h('div', { class: 'import-grid' }, ...job.thumbs.map((u, i) => h('figure', {}, h('img', { src: u, alt: `Slide ${i + 1}`, loading: 'lazy' }), h('figcaption', { text: String(i + 1) }))));
    body.replaceChildren(
      head(`${job.pics.length} slide${job.pics.length === 1 ? '' : 's'} ready`),
      h('label', { class: 'import-name', for: 'impTitle' }, h('span', { text: 'Name in the Schedule' }), name),
      job.notes.length ? h('ul', { class: 'import-notes' }, ...job.notes.map((t) => h('li', { text: t }))) : '',
      kind === 'pptx' ? h('p', { class: 'hint' }, 'Check the slides below. If one doesn’t look right, cancel and add a PDF of the deck or exported pictures instead. Those come in exactly as they look.') : '',
      grid,
      h('div', { class: 'dlg-actions' },
        h('button', { class: 'btn', type: 'button', text: 'Cancel', onclick: () => dlg.close() }),
        h('button', { class: 'btn primary', type: 'button', text: 'Add to Schedule', onclick: () => {
          job.saved = true;
          opts.onAdd({ id: job.group, title: name.value.trim().slice(0, 80) || title, pics: job.pics });
          dlg.close();
        } })));
  }

  stepPick();
  dlg.showModal();
  return dlg;
}
