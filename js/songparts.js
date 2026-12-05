// Guess the parts of a song (Verse 1, Chorus, Bridge...) from words that have no labels,
// like lyrics found online. It looks for the pattern most songs follow:
//   - a part that comes back again and again is the Chorus
//   - a part that always comes right before the Chorus is the Pre-Chorus
//   - the parts in between are Verse 1, Verse 2, ...
//   - a new part late in the song, shaped differently from the verses, is the Bridge
// It's a guess. People can change any label before saving.

export const LABEL_LINE = /^\[?\s*(verse|chorus|refrain|bridge|pre[- ]?chorus|tag|intro|outro|ending|interlude|vamp)\b[^\]]{0,12}\]?\s*:?$/i;
export const PART_NAMES = ['Verse', 'Verse 1', 'Verse 2', 'Verse 3', 'Verse 4', 'Verse 5', 'Verse 6', 'Pre-Chorus', 'Chorus', 'Bridge', 'Tag', 'Intro', 'Ending'];

// Split words into parts: [{ label, lines: [...] }]. A blank line starts a new part.
export function readParts(text) {
  const parts = [];
  let cur = null;
  for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
    const t = raw.trim();
    if (!t) { cur = null; continue; }
    if (!cur) { cur = { label: '', lines: [] }; parts.push(cur); if (LABEL_LINE.test(t)) { cur.label = t.replace(/[[\]:]/g, '').trim(); continue; } }
    cur.lines.push(t);
  }
  return parts.filter((p) => p.lines.length);
}

export function writeParts(parts) {
  return parts.map((p) => (p.label ? p.label + '\n' : '') + p.lines.join('\n')).join('\n\n');
}

const norm = (s) => s.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();

// How alike two parts are, 0 to 1: the share of lines they have in common.
function alike(a, b) {
  const A = a.map(norm).filter(Boolean), B = b.map(norm).filter(Boolean);
  if (!A.length || !B.length) return 0;
  const pool = [...B];
  let same = 0;
  for (const l of A) {
    const i = pool.findIndex((x) => x === l || (x.length > 12 && l.length > 12 && (x.startsWith(l) || l.startsWith(x))));
    if (i >= 0) { same++; pool.splice(i, 1); }
  }
  // A chorus sung twice in one block still counts as the chorus.
  if (Math.min(A.length, B.length) >= 2 && same / Math.min(A.length, B.length) >= 0.8) return Math.max(0.6, same / Math.max(A.length, B.length));
  return same / Math.max(A.length, B.length);
}

// Add labels to unlabeled words. Words that already have labels come back unchanged.
export function guessParts(text) {
  let parts = readParts(text);
  if (parts.some((p) => p.label)) return { text, changed: false };
  // Words pasted with no blank lines (or only one or two) come in as a few huge parts.
  // Cut them where the repeated lines (the chorus) start and stop.
  const total = parts.reduce((n, p) => n + p.lines.length, 0);
  if (total >= 8 && parts.some((p) => p.lines.length >= 8) && parts.length < 4) {
    parts = splitByRepeats(parts.flatMap((p) => p.lines)).map((lines) => ({ label: '', lines }));
  }
  if (parts.length < 2) return { text, changed: false };
  const labels = guessLabels(parts.map((p) => p.lines));
  if (!labels) return { text, changed: false };
  parts.forEach((p, i) => { p.label = labels[i]; });
  return { text: writeParts(parts), changed: true };
}

