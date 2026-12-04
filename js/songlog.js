// Song use log for CCLI reporting. Each time a song goes on the projector,
// Jericho notes the date. A song shown many times on one day counts once.
// Everything stays on this computer.
const KEY = 'kairos.songlog.v1';
const MAX = 6000;

const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local time
const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001F\u007F]/g, ' ').slice(0, max) : '');

export function cleanLog(input) {
  const list = Array.isArray(input) ? input : [];
  return list.slice(-MAX).filter((x) => x && typeof x === 'object' && /^\d{4}-\d\d-\d\d$/.test(x.d)).map((x) => ({
    d: x.d,
    id: str(x.id, 24),
    t: str(x.t, 100),
    a: str(x.a, 200),
    c: str(x.c, 20).replace(/[^0-9]/g, ''),
  }));
}

let LOG = null;
export function songLog() {
  if (!LOG) {
    try { LOG = cleanLog(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch { LOG = []; }
  }
  return LOG;
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(LOG)); } catch { /* full: the log is a nice-to-have */ }
}

export function setSongLog(list) { LOG = cleanLog(list); save(); }

// Add songs from a backup without counting the same day twice.
export function mergeSongLog(list) {
  const log = songLog();
  const seen = new Set(log.map((x) => x.d + '|' + x.id));
  for (const x of cleanLog(list)) if (!seen.has(x.d + '|' + x.id)) { log.push(x); seen.add(x.d + '|' + x.id); }
  log.sort((a, b) => a.d.localeCompare(b.d));
  LOG = log.slice(-MAX);
  save();
}

export function logSongUse(song) {
  if (!song || !song.title) return;
  const d = today();
  const log = songLog();
  if (log.some((x) => x.d === d && x.id === song.id)) return;
  log.push({ d, id: song.id, t: song.title, a: song.author || song.artist || '', c: song.ccli || '' });
  if (log.length > MAX) log.splice(0, log.length - MAX);
  save();
}

// Songs used between two dates (YYYY-MM-DD, both included), most used first.
export function songReport(from, to) {
  const rows = new Map();
  for (const x of songLog()) {
    if (x.d < from || x.d > to) continue;
    const r = rows.get(x.id) || { title: x.t, author: x.a, ccli: x.c, count: 0, last: '' };
    r.count++;
    if (x.d > r.last) { r.last = x.d; r.title = x.t; r.author = x.a; r.ccli = x.c || r.ccli; }
    rows.set(x.id, r);
  }
  return [...rows.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
}

// A spreadsheet file (CSV) that opens in Excel or Google Sheets.
export function reportCsv(rows, from, to) {
  // A leading = + - @ can make a spreadsheet run a formula, so those cells get a ' first.
  const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const lines = [['Song', 'Writers', 'CCLI Song #', 'Times used', 'Last used'].map(cell).join(',')];
  for (const r of rows) lines.push([r.title, r.author, r.ccli, r.count, r.last].map(cell).join(','));
  lines.push('', cell(`Song use from ${from} to ${to}. Each song counts once per day it was shown.`));
  return lines.join('\r\n');
}

export { today };
