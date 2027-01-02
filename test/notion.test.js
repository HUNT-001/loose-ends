import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { parseList } from '../lib/gateway.js';
import { letter } from '../lib/mail.js';

test('finds a Notion connector made with Custom API, and does not mistake others for it', () => {
  const found = parseList({
    connected: [
      { provider: 'custom_api', name: 'Notion', gateway_base_url: 'http://x/v1/gateway/custom_api/c1' },
      { provider: 'box', name: 'notion backups', gateway_base_url: 'http://x/v1/gateway/box/c2' },
    ],
  });
  assert.deepEqual(found, { notion: 'http://x/v1/gateway/custom_api/c1', box: 'http://x/v1/gateway/box/c2' });
});

test('keeps a Notion board in step, writing only what changed', async (t) => {
  const seen = [];
  const gw = http.createServer(async (req, res) => {
    let b = '';
    for await (const c of req) b += c;
    const send = (code, v) =>
      res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(v));
    const json = b ? JSON.parse(b) : {};
    if (req.url === '/list') {
      return send(200, [
        {
          provider: 'custom_api',
          name: 'Notion',
          gateway_base_url: `http://127.0.0.1:${gw.address().port}/n`,
        },
      ]);
    }
    seen.push({
      url: req.url,
      method: req.method,
      json,
      version: req.headers['notion-version'],
      auth: req.headers.authorization,
    });
    if (req.url === '/n/v1/search') {
      return send(200, {
        results:
          json.filter.value === 'page'
            ? [
                {
                  id: 'home',
                  properties: { title: { type: 'title', title: [{ plain_text: 'Loose Ends' }] } },
                },
              ]
            : [],
      });
    }
    if (req.url === '/n/v1/databases') return send(200, { id: 'db', url: 'https://www.notion.so/db' });
    return send(200, { id: 'page1' });
  });
  await new Promise((r) => gw.listen(0, '127.0.0.1', r));
  t.after(() => {
    gw.close();
    gw.closeAllConnections();
  });
  process.env.GATEWAY_BASE = `http://127.0.0.1:${gw.address().port}`;
  const { sync } = await import('../lib/notion.js');
  const agent = await import('../lib/agent.js');
  const s = agent.blank();
  const p = {
    id: 'a',
    what: 'Send Leo the budget',
    who: 'Leo',
    quote: "I'll send Leo the budget",
    knit: 'LEO',
    state: 'open',
    moves: 0,
    due: Date.now() + 9e6,
  };
  s.promises.push(p);
  assert.equal(await sync(s), 1);
  assert.equal(await sync(s), 0, 'nothing changed, nothing sent');
  assert.equal(seen.at(-1).json.properties.Status.select.name, 'To do');
  assert.equal(s.notion.url, 'https://www.notion.so/db');
  agent.settle(s, p, 'keep', 0, { real: false });
  assert.equal(await sync(s), 1);
  assert.equal(seen.at(-1).method, 'PATCH');
  assert.equal(seen.at(-1).json.properties.Status.select.name, 'Kept');
  s.promises = [];
  await sync(s);
  assert.equal(seen.at(-1).json.archived, true);
  assert.ok(
    seen.every((x) => x.version && !x.auth),
    'no credential ever leaves this machine',
  );
});

test('the email is clear about what is done and what is needed', () => {
  const p = {
    what: 'Send Leo the Goa budget',
    who: 'Leo',
    knit: 'X',
    draft: {
      late: false,
      text: 'Hi Leo,\n\n[gap: your name]',
      gaps: ['your city'],
      checks: ['Food: about 4,800'],
      file: { name: 'Goa trip budget for Leo.xlsx', ext: 'xlsx' },
      sources: [],
    },
  };
  const a = letter(p);
  console.log(`${a.subject}\n\n${a.text}`);
  assert.equal(a.subject, '🧶 Almost done: Goa trip budget for Leo (I need 2 details from you)');
  p.draft.text = 'Hi Leo';
  p.draft.gaps = [];
  assert.equal(letter(p).subject, '🧶 Finished! Goa trip budget for Leo is ready for you to check');
});
