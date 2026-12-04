// Bible verses for the Schedule. Free versions (BSB, WEB, KJV) come from the
// Free Use Bible API with no account. With a free API.Bible key (Settings),
// licensed versions the church picked there (like the NLT) work too.
// Typing or pasting your own words always works, even with no internet.

export const FREE_VERSIONS = [
  { id: 'BSB', abbr: 'BSB', name: 'Berean Standard Bible' },
  { id: 'ENGWEBP', abbr: 'WEB', name: 'World English Bible' },
  { id: 'eng_kjv', abbr: 'KJV', name: 'King James Version' },
];

// USFM book codes, names, and the short forms people type.
const BOOKS = [
  ['GEN', 'Genesis', 'gen ge gn'], ['EXO', 'Exodus', 'exod ex exo'], ['LEV', 'Leviticus', 'lev le lv'], ['NUM', 'Numbers', 'num nu nm nb'],
  ['DEU', 'Deuteronomy', 'deut de dt'], ['JOS', 'Joshua', 'josh jos jsh'], ['JDG', 'Judges', 'judg jdg jg jdgs'], ['RUT', 'Ruth', 'rth ru'],
  ['1SA', '1 Samuel', '1sam 1sa 1sm'], ['2SA', '2 Samuel', '2sam 2sa 2sm'], ['1KI', '1 Kings', '1kgs 1ki 1kin'], ['2KI', '2 Kings', '2kgs 2ki 2kin'],
  ['1CH', '1 Chronicles', '1chr 1ch 1chron'], ['2CH', '2 Chronicles', '2chr 2ch 2chron'], ['EZR', 'Ezra', 'ezr'], ['NEH', 'Nehemiah', 'neh ne'],
  ['EST', 'Esther', 'esth es'], ['JOB', 'Job', 'jb'], ['PSA', 'Psalms', 'psalm ps psa pss psm'], ['PRO', 'Proverbs', 'prov pr prv pro'],
  ['ECC', 'Ecclesiastes', 'eccl ecc ec qoh'], ['SNG', 'Song of Songs', 'song of solomon song sos ss sng canticles'], ['ISA', 'Isaiah', 'isa is'],
  ['JER', 'Jeremiah', 'jer je jr'], ['LAM', 'Lamentations', 'lam la'], ['EZK', 'Ezekiel', 'ezek eze ezk'], ['DAN', 'Daniel', 'dan da dn'],
  ['HOS', 'Hosea', 'hos ho'], ['JOL', 'Joel', 'jl joe'], ['AMO', 'Amos', 'am amo'], ['OBA', 'Obadiah', 'obad ob oba'], ['JON', 'Jonah', 'jnh jon'],
  ['MIC', 'Micah', 'mic mc'], ['NAM', 'Nahum', 'nah na'], ['HAB', 'Habakkuk', 'hab hb'], ['ZEP', 'Zephaniah', 'zeph zep zp'],
  ['HAG', 'Haggai', 'hag hg'], ['ZEC', 'Zechariah', 'zech zec zc'], ['MAL', 'Malachi', 'mal ml'],
  ['MAT', 'Matthew', 'matt mt mat'], ['MRK', 'Mark', 'mrk mk mar mr'], ['LUK', 'Luke', 'luk lk lu'], ['JHN', 'John', 'jhn jn joh'],
  ['ACT', 'Acts', 'act ac'], ['ROM', 'Romans', 'rom ro rm'], ['1CO', '1 Corinthians', '1cor 1co'], ['2CO', '2 Corinthians', '2cor 2co'],
  ['GAL', 'Galatians', 'gal ga'], ['EPH', 'Ephesians', 'eph ephes'], ['PHP', 'Philippians', 'phil php pp'], ['COL', 'Colossians', 'col co'],
  ['1TH', '1 Thessalonians', '1thess 1th 1thes'], ['2TH', '2 Thessalonians', '2thess 2th 2thes'], ['1TI', '1 Timothy', '1tim 1ti 1tm'],
  ['2TI', '2 Timothy', '2tim 2ti 2tm'], ['TIT', 'Titus', 'tit ti'], ['PHM', 'Philemon', 'philem phm pm'], ['HEB', 'Hebrews', 'heb he'],
  ['JAS', 'James', 'jas jm jam'], ['1PE', '1 Peter', '1pet 1pe 1pt'], ['2PE', '2 Peter', '2pet 2pe 2pt'], ['1JN', '1 John', '1jn 1jo 1john'],
  ['2JN', '2 John', '2jn 2jo 2john'], ['3JN', '3 John', '3jn 3jo 3john'], ['JUD', 'Jude', 'jud jd'], ['REV', 'Revelation', 'rev re rv revelations'],
];
const key = (s) => s.toLowerCase().replace(/^(i{1,3})\s+/, (m, r) => r.length + '').replace(/^(first|second|third)\s+/, (m, w) => ({ first: '1', second: '2', third: '3' })[w]).replace(/[^a-z0-9]/g, '');
const LOOKUP = new Map();
for (const [code, name, alts] of BOOKS) {
  LOOKUP.set(key(name), { code, name });
  for (const a of alts.split(' ')) LOOKUP.set(key(a), { code, name });
}

