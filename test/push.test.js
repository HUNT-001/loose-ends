import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('alerts the phone once for each piece of news, and never for old news', async (t) => {
  process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'push-'));
  const seen = [];
  let code = 200;
  const gw = http.createServer(async (req, res) => {
    let b = '';
    for await (const c of req) b += c;
    const send = (c, v) => res.writeHead(c, { 'content-type': 'application/json' }).end(JSON.stringify(v));
    if (req.url === '/list') {
      return send(200, [
        {
          provider: 'pushover',
          gateway_base_url: `http://127.0.0.1:${gw.address().port}/v1/gateway/pushover/c1`,
        },
      ]);
    }
    seen.push({ url: req.url, json: JSON.parse(b) });
    assert.equal(req.headers.authorization, undefined);
    return send(code, { status: code === 200 ? 1 : 0, devices: ['pixel'] });
  });
  await new Promise((r) => gw.listen(0, '127.0.0.1', r));
  t.after(() => {
    gw.close();
    gw.closeAllConnections();
  });
  process.env.GATEWAY_BASE = `http://127.0.0.1:${gw.address().port}`;
  const { alerts, check } = await import('../lib/push.js');
  const agent = await import('../lib/agent.js');
  const s = agent.blank();
  const add = (id, due, x = {}) => {
    const p = {
      id,
      what: `Send ${id}`,
      who: 'Leo',
      quote: '',
      state: 'open',
      moves: 0,
      due: Date.now() + due,
      ...x,
    };
    s.promises.push(p);
    return p;
  };
  add('old', -9e7);
  assert.equal(await alerts(s), 0, 'no phone, no alerts');
  await assert.rejects(check(), /pushover-user/);
  writeFileSync(join(process.env.DATA_DIR, 'pushover-user.txt'), `${'u'.repeat(30)}\n`);
  await alerts(s);
  assert.equal(seen.length, 0, 'what was already true is not news');
  const p = add('budget', 9e7);
  await alerts(s);
  assert.equal(seen.length, 0);
  p.draft = { at: 1, text: 'Hi', gaps: ['your city'], file: { name: 'Goa budget.xlsx' } };
  await alerts(s, 'https://x.test');
  await alerts(s, 'https://x.test');
  assert.equal(seen.length, 1, 'once only');
  assert.match(seen[0].json.message, /Goa budget\.xlsx is ready\. It needs 1 detail from you: your city/);
  assert.equal(seen[0].json.url, 'https://x.test');
  assert.ok(!('token' in seen[0].json));
  p.due = Date.now() + 6e5;
  await alerts(s);
  assert.match(seen.at(-1).json.title, /Due in 10 minutes/);
  p.due = Date.now() - 6e4;
  await alerts(s);
  assert.match(seen.at(-1).json.title, /unravelling/);
  p.state = 'kept';
  await alerts(s);
  assert.equal(seen.length, 3);
  const q = add('deck', 6e5);
  code = 400;
  await alerts(s);
  await alerts(s);
  assert.equal(seen.length, 4, 'a refused alert is not repeated');
  q.due += 6e4;
  code = 503;
  await assert.rejects(alerts(s));
  code = 200;
  await alerts(s);
  assert.match(seen.at(-1).json.title, /Due in 11/);
  assert.match(await check(), /pixel/);
});
