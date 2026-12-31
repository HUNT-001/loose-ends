// Phone alerts, through the Sprites Pushover connector. Only the owner's own
// phone, and only three kinds: work is finished, a deadline is close, and a
// promise has just gone late. At night they arrive without a sound.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { call } from './gateway.js';
import { clock, isOpen, note } from './agent.js';
import { DIR } from './store.js';
import { toWall, HOUR } from './when.js';

const SOON = 2 * HOUR, MAX = 3;
// Who to alert. It is not a password, but it is private, so it stays out of the code.
export function phone() {
  try { return readFileSync(join(DIR, 'pushover-user.txt'), 'utf8').match(/\b[A-Za-z0-9]{30}\b/)?.[0] || ''; } catch { return ''; }
}
const post = async (path, json) => (await call('pushover', path, { json, timeout: 15_000 })).json();
const send = (m) => post('/1/messages.json', { user: phone(), ...m, title: m.title.slice(0, 250), message: m.message.slice(0, 1000) });
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const at = (ms, tz) => { const d = new Date(toWall(ms, tz)), h = d.getUTCHours(), m = d.getUTCMinutes(); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`; };

// What each promise has to say right now. The key changes when there is news.
export function news(p, now, tz) {
  const out = [], d = p.draft, gaps = d?.gaps?.length || 0, to = p.who ? ` for ${p.who}` : '';
  if (!isOpen(p)) return out;
  if (now > p.due) out.push({ key: `late ${p.due}`, title: '🧶 I am unravelling!', sound: 'falling',
    message: `"${p.what}" was due ${now - p.due < 20 * HOUR ? `at ${at(p.due, tz)}` : `${many(Math.max(1, Math.round((now - p.due) / (24 * HOUR))), 'day')} ago`}. ${d?.file ? 'The work is done, so you only have to check it and send it.' : d ? 'There is a draft ready for you.' : 'Send it now, move it, or tell them the truth.'}` });
  else if (p.due - now < SOON) out.push({ key: `soon ${p.due}`, title: `⏰ Due in ${many(Math.max(1, Math.round((p.due - now) / 60_000)), 'minute')}`, sound: 'pushover',
    message: `${p.what}. ${d ? gaps ? `The work is done, but it needs ${many(gaps, 'detail')} from you.` : 'The work is ready for you to send.' : 'I have not finished this one yet.'}` });
  if (d && !d.late) out.push({ key: `done ${d.at}`, title: '✅ Finished, ready to check', sound: 'magic',
    message: d.pull ? `I opened a pull request: ${p.what}. Only you can merge it.` : `${d.file ? d.file.name : `The message${to}`} is ready.${gaps ? ` It needs ${many(gaps, 'detail')} from you: ${d.gaps.slice(0, 3).join(', ')}.` : ' Check it, then send it.'}`,
    link: d.pull?.url });
  return out;
}

export async function alerts(s, site = '', mark = () => {}) {
  if (!phone()) return 0;
  const now = clock(s), hour = new Date(toWall(now, s.tz)).getUTCHours(), quiet = hour >= 22 || hour < 8;
  const all = s.promises.flatMap((p) => news(p, now, s.tz).map((x) => ({ p, ...x, id: `${p.id} ${x.key}` })));
  const first = !s.push, live = new Set(all.map((x) => x.id));
  s.push = { told: first ? [...live] : s.push.told.filter((id) => live.has(id)) }; // old news is not news
  let n = 0;
  for (const x of all) {
    if (s.push.told.includes(x.id) || n >= MAX) continue;
    const url = x.link || site;
    try {
      await send({ title: x.title, message: x.message, sound: x.sound, ...(quiet ? { priority: -1 } : {}), ...(url ? { url, url_title: x.link ? 'Review it on GitHub' : 'Open the sweater' } : {}) });
      mark(x.p);
      note(s, x.p, `Sent an alert to your phone: "${x.title.replace(/^\P{L}+/u, '')}"`, 'Pushover');
    } catch (e) {
      if (!(e.status >= 400 && e.status < 500 && e.status !== 429)) throw e;
      console.error('[push] refused:', e.message); // the same message would be refused again
    }
    s.push.told.push(x.id); n++;
  }
  return first ? 1 : n;
}
// For the doctor.
export async function check() {
  const user = phone();
  if (!user) throw new Error('connected, but it does not know your phone yet. Put your Pushover user key in data/pushover-user.txt');
  const v = await post('/1/users/validate.json', { user });
  await send({ title: '🧶 Hello from your sweater', message: 'I can reach your phone now. I will only do it when it matters.', sound: 'magic' });
  return `sent an alert to ${v.devices?.length ? v.devices.join(', ') : 'your phone'}`;
}
