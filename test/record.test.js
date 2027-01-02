import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeGateway } from './fake-gateway.js';
import { vault } from '../lib/vault.js';
import * as tour from '../lib/tour.js';
import { insights, risk } from '../lib/record.js';

const DAY = 86_400_000;
const FRI = Date.parse('2027-01-01T12:00:00Z');
const past = (who, state, lateH, weeks) => {
  const due = FRI - weeks * 7 * DAY;
  return { who, state, due, closed: due + lateH * 3_600_000 };
};

test('the track record is counted from settled promises and flags the ones like those you miss', () => {
  const s = {
    tz: 0,
    history: [past('Leo', 'dropped', 0, 1), past('Leo', 'kept', 5, 2), past('Leo', 'kept', -1, 3)],
    promises: [],
  };
  assert.equal(risk(s, { who: 'leo', due: FRI }), 'Only 1 of your last 3 promises for leo were on time.');
  assert.equal(
    risk({ ...s, history: s.history.slice(0, 2) }, { who: 'Leo', due: FRI }),
    '',
    'two is not a pattern',
  );
  assert.equal(insights(s)[0], 'You kept 1 of 3 promises on time.');
  assert.ok(insights(s).includes('For Leo: 1 of 3 on time.'));
  assert.ok(insights(s).includes('Due on a Friday: 1 of 3 on time.'));
});

test('what is put on show has no email addresses or private links, and keeps its file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'le-t-'));
  const v = vault(join(dir, 'files'));
  const id = v.put(Buffer.from('sheet'));
  const p = {
    what: 'Send Leo the budget',
    who: 'Leo',
    quote: "I'll send it to leo@example.com",
    knit: 'GOA',
    color: 1,
    trail: [{ at: 1, text: 'Emailed you (me@gmail.com)', via: 'AgentMail' }],
    draft: {
      by: 'model',
      text: 'See https://app.box.com/file/123',
      box: 'https://app.box.com/file/123',
      steps: [],
      gaps: [],
      checks: [],
      file: { id, name: 'budget.xlsx', ext: 'xlsx', kind: 'spreadsheet', size: 5, preview: {} },
      sources: [
        { value: '1', file: 'a.txt', quote: 'q', url: 'https://app.box.com/file/9' },
        { value: '2', file: 'x.example', quote: 'q', url: 'https://x.example/p', web: true },
      ],
    },
  };
  tour.pin(dir, p, v, 5);
  const raw = readFileSync(join(dir, 'tour.json'), 'utf8');
  assert.doesNotMatch(raw, /@example|@gmail|box\.com/);
  assert.equal(tour.read(dir).sources[1].url, 'https://x.example/p');
  assert.equal(String(tour.file(dir)), 'sheet');
  tour.unpin(dir);
  assert.equal(tour.read(dir), null);
});

test('the morning note goes once a day, in a voice, to the owner only', async (t) => {
  const gw = await fakeGateway(() => '{}', {}, { extra: ['agentmail'] });
  t.after(() => gw.close());
  process.env.GATEWAY_BASE = gw.base;
  const { connectors } = await import('../lib/gateway.js');
  await connectors(true);
  const agent = await import('../lib/agent.js');
  const mail = await import('../lib/mail.js');
  const { morning } = await import('../lib/morning.js');
  const s = agent.blank();
  s.email = 'me@example.com';
  await mail.inbox(s);
  const nine = Date.parse('2027-01-01T09:00:00Z');
  s.shift = nine - Date.now();
  assert.equal(await morning(s), false, 'nothing on the needles, nothing to say');
  s.promises.push({ id: 'a', what: 'Send Leo the budget', who: 'Leo', state: 'open', due: nine - DAY });
  s.shift = nine - 3 * 3_600_000 - Date.now();
  assert.equal(await morning(s), false, 'not at six');
  s.shift = nine - Date.now();
  assert.equal(await morning(s), true);
  assert.equal(await morning(s), false, 'once a day');
  const sent = gw.mail.sent.at(-1);
  assert.equal(sent.to, 'me@example.com');
  assert.match(
    sent.text,
    /Unravelling now: Send Leo the budget\. It was due yesterday\. I have not started it yet\./,
  );
  assert.match(sent.attachments[0].filename, /morning-note-2027-01-01\.mp3/);
});
