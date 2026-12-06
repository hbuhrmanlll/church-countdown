// Close Jericho, and its other windows close too.
//
// Jericho's own windows are the projector (#output), the stage screen (#stage), and the
// livestream bar (#lower). The main window is anything else (Worship or Timer & Announcements).
//
// How it works: when a main window goes away, it tells the other windows. If it's closing, each
// one asks "is any main window still open?" and closes itself after a short wait if nobody answers.
// If it's only reloading (Update now, go back, F5, Ctrl+R), it says so, and the other windows stay
// up and wait for it to come back. So a reload never blanks the projector in the middle of a service.
// Full screen doesn't matter: a window leaves full screen and then closes.

const CHANNEL = 'jericho-windows';
const CLOSE_WAIT_MS = 2000;   // closing: how long to wait for another main window to answer
const RELOAD_WAIT_MS = 20000; // reloading: how long to wait for the main window to come back
const me = Math.random().toString(36).slice(2);
const isHelper = () => /^#(output|stage|lower)$/.test(location.hash);

let reloading = false;
// Call this right before Jericho reloads itself, so the other windows stay open.
export function markReloading() { reloading = true; }

export function setupWindowLink() {
  if (!('BroadcastChannel' in window)) return;
  const chan = new BroadcastChannel(CHANNEL);
  const send = (type, extra = {}) => { try { chan.postMessage({ type, from: me, ...extra }); } catch { /* ignore */ } };

  // ------------------------------------------------ the main window
  // Say hello when it opens (so a waiting projector knows it came back), answer every "anyone there?",
  // and say goodbye (or "back in a second") when it goes away.
  const hello = () => { if (!isHelper()) send('here'); };
  hello();
  // F5 and Ctrl+R (Cmd+R on a Mac) are reloads, not closes.
  window.addEventListener('keydown', (e) => {
    if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && (e.key === 'r' || e.key === 'R'))) reloading = true;
  }, true);
  window.addEventListener('pagehide', (e) => {
    if (isHelper() || e.persisted) return;
    send(reloading ? 'reloading' : 'closing');
  });
  // A main window that the browser froze and brought back says hello again.
  window.addEventListener('pageshow', (e) => { if (e.persisted) hello(); });

  // ------------------------------------------------ the projector, stage, and livestream windows
  let timer = null;
  let gone = null; // the main window that said it was going away
  const stopWaiting = () => { clearTimeout(timer); timer = null; gone = null; };

  chan.addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.from === me) return;
    if (m.type === 'ping') { hello(); return; }
    if (!isHelper()) return;
    if (m.type === 'here' && m.from !== gone) { stopWaiting(); document.getElementById('jerichoClosedNote')?.remove(); return; }
    if (m.type === 'closing' || m.type === 'reloading') {
      gone = m.from;
      clearTimeout(timer);
      // Ask the others. Any other open main window answers right away.
      send('ping');
      timer = setTimeout(closeMe, m.type === 'reloading' ? RELOAD_WAIT_MS : CLOSE_WAIT_MS);
    }
  });
}

async function closeMe() {
  // Leave full screen first. Some browsers won't close a window while it's full screen.
  const d = document;
  if (d.fullscreenElement || d.webkitFullscreenElement) {
    try {
      await Promise.race([
        Promise.resolve((d.exitFullscreen || d.webkitExitFullscreen).call(d)).catch(() => {}),
        new Promise((r) => setTimeout(r, 800)),
      ]);
    } catch { /* ignore */ }
  }
  // Browsers let a page close a window only when a script opened it. Jericho's buttons open these, so it works.
  // Try a few times in case the browser is still leaving full screen.
  for (let i = 0; i < 4 && !window.closed; i++) {
    try { window.close(); } catch { /* ignore */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  // If the browser still said no (for example, someone typed this page's address into a tab), say so on screen.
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
}
