import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeGateway } from './fake-gateway.js';
import { fromWall, parseIso, parseWhen } from '../lib/when.js';
import { extractLocally, knitLabel, vet } from '../lib/brain.js';
import { parseList } from '../lib/gateway.js';

const TZ = -330;
const NOW = fromWall(Date.parse('2026-12-26T19:00:00Z'), TZ);
const local = (ms) => new Date(ms - TZ * 60_000).toISOString().slice(0, 16);

test("reads dates in the wearer's own time zone", () => {
  const cases = {
    'by Friday': '2027-01-01T18:00',
    'tomorrow at 9am': '2026-12-27T09:00',
    tonight: '2026-12-26T22:00',
    'in 3 hours': '2026-12-26T22:00',
    'by 5pm': '2026-12-27T17:00',
    'on saturday': '2027-01-02T18:00',
    'by 3rd Jan': '2027-01-03T18:00',
    'Dec 30': '2026-12-30T18:00',
    'next week': '2027-01-02T18:00',
    'in 2 days': '2026-12-28T18:00',
    today: '2026-12-26T21:00',
  };
  for (const [t, want] of Object.entries(cases)) assert.equal(local(parseWhen(t, NOW, TZ)), want, t);
  assert.equal(parseWhen('someday', NOW, TZ), null);
  assert.equal(local(parseIso('2027-01-02', TZ)), '2027-01-02T18:00');
});
test("without a model, finds my promises in a chat and nobody else's", () => {
  const got = extractLocally(
    "Priya: I'll book the hall by Monday\nTanush: I'll send Priya the deck by Friday\nPriya: we should hang out\nTanush: I'll see",
    NOW,
    TZ,
    'Tanush',
  );
  assert.equal(got.length, 1);
  assert.equal(got[0].what, 'Send Priya the deck');
  assert.equal(got[0].who, 'Priya');
  assert.equal(got[0].knit, 'PRIYA DECK');
  assert.equal(extractLocally("I'll pay Leo tomorrow and I'll call grandma on Sunday", NOW, TZ).length, 2);
});
test('throws away promises the model made up', () => {
  const text = "ok I'll send the deck friday";
  const got = vet(
    {
      promises: [
        {
          what: 'Send the deck',
          quote: "I'll send the deck",
          due: '2027-01-01T18:00',
          knit: 'deck',
          motif: 'laptop',
        },
        { what: 'Wire $900', quote: 'I will wire you $900' },
        { what: 'No proof', quote: '' },
      ],
    },
    text,
    NOW,
    TZ,
  );
  assert.deepEqual(
    got.map((p) => p.what),
    ['Send the deck'],
  );
});
test('labels always fit the wool', () => {
  for (const s of ['Priya deck!!', 'supercalifragilistic', '', '日本', 'a b c d e f g h']) {
    assert.match(knitLabel(s), /^[A-Z0-9 ]{1,10}$/);
  }
});
test('finds connectors in either shape of list', () => {
  const u = 'http://sprite.internal/v1/gateway/box/conn_9';
  assert.deepEqual(parseList({ connections: [{ provider: 'box', gateway_base_url: `${u}/` }] }), { box: u });
  assert.deepEqual(parseList({ connected: { box: { gateway_base_url: u } } }), { box: u });
});

