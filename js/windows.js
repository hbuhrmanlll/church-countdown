// Close Jericho, and its other windows close too.
//
// Jericho's own windows are the projector (#output), the stage screen (#stage), and the
// livestream bar (#lower). The main window is anything else (Worship or Timer & Announcements).
//
// How it works: when a main window closes, it tells the other windows "I'm closing". Each one
// asks "is any main window still open?" and waits a few seconds. If no main window answers,
// it closes itself. Waiting matters: a reload (F5, or Update now) also looks like a close for a
// moment, and the reloaded main window answers in time, so the projector stays up mid-service.

const CHANNEL = 'jericho-windows';
const WAIT_MS = 6000;
const me = Math.random().toString(36).slice(2);
const isHelper = () => /^#(output|stage|lower)$/.test(location.hash);

export function setupWindowLink() {
  if (!('BroadcastChannel' in window)) return;
  const chan = new BroadcastChannel(CHANNEL);
  const send = (type, extra = {}) => { try { chan.postMessage({ type, from: me, ...extra }); } catch { /* ignore */ } };

  // ------------------------------------------------ the main window
  // Say hello when it opens (so a waiting projector knows it came back), answer every "anyone there?",
  // and say goodbye when it closes.
  const hello = () => { if (!isHelper()) send('here'); };
  hello();
  window.addEventListener('pagehide', (e) => {
    if (!isHelper() && !e.persisted) send('closing');
  });
  // A main window that the browser froze and brought back says hello again.
  window.addEventListener('pageshow', (e) => { if (e.persisted) hello(); });

  // ------------------------------------------------ the projector, stage, and livestream windows
  let timer = null;
  let gone = null; // the main window that said it was closing
  const stopWaiting = () => { clearTimeout(timer); timer = null; gone = null; };

  chan.addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.from === me) return;
    if (m.type === 'ping') { hello(); return; }
    if (!isHelper()) return;
    if (m.type === 'here' && m.from !== gone) { stopWaiting(); document.getElementById('jerichoClosedNote')?.remove(); return; }
    if (m.type === 'closing') {
      gone = m.from;
      clearTimeout(timer);
      // Ask the others. Any other open main window answers right away.
      send('ping');
      timer = setTimeout(closeMe, WAIT_MS);
    }
  });
}

function closeMe() {
  // Browsers let a page close a window only when a script opened it. Jericho opens these, so it works.
  try { window.close(); } catch { /* ignore */ }
  // If the browser said no (for example, someone opened this page by hand), say so on screen.
  setTimeout(() => {
    if (window.closed || document.getElementById('jerichoClosedNote')) return;
    const note = document.createElement('div');
    note.id = 'jerichoClosedNote';
    note.setAttribute('role', 'status');
    note.textContent = 'Jericho was closed, so this window has nothing to show. You can close it.';
    Object.assign(note.style, {
      position: 'fixed', inset: '0', display: 'grid', placeItems: 'center', padding: '2rem',
      background: '#000', color: '#fff', font: '600 clamp(18px, 3vw, 34px)/1.4 system-ui, sans-serif',
      textAlign: 'center', zIndex: '2147483647',
    });
    document.body.append(note);
  }, 400);
}
