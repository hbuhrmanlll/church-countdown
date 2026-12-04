// A small reader for .zip files (a PowerPoint file is a zip inside).
// Uses the browser's own unzip (DecompressionStream), so nothing is downloaded.

export async function readZip(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // The end record sits in the last 64 KB.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw Object.assign(new Error('That file isn’t a PowerPoint file, or it’s damaged.'), { friendly: true });
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const entries = new Map();
  const dec = new TextDecoder();
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const usize = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true);
    const elen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nlen));
    entries.set(name, { method, csize, usize, local });
    p += 46 + nlen + elen + clen;
  }
  if (!entries.size) throw Object.assign(new Error('That file looks empty or damaged.'), { friendly: true });

  async function bytes(name) {
    const e = entries.get(name);
    if (!e) return null;
    if (e.usize > 200 * 1024 * 1024) throw Object.assign(new Error('A file inside is too big to open.'), { friendly: true });
    const start = e.local + 30 + dv.getUint16(e.local + 26, true) + dv.getUint16(e.local + 28, true);
    const raw = buf.subarray(start, start + e.csize);
    if (e.method === 0) return raw;
    if (e.method !== 8) throw Object.assign(new Error('This file uses a kind of compression Jericho can’t open.'), { friendly: true });
    const out = new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')));
    return new Uint8Array(await out.arrayBuffer());
  }
  return {
    has: (name) => entries.has(name),
    names: () => [...entries.keys()],
    bytes,
    text: async (name) => { const b = await bytes(name); return b ? dec.decode(b) : null; },
  };
}
