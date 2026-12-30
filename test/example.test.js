import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeGateway } from './fake-gateway.js';
import { readPlan } from '../lib/files.js';

const plan = { kind: 'spreadsheet', say: 'Goa! Take me.', message: 'Hi Meera, about ₹15,000 in all.', used: ['P1', 'P2'], file: { title: 'Goa trip budget',
  columns: [{ name: 'Item', type: 'text' }, { name: 'Amount', type: 'money', total: 'sum' }, { name: 'Notes', type: 'text' }],
  rows: [['Hotel', 9000, 'Confirmed: P1, breakfast included'], ['Food', '~6000', '4 people x 3 days x ₹500'], ['Buffer (10%)', { est: 1500 }, '10% of the rest']] } };

test('an estimate may show its working, however the model marks it, and our passage tags never show', () => {
  const p = readPlan(JSON.stringify(plan), { source: 'Total for 2 nights: ₹9,000' });
  const text = JSON.stringify(p.sheet.rows);
  assert.doesNotMatch(text, /gap: figure|P1/);
  assert.match(text, /₹500/); assert.match(text, /10%/);
  assert.equal(p.sheet.rows[1][1].est, true);
  const strict = readPlan(JSON.stringify({ ...plan, file: { ...plan.file, rows: [['Hotel', 9000, 'usually ₹12,345']] } }), { source: '₹9,000' });
  assert.match(strict.sheet.rows[0][2].v, /gap: figure/, 'a row that is not an estimate still may not make figures up');
});

test('the guide\'s sample is done once for real, then played back to visitors', async (t) => {
  let asked = 0;
  const gw = await fakeGateway((req) => { asked++; return /Find every commitment/.test(req.messages[0].content)
    ? JSON.stringify({ promises: [{ what: 'send Meera the Goa trip budget', who: 'Meera', due: '', quote: "I'll send Meera the budget for our Goa trip by Friday", knit: 'MEERA GOA', motif: 'coin' }], say: 'Goa. Itchy.' }) : JSON.stringify(plan); });
  process.env.GATEWAY_BASE = gw.base; process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'le-ex-')); process.env.LOOSE_ENDS_REPLAY_MS = '0';
  t.after(() => gw.close());
  const agent = await import('../lib/agent.js'), { SAMPLE, read } = await import('../lib/example.js'), { vault } = await import('../lib/vault.js'), { sampleLibrary } = await import('../lib/library.js');
  assert.equal(read(), null);
  await agent.rehearse();
  assert.equal(read().draft.file.ext, 'xlsx');
  assert.doesNotMatch(read().draft.text, /15,000|gap: figure/, 'the note states no amount');

  const before = asked, s = agent.demo(), v = vault(join(process.env.DATA_DIR, 'v')), ctx = { real: false, vault: v, library: sampleLibrary };
  const [p] = await agent.tell(s, SAMPLE, ctx);
  assert.equal(p.what, 'Send Meera the Goa trip budget'); assert.ok(p.due > Date.now());
  await agent.work(s, p, ctx);
  assert.equal(asked, before, 'no model was asked');
  assert.ok(p.draft.replay, 'and the page can say it is a saved run'); assert.ok(v.has(p.draft.file.id));
  await agent.work(s, p, ctx);
  assert.ok(asked > before, 'doing it again is live'); assert.equal(p.draft.replay, undefined);

  // Settled while being worked on: the late result is thrown away.
  const [q] = await agent.tell(s, "Again: I'll send Meera the budget for our Goa trip by Friday", { ...ctx, live: true });
  assert.equal(q, undefined, 'the same promise is not knitted twice');
  delete p.draft; const going = agent.work(s, p, { ...ctx, live: true }); agent.settle(s, p, 'keep', 0, ctx); await going;
  assert.equal(p.draft, undefined);
});
