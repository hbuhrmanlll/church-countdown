// Help page and the first-time tour for the Worship screen.
import { h } from './ui.js?v=2.10.0';

const TOUR_KEY = 'jericho.tour.v1';

const SECTIONS = [
  ['Run a service in 4 steps', [
    'Press Open projector and drag the new window to the projector. Click it and press F for full screen.',
    'Your Schedule is on the left. Timer & Announcements is at the top, so your countdown and announcements play before service.',
    'When service starts, press Next (or the Space bar). Jericho goes slide by slide, and on to the next item when a song ends.',
    'The middle area is Pre-stage. Click any item in the Schedule to get it ready there. Nobody sees it until it goes on stage.',
  ]],
  ['Get ready for Sunday', [
    'Press Test setup at the top. It checks the projector and stage screen, shows a test screen you can read from the back row, checks your clicker, and lists what in the Schedule works without internet.',
    'Press Saved next to Schedule to save this Schedule with a name, like Sunday morning. Next week, press Use this to start from it.',
    'Jericho also keeps a copy of each week’s Schedule by itself for 4 weeks, under Saved → Past weeks.',
    'When the countdown hits zero, Jericho goes on to the next item (like the first song) by itself. To turn that off, click Timer & Announcements in the Schedule and use the switch at the bottom.',
    'In the Song library, sort by Last used or Most used. If a song is in there twice, a Clean up button shows up so you can keep the right copy.',
  ]],
  ['On stage and Up next', [
    'On stage shows exactly what the projector shows. The slide on stage has a filled “On stage now” bar and a thick white border.',
    'The slide coming next has an “Up next →” bar and a dashed border. Both have words on them, so you never have to tell colors apart.',
    'Hide words keeps the background but takes the words off. Black screen makes the projector black. Logo shows your church logo.',
  ]],
  ['Fix a typo while it’s live', [
    'Press ✎ Edit on any slide, fix the words, and press Save. If that slide is on stage, the projector updates right away.',
    'For bigger changes, press Edit whole song. Changes are saved to the song in your library.',
  ]],
  ['Find a song online', [
    'Press Find a song online and type the song name (adding the singer helps).',
    'Pick the right one. Every result shows who sings it. Read the words, then press Looks right, make slides.',
    'Jericho labels the parts for you: the part that repeats is the Chorus, the parts between are verses, and a new part late in the song is the Bridge. Change any label before you save.',
    'Choose 2, 3, or 4 lines per slide and a background, then save it to your library or straight into the Schedule.',
    'If the song isn’t there, use Search Google to find the words, then Paste lyrics myself.',
    'Songs you paste or type with + New song get labeled too, when you press Done. Missed one? Open the song and press Label the parts for me.',
    'Only show songs your church is licensed to use, for example through CCLI.',
  ]],
  ['Bible verses', [
    'Press + Verse in the Schedule. Type the verse, like John 3:16-18 or Psalm 23, pick a version, and press Get verses.',
    'BSB, WEB, and KJV are free and ready to go. Choose 1, 2, or 3 verses per slide. Each slide shows its reference in the small credit line.',
    'For the NLT, set up a free API.Bible key in Settings → Bible verses. The steps are right there.',
    'The NIV isn’t in that free plan. For an NIV verse, paste it into the words box yourself.',
    'No internet? Type or paste the verses yourself. A blank line starts a new slide.',
  ]],
  ['PowerPoint, PDF, and slide pictures', [
    'Press + Slides in the Schedule, then drop in a PowerPoint (.pptx), a PDF, or pictures of slides.',
    'PowerPoint: Jericho rebuilds each slide from its words, pictures, shapes, and background. Check them before Sunday. Charts and diagrams may not show.',
    'PDF: every page comes in exactly as it looks. In PowerPoint, File → Save As → PDF makes one.',
    'Pictures: for an exact copy, in PowerPoint choose File → Export → PNG → All Slides, then pick all the pictures. They go in order by name.',
    'Animations don’t carry over. Each slide shows its finished look, with every bullet showing. Add videos with + Video.',
    'Older .ppt files: open them in PowerPoint and save as .pptx first. Keynote: export to PDF.',
  ]],
  ['Livestream lyrics bar', [
    'Press Livestream to open a window with the words in a bar over a green background.',
    'In OBS, add a source: Window Capture, and pick the Jericho livestream window.',
    'Right-click that source, choose Filters, add Chroma Key, and set it to Green. The green disappears and the lyrics bar sits on top of your camera.',
    'The bar only shows song words and verses. It stays empty during the timer show, videos, Black screen, Hide words, and Logo.',
  ]],
  ['Stage screen for the band', [
    'Press Stage screen to open a second window for a TV the worship team can see. It shows the words now in big letters, the next words smaller, and the time.',
  ]],
  ['Saving and backups', [
    'Everything saves on this computer by itself, week to week, even if you close the browser.',
    'Settings → Backup saves one file with your songs, Schedule, timer show, pictures, imported slides, and song log. Keep it on a USB drive or cloud folder.',
    'Clearing your browser data erases what’s saved on this computer, so save a backup now and then.',
  ]],
  ['Licenses and permissions', [
    'Showing song words needs your church’s own CCLI Church Copyright License (or a similar license). Add the number in Settings → Church setup.',
    'Song words or songs on a livestream or online video need the CCLI Streaming License, an add-on. That includes the Livestream lyrics bar.',
    'BSB, WEB, and KJV are free to use. NIV and NLT are fine as short quotes in church with the version name shown, which Jericho’s credit line does for you.',
    'Settings → Licenses and permissions has the details and links. It’s a reminder, not legal advice.',
  ]],
  ['CCLI song report', [
    'Each song you put on the projector is counted once per day. Settings → Song use report shows the counts and saves a spreadsheet for your CCLI report.',
  ]],
];

const KEYS = [['→ or Space', 'Next slide'], ['←', 'Back one slide'], ['H', 'Hide words'], ['B', 'Black screen on or off'], ['L', 'Logo on or off'], ['P', 'Play or pause a video'], ['F', 'Full screen (projector and stage windows)']];

export function keysList() {
  return h('ul', { class: 'keys-list' }, ...KEYS.map(([k, d]) => h('li', {}, h('kbd', { text: k }), h('span', { text: d }))));
}

export function openHelp({ onTour } = {}) {
  const dlg = h('dialog', { class: 'dlg help-dlg', 'aria-label': 'Help' });
  dlg.append(h('div', { class: 'dlg-body' },
    h('div', { class: 'dlg-head' }, h('h2', { text: 'How to use Jericho' }), h('button', { class: 'btn ghost icon', type: 'button', 'aria-label': 'Close', text: '✕', onclick: () => dlg.close() })),
    h('div', { class: 'btn-row' }, h('button', { class: 'btn small primary', type: 'button', text: 'Show me the tour', onclick: () => { dlg.close(); onTour?.(); } })),
    ...SECTIONS.map(([title, items], i) => h('details', { class: 'look', open: i === 0 }, h('summary', { text: title }), h('ul', { class: 'help-list' }, ...items.map((t) => h('li', { text: t }))))),
    h('details', { class: 'look' }, h('summary', { text: 'Keyboard shortcuts' }), keysList()),
  ));
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  document.body.append(dlg);
  dlg.showModal();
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