// lines: array of parts (each an array of lines). Returns a label for each part, or null.
export function guessLabels(blocks) {
  const n = blocks.length;
  // Group parts that are the same (or nearly the same) words.
  const group = new Array(n).fill(-1);
  const groups = [];
  for (let i = 0; i < n; i++) {
    if (group[i] >= 0) continue;
    const g = groups.length;
    groups.push([i]);
    group[i] = g;
    for (let j = i + 1; j < n; j++) if (group[j] < 0 && alike(blocks[i], blocks[j]) >= 0.6) { group[j] = g; groups[g].push(j); }
  }
  const repeated = groups.filter((g) => g.length > 1);
  if (!repeated.length) {
    // Nothing repeats: call them verses (a hymn without a chorus, or a song cut short).
    let v = 0;
    return blocks.map(() => 'Verse ' + ++v);
  }
  // The Chorus: the part that comes back the most. Ties go to the one that starts earlier.
  repeated.sort((a, b) => b.length - a.length || a[0] - b[0]);
  const chorus = repeated[0];
  const label = new Array(n).fill('');
  for (const i of chorus) label[i] = 'Chorus';
  const firstChorus = chorus[0];
  const secondChorus = chorus[1];
  // Other parts that repeat.
  for (const g of repeated.slice(1)) {
    const beforeChorus = g.every((i) => label[i + 1] === 'Chorus');
    if (beforeChorus) { for (const i of g) label[i] = 'Pre-Chorus'; continue; }
    // Comes back only late in the song: the Bridge. Otherwise treat it as a second chorus part.
    const late = g[0] > secondChorus;
    for (const i of g) label[i] = late ? 'Bridge' : 'Chorus';
  }
  // Parts that show up once.
  const verseSizes = [];
  for (let i = 0; i < n; i++) if (!label[i] && i < secondChorus) verseSizes.push(blocks[i].length);
  const typical = verseSizes.length ? mode(verseSizes) : 0;
  let verse = 0;
  let hasBridge = label.includes('Bridge');
  for (let i = 0; i < n; i++) {
    if (label[i]) continue;
    const size = blocks[i].length;
    const afterTwo = i > secondChorus;
    // A short last part after the last chorus: a Tag or ending.
    if (i === n - 1 && i > chorus[chorus.length - 1] && size <= 2 && afterTwo) { label[i] = 'Tag'; continue; }
    // A short first part before any verse that isn't the chorus: an Intro.
    if (i === 0 && i < firstChorus && size <= 2 && n > 4 && blocks[1] && blocks[1].length > size) { label[i] = 'Intro'; continue; }
    // A new part late in the song that's shaped differently from the verses: the Bridge.
    if (afterTwo && !hasBridge && typical && size !== typical) { label[i] = 'Bridge'; hasBridge = true; continue; }
    label[i] = 'Verse ' + ++verse;
  }
  // If there's only one verse, "Verse" reads better than "Verse 1".
  if (verse === 1) for (let i = 0; i < n; i++) if (label[i] === 'Verse 1') label[i] = 'Verse';
  return label;
}

// One long run of lines: find the longest set of lines that comes back (the chorus),
// cut before and after each time it shows up, then cut what's left into stanzas of
// about four lines.
export function splitByRepeats(lines) {
  const L = lines.map(norm);
  const n = L.length;
  // Pick the run that comes back the most times (the chorus is sung most). Ties go to the longer run.
  // Runs of 3+ lines first, so a 2-line hook inside the chorus doesn't win.
  let best = null;
  for (const minLen of [3, 2]) {
    for (let len = Math.min(8, Math.floor(n / 2)); len >= minLen; len--) {
      for (let i = 0; i + len <= n; i++) {
        if (!L[i]) continue;
        const hits = [i];
        for (let j = i + len; j + len <= n; j++) {
          let k = 0;
          while (k < len && L[i + k] === L[j + k]) k++;
          if (k === len) { hits.push(j); j += len - 1; }
        }
        if (hits.length > 1 && (!best || hits.length > best.hits.length)) best = { len, hits };
      }
    }
    if (best) break;
  }
  const cuts = new Set([0, n]);
  if (best) for (const h of best.hits) { cuts.add(h); cuts.add(h + best.len); }
  const marks = [...cuts].sort((a, b) => a - b);
  const out = [];
  for (let m = 0; m < marks.length - 1; m++) {
    const seg = lines.slice(marks[m], marks[m + 1]);
    if (!seg.length) continue;
    const isChorus = best && best.hits.includes(marks[m]);
    if (isChorus || seg.length <= 6) { out.push(seg); continue; }
    const size = seg.length % 4 === 0 || seg.length % 4 >= 3 ? 4 : (seg.length % 3 === 0 ? 3 : 4);
    for (let i = 0; i < seg.length; i += size) out.push(seg.slice(i, i + size));
  }
  return out;
}

function mode(arr) {
  const c = new Map();
  for (const x of arr) c.set(x, (c.get(x) || 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}

// Take the labels off and guess them again.
export function reguess(text) {
  const parts = readParts(text).map((p) => ({ ...p, label: '' }));
  return guessParts(writeParts(parts)).text;
}