// "John 3:16-18", "Ps 23", "1 Cor 13:4-7", "Romans 8:28" → { code, name, ch, v1, v2 }
export function parseRef(input) {
  const m = /^\s*((?:[1-3]|i{1,3}|first|second|third)?\s*[a-z][a-z .]*?)\s*(\d{1,3})(?:\s*[:.]\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?)?\s*$/i.exec(String(input || ''));
  if (!m) return null;
  const book = LOOKUP.get(key(m[1]));
  if (!book) return null;
  const ch = Number(m[2]);
  const v1 = m[3] ? Number(m[3]) : 0;
  const v2 = m[4] ? Number(m[4]) : v1;
  if (!ch || (v1 && v2 < v1)) return null;
  return { ...book, ch, v1, v2 };
}

export function refLabel(r) {
  if (!r) return '';
  const book = r.code === 'PSA' ? 'Psalm' : r.name;
  return `${book} ${r.ch}${r.v1 ? ':' + r.v1 + (r.v2 > r.v1 ? '–' + r.v2 : '') : ''}`;
}

async function getJson(url, headers) {
  if (!navigator.onLine) throw new Error('offline');
  let res;
  try { res = await fetch(url, { headers }); } catch { throw new Error('network'); }
  if (res.status === 401 || res.status === 403) throw new Error('key');
  if (res.status === 404) throw new Error('notfound');
  if (res.status === 429) throw new Error('busy');
  if (!res.ok) throw new Error('network');
  return res.json();
}

// Free versions: get the chapter, keep the verses asked for.
async function freeVerses(version, r) {
  const data = await getJson(`https://bible.helloao.org/api/${encodeURIComponent(version)}/${r.code}/${r.ch}.simple.json`);
  const out = [];
  for (const c of (data && data.chapter && Array.isArray(data.chapter.content)) ? data.chapter.content : []) {
    if (!c || c.type !== 'verse') continue;
    const n = Number(c.number);
    if (r.v1 && (n < r.v1 || n > r.v2)) continue;
    const t = String(c.text || '').replace(/\s+/g, ' ').trim();
    if (t) out.push({ n, t });
  }
  return { verses: out, copyright: '' };
}

// API.Bible (with the church's own free key).
export async function listKeyBibles(apiKey) {
  const data = await getJson('https://rest.api.bible/v1/bibles?language=eng', { 'api-key': apiKey });
  return (Array.isArray(data && data.data) ? data.data : []).map((b) => ({ id: String(b.id || ''), abbr: String(b.abbreviationLocal || b.abbreviation || '').slice(0, 20), name: String(b.nameLocal || b.name || '').slice(0, 100) }))
    .filter((b) => /^[\w-]{4,40}$/.test(b.id));
}

async function keyVerses(apiKey, bibleId, r) {
  const pid = r.v1 ? `${r.code}.${r.ch}.${r.v1}-${r.code}.${r.ch}.${r.v2}` : `${r.code}.${r.ch}`;
  const q = 'content-type=text&include-notes=false&include-titles=false&include-chapter-numbers=false&include-verse-numbers=true&include-verse-spans=false';
  const data = await getJson(`https://rest.api.bible/v1/bibles/${encodeURIComponent(bibleId)}/passages/${encodeURIComponent(pid)}?${q}`, { 'api-key': apiKey });
  const text = String((data && data.data && data.data.content) || '');
  const out = [];
  const parts = text.split(/\[(\d{1,3})\]/);
  for (let i = 1; i < parts.length; i += 2) {
    const t = parts[i + 1].replace(/\s+/g, ' ').trim();
    if (t) out.push({ n: Number(parts[i]), t });
  }
  if (!out.length && text.trim()) out.push({ n: r.v1 || 1, t: text.replace(/\s+/g, ' ').trim() });
  return { verses: out, copyright: String((data && data.data && data.data.copyright) || '').replace(/\s+/g, ' ').trim().slice(0, 300) };
}

// version: { source: 'free' | 'key', id, abbr }
export async function getVerses(version, r, apiKey) {
  if (version.source === 'key') {
    if (!apiKey) throw new Error('key');
    return keyVerses(apiKey, version.id, r);
  }
  return freeVerses(version.id, r);
}

// Turn verses into slide text: a blank line between slides, `per` verses on each.
export function versesToText(verses, per = 1) {
  const blocks = [];
  for (let i = 0; i < verses.length; i += per) blocks.push(verses.slice(i, i + per).map((v) => `${v.n} ${v.t}`).join('\n'));
  return blocks.join('\n\n');
}

export function errorText(e) {
  const m = e && e.message;
  if (m === 'offline') return 'No internet right now. You can type or paste the verses in yourself.';
  if (m === 'key') return 'That Bible key didn’t work. Check it in Settings → Bible verses, or use a free version.';
  if (m === 'notfound') return 'That verse wasn’t found in this version. Check the chapter and verse numbers.';
  if (m === 'busy') return 'The Bible service is busy. Wait a minute and try again.';
  return "Couldn't reach the Bible service. Check the internet, or type the verses in yourself.";
}
