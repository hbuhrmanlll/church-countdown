// Sunday helpers: saved Schedules, and a "Test my setup" check you can run the night before.
import { h } from './ui.js?v=2.15.1';
import { listMedia } from './media.js?v=2.15.1';
import { schedules, saveNamed, removeNamed, pastWeeks, SCHED_LIMITS } from './schedules.js?v=2.15.1';

const fmtDay = (d) => new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' }).format(d);
const fmtShort = (t) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(t));

function dialog(cls, label) {
  const dlg = h('dialog', { class: 'dlg find-dlg ' + cls, 'aria-label': label });
  const body = h('div', { class: 'dlg-body' });
  dlg.append(body);
  document.body.append(dlg);
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  const head = (title, sub) => [
    h('div', { class: 'dlg-head' }, h('div', { class: 'find-title' }, h('h2', { text: title })),
      h('button', { class: 'btn ghost icon', type: 'button', 'aria-label': 'Close', text: '✕', onclick: () => dlg.close() })),
    sub ? h('p', { class: 'find-sub', text: sub }) : '',
  ];
  return { dlg, body, head };
}

// ---------------------------------------------------------------- saved Schedules
// ctl: { plan(), use(plan, what), title(item) }
export function openSchedules(ctl) {
  const { dlg, body, head } = dialog('sched-dlg', 'Saved Schedules');
  dlg.addEventListener('close', () => dlg.remove());
  const summary = (plan) => {
    const items = plan.items.filter((x) => x.type !== 'timer');
    const names = items.slice(0, 3).map((x) => ctl.title(x)).join(', ');
    return `${items.length} item${items.length === 1 ? '' : 's'}${names ? ': ' + names + (items.length > 3 ? ', …' : '') : ''}`;
  };
  const row = (name, sub, plan, extra) => h('li', { class: 'sv-row' },
    h('div', { class: 'sv-txt' }, h('b', { text: name }), h('small', { text: sub })),
    h('button', { class: 'btn small primary', type: 'button', text: 'Use this', onclick: () => { dlg.close(); ctl.use(plan, name); } }),
    extra || '');

  function draw(note) {
    const s = schedules();
    const name = h('input', { class: 'input', type: 'text', id: 'svName', maxlength: SCHED_LIMITS.name, placeholder: 'Like Sunday morning or Youth night' });
    const saveBtn = h('button', { class: 'btn small primary', type: 'button', text: 'Save', onclick: () => {
      const n = name.value.trim();
      if (!n) { name.focus(); draw('Give it a name first.'); return; }
      const replacing = s.saved.some((x) => x.name.toLowerCase() === n.toLowerCase());
      if (!saveNamed(n, ctl.plan())) { draw(`You can keep ${SCHED_LIMITS.saved} saved Schedules. Delete one you don't use, then try again.`); return; }
      draw(replacing ? `Updated “${n}” with this Schedule.` : `Saved “${n}”. Next week, press Use this to start from it.`);
    } });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveBtn.click(); });
    const weeks = pastWeeks();
    body.replaceChildren(
      ...head('Saved Schedules', 'Save a Schedule you use often, then start from it next time instead of building it again.'),
      h('section', { class: 'sv-sec' },
        h('h3', { text: 'Save this Schedule' }),
        h('div', { class: 'sv-save' }, h('label', { for: 'svName', class: 'sr-only', text: 'Name' }), name, saveBtn),
        note ? h('p', { class: 'hint sv-note', role: 'status', text: note }) : ''),
      h('section', { class: 'sv-sec' },
        h('h3', { text: 'Your saved Schedules' }),
        s.saved.length
          ? h('ul', { class: 'sv-list' }, ...s.saved.map((x) => row(x.name, `${summary(x.plan)} · saved ${fmtShort(x.at)}`, x.plan,
            h('button', { class: 'btn small ghost danger', type: 'button', text: 'Delete', 'aria-label': `Delete ${x.name}`, onclick: () => { removeNamed(x.id); draw(`Deleted “${x.name}”.`); } }))))
          : h('p', { class: 'hint', text: 'None yet. Name this one above and press Save.' })),
      h('section', { class: 'sv-sec' },
        h('h3', { text: 'Past weeks' }),
        h('p', { class: 'hint', text: 'Jericho keeps a copy of each week’s Schedule by itself, for the last 4 weeks.' }),
        weeks.length
          ? h('ul', { class: 'sv-list' }, ...weeks.map((x) => row(fmtDay(new Date(x.week + 'T12:00')), summary(x.plan), x.plan)))
          : h('p', { class: 'hint', text: 'Nothing yet. Next week, this week’s Schedule shows up here.' })),
      h('section', { class: 'sv-sec' },
        h('h3', { text: 'Start fresh' }),
        h('p', { class: 'hint', text: 'Clears the Schedule but keeps your Timer & Announcements at the top. You can undo it.' }),
        h('button', { class: 'btn small', type: 'button', text: 'Start with an empty Schedule', onclick: () => { dlg.close(); ctl.use(null, 'an empty Schedule'); } })),
    );
  }
  draw();
  dlg.showModal();
}

