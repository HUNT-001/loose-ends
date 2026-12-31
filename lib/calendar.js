// Google Calendar: each promise's deadline, on the owner's own calendar, with
// reminders. It goes through the Sprites Google Workspace connector, which
// passes calls on to Google's own Calendar MCP server.
// One way only. It touches nothing but the events it made, and invites nobody.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { call } from './gateway.js';
import { note } from './agent.js';
import { DIR } from './store.js';

const MAX = 10, HALF = 30 * 60_000;
// Fly does not document the path to the calendar, so try the likely ones.
// data/calendar-path.txt, if there is one, settles it.
const PATHS = ['/calendar/mcp/v1', '/calendar/mcp', '/calendar', '/calendarmcp/mcp/v1', '/calendarmcp.googleapis.com/mcp/v1', '/mcp/calendar', '/mcp/v1/calendar', '/mcp/v1', '/mcp', ''];
let path = null;

async function rpc(at, method, params) {
  const r = await call('google_workspace', at, { json: { jsonrpc: '2.0', id: 1, method, params }, headers: { accept: 'application/json, text/event-stream' }, timeout: 20_000 });
  const text = await r.text(), data = text.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim());
  let msg; try { msg = JSON.parse(data.at(-1) || text); } catch { throw new Error(`the calendar did not answer in JSON: ${text.slice(0, 80)}`); }
  if (msg.error) throw new Error(`Google Calendar: ${String(msg.error.message).slice(0, 200)}`);
  return msg.result || {};
}
export async function find() {
  if (path !== null) return path;
  let own = ''; try { own = readFileSync(join(DIR, 'calendar-path.txt'), 'utf8').trim().replace(/\/+$/, ''); } catch { /* none given */ }
  const tried = [];
  for (const at of own ? [own] : PATHS) {
    try {
      const { tools = [] } = await rpc(at, 'tools/list', {});
      if (tools.some((t) => t.name === 'create_event')) return (path = at);
      tried.push(`${at || '/'} has no calendar`);
    } catch (e) { tried.push(`${at || '/'} ${e.status || ''} ${e.message.replace(/^google_workspace answered \d+: /, '').slice(0, 90)}`); }
  }
  throw new Error(`could not find the calendar behind this connector. Tried:\n       ${tried.join('\n       ')}`);
}
async function tool(name, args) {
  const r = await rpc(await find(), 'tools/call', { name, arguments: args });
  const text = (r.content || []).map((c) => c.text || '').join('');
  if (r.isError) throw new Error(`Google Calendar: ${text.slice(0, 200)}`);
  if (r.structuredContent) return r.structuredContent;
  try { return JSON.parse(text || '{}'); } catch { return {}; }
}

// A time with its offset, so it means the same moment in any calendar's zone.
export function stamp(ms, tz) {
  const o = -tz, two = (n) => String(Math.floor(n)).padStart(2, '0');
  return `${new Date(ms + o * 60_000).toISOString().slice(0, 19)}${o < 0 ? '-' : '+'}${two(Math.abs(o) / 60)}:${two(Math.abs(o) % 60)}`;
}
const plain = (s) => String(s || '').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
export function event(p, tz) {
  const box = /^https:/.test(p.draft?.box || '') ? p.draft.box : '', pull = p.draft?.pull?.url || '', gaps = p.draft?.gaps || [];
  return { summary: `${p.state === 'kept' ? '✅ Kept' : '🧶 Due'}: ${p.what}`.slice(0, 200),
    description: [`You said: "${plain(p.quote)}"`, p.who && `To: ${plain(p.who)}`, box && `The finished file: ${plain(box)}`, pull && `The pull request: ${plain(pull)}`,
      gaps.length && `Still needs you: ${plain(gaps.join(', '))}`, 'Added by Loose Ends'].filter(Boolean).join('\n'),
    startTime: stamp(p.due - HALF, tz), endTime: stamp(p.due, tz), visibility: 'private', availability: 'AVAILABILITY_FREE', notificationLevel: 'NONE',
    overrideReminders: p.state === 'open' ? [{ method: 'popup', minutes: 1440 }, { method: 'popup', minutes: 90 }] : [] };
}
const gone = (e) => /not.?found|deleted|\b404\b|\b410\b/i.test(e.message);

// Writes only what changed since last time. Returns how many events it wrote.
export async function sync(s) {
  const c = (s.calendar ??= { events: {} });
  let n = 0;
  for (const p of s.promises) {
    if (n >= MAX) break;
    const had = c.events[p.id];
    if (had ? had.gone || p.state === 'dropped' : p.state !== 'open' || p.due <= Date.now()) continue;
    const e = event(p, s.tz), hash = createHash('sha1').update(JSON.stringify(e)).digest('hex');
    if (had?.hash === hash) continue;
    if (had) {
      const { overrideReminders, ...rest } = e;
      try { await tool('update_event', { eventId: had.id, ...rest, ...(overrideReminders.length ? { overrideReminders } : { useDefaultReminders: false }) }); had.hash = hash; }
      catch (x) { if (!gone(x)) throw x; had.gone = true; } // the owner deleted it, so leave it deleted
    } else {
      const made = await tool('create_event', e), id = made.id || made.event?.id;
      if (!id) throw new Error('Google Calendar did not say which event it made');
      c.events[p.id] = { id, hash };
      note(s, p, 'Put the deadline on your calendar', 'Google Calendar');
    }
    n++;
  }
  for (const [pid, had] of Object.entries(c.events)) { // let go, or never a promise
    const p = s.promises.find((x) => x.id === pid);
    if (n >= MAX || had.gone && p || p && p.state !== 'dropped') continue;
    if (!had.gone) try { await tool('delete_event', { eventId: had.id, notificationLevel: 'NONE' }); } catch (x) { if (!gone(x)) throw x; }
    delete c.events[pid]; n++;
  }
  c.ok = true;
  return n;
}
// For the doctor: make an event, check it landed at the right moment, remove it.
export async function check(tz) {
  const due = Math.ceil(Date.now() / 3_600_000) * 3_600_000 + 86_400_000;
  const made = await tool('create_event', event({ state: 'open', what: 'Loose Ends test (removes itself)', quote: 'test', due }, tz)), e = made.event || made;
  if (!e.id) throw new Error('made a test event, but Google did not say which. Look for "Loose Ends test" tomorrow and delete it');
  await tool('delete_event', { eventId: e.id, notificationLevel: 'NONE' });
  const at = Date.parse(e.start?.dateTime || '');
  if (at && /Z$|[+-]\d\d:\d\d$/.test(e.start.dateTime) && at !== due - HALF) throw new Error(`the test event landed at ${e.start.dateTime} instead of ${stamp(due - HALF, tz)}`);
  return `wrote a test event and removed it, through ${path || '/'}`;
}
