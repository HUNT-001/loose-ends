import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('puts deadlines on the calendar, and only ever touches its own events', async (t) => {
  process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'cal-'));
  const seen = []; let missing = false;
  const gw = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    const send = (code, v) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(v)), m = b ? JSON.parse(b) : {};
    if (req.url === '/list') return send(200, { connected: [{ provider: 'google_workspace', name: 'Google Workspace', gateway_base_url: `http://127.0.0.1:${gw.address().port}/v1/gateway/google_workspace/c1` }] });
    if (!req.url.endsWith('/c1/calendar')) return send(404, { error: 'no such path' });
    assert.equal(req.headers.authorization, undefined);
    if (m.method === 'tools/list') return send(200, { jsonrpc: '2.0', id: 1, result: { tools: [{ name: 'create_event' }] } });
    seen.push(m.params);
    const out = missing ? { isError: true, content: [{ type: 'text', text: 'Event not found' }] } : { content: [{ type: 'text', text: JSON.stringify({ id: 'e1' }) }] };
    res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result: out })}\n\n`);
  });
  await new Promise((r) => gw.listen(0, '127.0.0.1', r)); t.after(() => { gw.close(); gw.closeAllConnections(); });
  process.env.GATEWAY_BASE = `http://127.0.0.1:${gw.address().port}`;
  const { sync, stamp, check } = await import('../lib/calendar.js'), agent = await import('../lib/agent.js');
  assert.equal(stamp(Date.parse('2027-01-02T08:00:00Z'), -330), '2027-01-02T13:30:00+05:30');
  assert.equal(stamp(Date.parse('2027-01-02T08:00:00Z'), 300), '2027-01-02T03:00:00-05:00');
  const s = agent.blank(), add = (id, x = {}) => { const p = { id, what: `Send ${id}`, who: 'Leo', quote: "I'll <b>send</b> it", knit: 'X', state: 'open', moves: 0, due: Date.now() + 9e7, ...x }; s.promises.push(p); return p; };
  const p = add('a'); add('old', { due: Date.now() - 1e6 }); add('done', { state: 'kept' });
  assert.equal(await sync(s), 1, 'only the open one that is still ahead'); assert.equal(await sync(s), 0, 'nothing changed, nothing sent');
  const made = seen[0].arguments;
  assert.equal(seen[0].name, 'create_event'); assert.equal(made.notificationLevel, 'NONE'); assert.ok(!made.attendees); assert.ok(!made.description.includes('<b>'));
  assert.equal(Date.parse(made.endTime), Math.floor(p.due / 1000) * 1000);
  p.due += 3.6e6; await sync(s); assert.equal(seen.at(-1).name, 'update_event'); assert.equal(seen.at(-1).arguments.eventId, 'e1');
  p.state = 'kept'; await sync(s); assert.match(seen.at(-1).arguments.summary, /Kept/); assert.equal(seen.at(-1).arguments.useDefaultReminders, false);
  missing = true; p.what = 'New name'; await sync(s); const n = seen.length; p.what = 'Again'; assert.equal(await sync(s), 0); assert.equal(seen.length, n, 'an event the owner deleted stays deleted');
  missing = false; const q = add('b'); await sync(s); q.state = 'dropped'; await sync(s); assert.equal(seen.at(-1).name, 'delete_event'); assert.ok(!s.calendar.events.b);
  const r = add('c'); await sync(s); s.promises = s.promises.filter((x) => x !== r); await sync(s); assert.equal(seen.at(-1).name, 'delete_event');
  assert.match(await check(-330), /removed it, through \/calendar$/);
});