test('end to end, through a gateway', async (t) => {
  const gw = await fakeGateway((req) =>
    /Find every commitment/.test(req.messages[0].content)
      ? JSON.stringify({
          promises: [
            {
              what: 'Send Priya the deck',
              who: 'Priya',
              due: '',
              quote: "I'll send Priya the deck",
              knit: 'PRIYA DECK',
              motif: 'laptop',
            },
          ],
          say: 'Itchy.',
        })
      : '# Deck\nHi Priya',
  );
  process.env.GATEWAY_BASE = gw.base;
  process.env.PORT = '0';
  process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'le-'));
  const { server } = await import('../server.js');
  if (!server.listening) await new Promise((r) => server.once('listening', r));
  const root = `http://127.0.0.1:${server.address().port}`;
  t.after(() => {
    server.close();
    server.closeAllConnections();
    gw.close();
  });
  const person = () => {
    let jar = '';
    return async (path, data, type = 'application/json') => {
      const r = await fetch(
        `${root}/api/${path}`,
        data === undefined
          ? { headers: { cookie: jar } }
          : {
              method: 'POST',
              headers: { cookie: jar, 'content-type': type },
              body: type === 'application/json' ? JSON.stringify(data) : data,
            },
      );
      const c = r.headers.get('set-cookie');
      if (c) jar = c.split(';')[0];
      return {
        status: r.status,
        body: /json/.test(r.headers.get('content-type')) ? await r.json() : await r.text(),
      };
    };
  };

  const rested = async (who) => {
    for (let i = 0; ; i++) {
      const { body } = await who('state');
      if (!body.busy) return body;
      assert.ok(i < 400, 'the work never ended');
      await new Promise((r) => setTimeout(r, 25));
    }
  };

  const guest = person();
  const other = person();
  let g = (await guest('state')).body;
  await other('state');
  assert.equal(g.real, false);
  assert.equal(g.promises.length, 5);
  g = (await guest('tell', { text: "I'll send Priya the deck", tz: TZ })).body;
  assert.equal(g.promises.length, 6);
  assert.equal((await other('state')).body.promises.length, 5, 'visitors must not see each other');
  g = (await guest('skip', {})).body;
  assert.equal(g.busy, true, 'answers at once and works on afterwards');
  g = await rested(guest);
  assert.ok(
    g.promises.some((p) => p.draft),
    'a day passing makes it work by itself',
  );
  assert.ok(
    !gw.seen.some((x) => /\/(box|pinecone)\//.test(x.url)),
    "a visitor never touches the owner's Box or Pinecone",
  );
  assert.equal((await guest('voice', Buffer.alloc(2000), 'audio/webm')).body.text, "I'll call Sam tomorrow");
  let last;
  for (let i = 0; i < 20; i++) last = await guest('skip', {});
  assert.notEqual(last.status, 200, 'visitors are metered');

  const me = person();
  const key = readFileSync(join(process.env.DATA_DIR, 'owner.key'), 'utf8');
  assert.equal((await me('login', { key: 'nope' })).status, 401);
  assert.equal((await me('login', { key })).status, 200);
  let m = (await me('tell', { text: "ok I'll send Priya the deck", me: 'Tanush', tz: TZ })).body;
  assert.equal(m.real, true);
  assert.equal(m.promises.length, 1);
  assert.match(m.promises[0].record, /dropped 1/, 'long memory comes back');
  const id = m.promises[0].id;
  m = (await me(`promise/${id}/work`, {})).body;
  assert.ok(m.working[id], 'the page is told it has started');
  m = await rested(me);
  assert.equal(
    m.promises[0].draft.box,
    'https://app.box.com/file/99',
    'uses the upload path the connector accepts',
  );
  assert.equal((await me(`promise/${id}/move`, { due: 5 })).status, 400);
  m = (await me(`promise/${id}/keep`, {})).body;
  assert.equal(m.promises[0].state, 'kept');
  assert.equal((await me(`promise/${id}/keep`, {})).status, 400);
  assert.equal((await me('skip', {})).status, 403);
  assert.equal(
    JSON.parse(readFileSync(join(process.env.DATA_DIR, 'sweater.json'))).promises[0].state,
    'kept',
    'survives a restart',
  );
  assert.ok(
    gw.seen.every((x) => !x.headers.authorization && !x.headers['x-api-key'] && !x.headers['api-key']),
    'no credential ever leaves this machine',
  );
  assert.equal((await fetch(`${root}/..%2fserver.js`)).status, 404);
});
