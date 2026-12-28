// The sweater's memory of how you actually do. Counted from settled promises,
// no model involved. A group needs at least three to say anything about it.
import { toWall } from './when.js';

const MIN = 3;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const settled = (s) => [...(s.history || []), ...s.promises.filter((p) => p.state === 'kept' || p.state === 'dropped')];
const onTime = (p) => p.state === 'kept' && p.closed <= p.due;
const weekday = (p, tz) => DAYS[new Date(toWall(p.due, tz)).getUTCDay()];
const tally = (list) => ({ n: list.length, good: list.filter(onTime).length });
const mine = (s, p) => {
  const all = settled(s), who = (p.who || '').toLowerCase(), day = weekday(p, s.tz);
  return [
    who && { label: `for ${p.who}`, ...tally(all.filter((x) => (x.who || '').toLowerCase() === who)) },
    { label: `due on a ${day}`, ...tally(all.filter((x) => weekday(x, s.tz) === day)) },
  ].filter(Boolean);
};

// Why this one is likely to slip, or ''.
export function risk(s, p) {
  const bad = mine(s, p).find((g) => g.n >= MIN && g.good / g.n < 0.5);
  return bad ? `Only ${bad.good} of your last ${bad.n} promises ${bad.label} were on time.` : '';
}

export function insights(s) {
  const all = settled(s);
  if (all.length < MIN) return [];
  const t = tally(all), out = [`You kept ${t.good} of ${t.n} promises on time.`];
  const groups = new Map();
  const add = (label, p) => groups.set(label, [...(groups.get(label) || []), p]);
  for (const p of all) { if (p.who) add(`For ${p.who}`, p); add(`Due on a ${weekday(p, s.tz)}`, p); }
  const worst = [...groups].map(([label, list]) => ({ label, ...tally(list) })).filter((g) => g.n >= MIN).sort((a, b) => a.good / a.n - b.good / b.n);
  for (const g of worst.slice(0, 3)) out.push(`${g.label}: ${g.good} of ${g.n} on time.`);
  return out;
}
