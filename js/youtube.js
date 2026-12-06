// Search YouTube from inside Jericho with the church's own free YouTube key (YouTube Data API v3).
// The key stays on this computer. Videos still play in the regular YouTube player, so a signed-in
// YouTube Premium account on this computer still skips ads.
const API = 'https://www.googleapis.com/youtube/v3/search';

const decode = (s) => {
  const t = document.createElement('textarea');
  t.innerHTML = String(s || '');
  return t.value;
};
export const cleanKey = (k) => String(k || '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 100);

// Returns [{ id, title, channel, thumb }]. Throws Error('key' | 'quota' | 'site' | 'net').
export async function searchYouTube(key, q, max = 8) {
  const url = new URL(API);
  url.search = new URLSearchParams({
    part: 'snippet', type: 'video', videoEmbeddable: 'true', safeSearch: 'moderate',
    maxResults: String(max), q: String(q).slice(0, 120), key: cleanKey(key),
  }).toString();
  let res;
  try { res = await fetch(url, { referrerPolicy: 'strict-origin-when-cross-origin' }); } catch { throw new Error('net'); }
  let body = null;
  try { body = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    const why = body?.error?.errors?.[0]?.reason || body?.error?.status || '';
    if (/quota|rateLimit/i.test(why)) throw new Error('quota');
    if (/referer|ipRefer|forbidden|accessNotConfigured|SERVICE_DISABLED/i.test(why) || res.status === 403) throw new Error(/accessNotConfigured|SERVICE_DISABLED/i.test(why) ? 'off' : 'site');
    throw new Error('key');
  }
  return (body?.items || []).filter((x) => /^[\w-]{11}$/.test(x?.id?.videoId || '')).map((x) => ({
    id: x.id.videoId,
    title: decode(x.snippet?.title).slice(0, 140),
    channel: decode(x.snippet?.channelTitle).slice(0, 80),
    thumb: `https://i.ytimg.com/vi/${x.id.videoId}/mqdefault.jpg`,
  }));
}

export function ytErrorText(e) {
  switch (e?.message) {
    case 'quota': return 'Today’s free YouTube searches are used up (about 100 a day). They come back after midnight Pacific time. You can still press Search on YouTube.';
    case 'off': return 'YouTube Data API v3 isn’t turned on for this key yet. Go back to step 3 in Settings → YouTube search and press Enable.';
    case 'site': return 'YouTube turned the key down for this website. In Google Cloud, check the key’s restrictions (step 5), or remove the website restriction.';
    case 'net': return 'No internet right now, so YouTube can’t be searched.';
    default: return 'That key didn’t work. Copy it again from Google Cloud and paste it in Settings → YouTube search.';
  }
}

// Without a key: open YouTube's own search in a new tab.
export const youtubeSearchUrl = (q) => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(String(q || '').trim() || 'worship');

// The video's name from its link, no key needed (YouTube's oEmbed). Returns '' if it can't tell.
export async function youtubeTitle(id) {
  if (!/^[\w-]{11}$/.test(id || '')) return '';
  try {
    const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id), { credentials: 'omit' });
    if (!r.ok) return '';
    const j = await r.json();
    return typeof j.title === 'string' ? j.title.slice(0, 140) : '';
  } catch { return ''; }
}