// ---------------------------------------------------------------- Test my setup
// ctl: { peers(), open(kind), test(on), items(), title(item), songOk(item) }
export function openCheck(ctl) {
  const { dlg, body, head } = dialog('check-dlg', 'Test my setup');
  let testing = false;
  let clicker = '';
  const timer = setInterval(() => drawScreens(), 1500);
  dlg.addEventListener('close', () => { clearInterval(timer); if (testing) ctl.test(false); dlg.removeEventListener('keydown', onKey, true); dlg.remove(); });
  const KEYNAME = { PageDown: 'Page Down', PageUp: 'Page Up', ArrowRight: '→', ArrowLeft: '←', ArrowDown: '↓', ArrowUp: '↑', ' ': 'Space', b: 'B', '.': 'period (black screen)' };
  const onKey = (e) => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
    if (!KEYNAME[e.key]) return;
    e.preventDefault();
    clicker = KEYNAME[e.key];
    drawClicker();
  };
  dlg.addEventListener('keydown', onKey, true);

  const mark = (ok, warn) => h('span', { class: 'ck-mark ' + (ok ? 'ok' : warn ? 'warn' : 'todo'), 'aria-hidden': 'true', text: ok ? '✓' : warn ? '!' : '○' });
  const line = (ok, text, sub, warn, extra) => h('li', { class: 'ck-line' }, mark(ok, warn),
    h('div', {}, h('span', { class: 'sr-only', text: ok ? 'Done: ' : warn ? 'Needs a look: ' : 'To do: ' }), h('b', { text }), sub ? h('small', { text: sub }) : ''), extra || '');

  const screens = h('ul', { class: 'ck-list' });
  const clickBox = h('ul', { class: 'ck-list' });
  const offline = h('ul', { class: 'ck-list' }, h('li', { class: 'hint', text: 'Checking…' }));
  const offlineSum = h('p', { class: 'ck-sum', role: 'status' });

  function drawScreens() {
    const p = ctl.peers();
    screens.replaceChildren(
      line(p.projector, p.projector ? 'Projector window is open' : 'Open the projector window',
        p.projector ? 'Drag it to the projector, click it, and press F for full screen.' : 'It opens a second window. Drag it to the projector screen.', false,
        h('div', { class: 'ck-btns' },
          p.projector ? '' : h('button', { class: 'btn small primary', type: 'button', text: 'Open projector', onclick: () => ctl.open('projector') }),
          p.projector ? h('button', { class: 'btn small', type: 'button', 'aria-pressed': String(testing), text: testing ? 'Hide test screen' : 'Show test screen',
            onclick: () => { testing = !testing; ctl.test(testing); drawScreens(); } }) : '')),
      testing ? h('li', { class: 'ck-tip' }, h('p', { text: 'The projector now shows a test screen. Walk to the back row: can you read every line? Is anything cut off at the edges? If so, check the projector’s zoom and that the window is full screen (F).' })) : '',
      line(p.stage, p.stage ? 'Stage screen is open' : 'Stage screen (if you use one)', 'For a TV the worship team can see. Skip this if you don’t have one.', false,
        p.stage ? '' : h('button', { class: 'btn small', type: 'button', text: 'Open stage screen', onclick: () => ctl.open('stage') })),
      line(false, 'Livestream (if you stream)', 'Open the lyrics bar, then in OBS check that the words show over your camera and the green is gone.', false,
        h('button', { class: 'btn small', type: 'button', text: 'Open livestream bar', onclick: () => ctl.open('lower') })),
    );
  }
  function drawClicker() {
    clickBox.replaceChildren(clicker
      ? line(true, 'Your clicker works', `Jericho heard: ${clicker}. During service, that moves the slides.`)
      : line(false, 'Press your clicker’s Next button now', 'Or press → on the keyboard. Make sure this window is in front first.'));
  }
  async function drawOffline() {
    const items = ctl.items();
    const have = new Set((await listMedia({ all: true })).map((m) => m.id));
    const rows = [];
    let bad = 0;
    const appOk = !!navigator.serviceWorker?.controller;
    if (!appOk) bad++;
    rows.push(line(appOk, appOk ? 'Jericho is saved on this computer' : 'Jericho isn’t saved for offline yet',
      appOk ? 'It opens even with no internet.' : 'Refresh this page once while you have internet, then check again.', !appOk));
    for (const it of items) {
      const t = ctl.title(it);
      let ok = true, sub = '';
      if (it.type === 'timer') { sub = 'Your countdown and announcements are saved on this computer.'; }
      else if (it.type === 'song') { ok = ctl.songOk(it); sub = ok ? 'Words are saved on this computer.' : 'This song is missing from your library. Remove it and add it again.'; }
      else if (it.type === 'verse') { ok = !!it.text.trim(); sub = ok ? 'Verse words are saved.' : 'No words yet. Open it and press Get verses while you have internet.'; }
      else if (it.type === 'deck') { const miss = it.pics.filter((id) => !have.has(id)).length; ok = !miss; sub = ok ? `All ${it.pics.length} slides are saved.` : `${miss} slide${miss === 1 ? ' is' : 's are'} missing. Add the file again with + Slides.`; }
      else if (it.type === 'video') { ok = !!it.media && have.has(it.media); sub = ok ? 'The video file is saved on this computer.' : 'The video file is missing. Pick it again.'; }
      else if (it.type === 'youtube') { ok = false; sub = 'YouTube needs the internet. If yours is weak, download the video and add it with + Video instead.'; }
      else sub = 'Saved on this computer.';
      if (!ok) bad++;
      rows.push(line(ok, t, sub, !ok));
    }
    offline.replaceChildren(...rows);
    offlineSum.textContent = bad ? `${bad} thing${bad === 1 ? '' : 's'} to fix before Sunday.` : '✓ All set. This Schedule works even if the internet drops.';
    offlineSum.dataset.ok = String(!bad);
  }

  const checks = [
    'This computer is plugged in, and sleep is turned off (Windows: Settings → System → Power).',
    'Notifications are off, so pop-ups don’t show on the projector (Windows: turn on Do not disturb).',
    'Video sound plays through the church speakers, not the laptop.',
    'Song words are checked, and the Schedule is in the right order.',
    'You saved a backup this month (Settings → Backup).',
  ];
  body.replaceChildren(
    ...head('Test my setup', 'Run this the night before, or when you get to church. It takes about 5 minutes.'),
    h('section', { class: 'sv-sec' }, h('h3', {}, h('span', { class: 'ck-step', text: '1' }), 'Screens'), screens),
    h('section', { class: 'sv-sec' }, h('h3', {}, h('span', { class: 'ck-step', text: '2' }), 'Clicker'), clickBox),
    h('section', { class: 'sv-sec' }, h('h3', {}, h('span', { class: 'ck-step', text: '3' }), 'Works without internet'),
      h('p', { class: 'hint', text: 'Church Wi-Fi can drop. Here’s what in this Schedule will still work.' }), offlineSum, offline),
    h('section', { class: 'sv-sec' }, h('h3', {}, h('span', { class: 'ck-step', text: '4' }), 'Before you leave'),
      h('ul', { class: 'ck-boxes' }, ...checks.map((c, i) => h('li', {}, h('label', {}, h('input', { type: 'checkbox', id: 'ckb' + i }), h('span', { text: c })))))),
    h('div', { class: 'dlg-actions' }, h('button', { class: 'btn primary', type: 'button', text: 'Done', onclick: () => dlg.close() })),
  );
  drawScreens();
  drawClicker();
  drawOffline();
  dlg.showModal();
}
