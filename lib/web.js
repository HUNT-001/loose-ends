// Tavily: the sweater's window onto the web. Used only for public facts a
// budget or plan needs (fares, prices, opening hours), and only after the
// wearer's own files had nothing. Each answer still needs a quote from the
// page, with its link, or it stays a gap.
import { call } from './gateway.js';

const CAP = Number(process.env.LOOSE_ENDS_WEB_PER_DAY || 60);
let used = { day: '', n: 0 };
const site = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'the web'; } };

export async function search(query, k = 3) {
  const day = new Date().toISOString().slice(0, 10);
  if (used.day !== day) used = { day, n: 0 };
  if (used.n >= CAP) return [];
  used.n++;
  const r = await call('tavily', '/search', { json: { query: query.slice(0, 380), max_results: k, search_depth: 'basic' }, timeout: 25_000 });
  const j = await r.json();
  return (j.results || []).filter((x) => x.content && /^https:\/\//.test(x.url))
    .map((x) => ({ id: x.url, file: site(x.url), where: String(x.title || '').slice(0, 80), url: x.url, text: String(x.content).slice(0, 1500), web: true }));
}

// The country to search in, from the wearer's time zone.
const COUNTRY = { '-330': 'India', 0: 'UK', '-60': 'Europe', 300: 'USA', 360: 'USA', 420: 'USA', 480: 'USA', '-480': 'Singapore', '-540': 'Japan', '-600': 'Australia', '-240': 'UAE' };
export const country = (tz) => COUNTRY[String(tz)] || '';

// Shaped like a library, so gaps are filled from the web by the same code,
// with the same quote checks, as from the wearer's files.
export function webLibrary(tz, year) {
  const where = [country(tz), year].filter(Boolean).join(' ');
  return {
    names: () => ['the web'],
    query: (s) => `${s.name} ${s.where.replace(/\b(column|row)\b|"/g, ' ')} ${where}`.replace(/\s+/g, ' ').trim(),
    search: (q, k) => search(q, k),
  };
}
