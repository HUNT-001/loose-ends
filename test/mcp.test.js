import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeGateway } from './fake-gateway.js';

test('MCP: only the owner gets in, and every tool works', async (t) => {
  const gw = await fakeGateway((req) => {
    const sys = req.messages[0].content;
    if (/Find every commitment/.test(sys)) {
      return JSON.stringify({
        promises: [
          {
            what: 'Send Maya the photos',
            who: 'Maya',
            due: '2031-01-09T18:00',
            quote: "I'll send Maya the photos",
            knit: 'MAYA',
            motif: 'gift',
          },
        ],
        say: 'Itchy.',
      });
    }
    return 'Hi Maya, here are the photos.';
  });
  process.env.GATEWAY_BASE = gw.base;
  process.env.PORT = '0';
  process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'le-mcp-'));
  const { server } = await import('../server.js');
  if (!server.listening) await new Promise((r) => server.once('listening', r));
  t.after(() => {
    server.close();
    server.closeAllConnections();
    gw.close();
  });
  const url = `http://127.0.0.1:${server.address().port}/mcp`;
  const key = readFileSync(join(process.env.DATA_DIR, 'owner.key'), 'utf8');
  let n = 0;
  const rpc = async (method, params, auth = key) => {
    const r = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(auth ? { authorization: `Bearer ${auth}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params }),
    });
    return { status: r.status, body: r.status === 200 ? await r.json() : null };
  };
  const call = async (name, args) => (await rpc('tools/call', { name, arguments: args })).body.result;

  assert.equal((await rpc('initialize', {})).status, 200);
  assert.equal((await rpc('tools/list', {}, null)).status, 401);
  assert.equal((await rpc('tools/list', {}, 'wrong-key')).status, 401);
  assert.equal((await fetch(url)).status, 405);
  const init = (
    await rpc('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 't', version: '1' },
    })
  ).body.result;
  assert.equal(init.protocolVersion, '2025-03-26');
  assert.equal(init.serverInfo.name, 'loose-ends');
  const note = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
  });
  assert.equal(note.status, 202);
  assert.deepEqual(
    (await rpc('tools/list')).body.result.tools.map((x) => x.name),
    ['list_promises', 'get_promise', 'add_promises', 'do_the_work', 'settle_promise', 'search_my_files'],
  );

  const added = (await call('add_promises', { text: "I'll send Maya the photos" })).structuredContent.added;
  assert.equal(added.length, 1);
  assert.equal(added[0].their_words, "I'll send Maya the photos");
  const id = added[0].id;
  assert.equal((await call('list_promises', {})).structuredContent.promises[0].id, id);
  assert.equal((await call('do_the_work', { promise_id: id })).structuredContent.started, true);
  let got;
  for (let i = 0; i < 50 && !got?.work; i++) {
    await new Promise((r) => setTimeout(r, 100));
    got = (await call('get_promise', { promise_id: id })).structuredContent;
  }
  assert.match(got.work.note_or_message, /photos/);
  assert.ok(got.timeline.length >= 2, 'each promise keeps its own timeline');
  const bad = await call('settle_promise', { promise_id: id, action: 'move', new_due: 'friday' });
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /YYYY-MM-DDTHH:MM/, 'a clear reason, not a crash');
  assert.equal(
    (await call('settle_promise', { promise_id: id, action: 'kept' })).structuredContent.promise.state,
    'kept',
  );
  const missing = await call('get_promise', { promise_id: 'nope' });
  assert.equal(missing.isError, true);
  assert.match(missing.content[0].text, /No promise has the id nope/);
  assert.equal((await call('search_my_files', { query: 'hotel' })).structuredContent.files.length, 0);
  assert.equal(
    JSON.parse(readFileSync(join(process.env.DATA_DIR, 'sweater.json'), 'utf8')).promises[0].state,
    'kept',
    'saved to disk',
  );
  assert.equal((await rpc('nope/nope')).body.error.code, -32601);
});
