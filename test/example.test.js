import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeGateway } from './fake-gateway.js';
import { estimatesOf, fileName, preview, readPlan } from '../lib/files.js';

const plan = {
  kind: 'spreadsheet',
  say: 'Goa! Take me.',
  message: 'Hi Meera, about ₹15,000 in all.',
  used: ['P1', 'P2'],
  file: {
    title: 'Goa trip budget',
    columns: [
      { name: 'Item', type: 'text' },
      { name: 'Amount', type: 'money', total: 'sum' },
      { name: 'Notes', type: 'text' },
    ],
    rows: [
      ['Hotel', 9000, 'Confirmed: P1, breakfast included'],
      ['Train', 3200, 'Confirmed: tickets'],
      ['Food', '~6000', '4 people x 3 days x ₹500'],
      ['Buffer (10%)', { est: 1500 }, '10% of the rest'],
    ],
  },
};

test('an estimate may show its working, however the model marks it, and our passage tags never show', () => {
  const p = readPlan(JSON.stringify(plan), { source: 'Total for 2 nights: ₹9,000' });
  const text = JSON.stringify(p.sheet.rows);
  assert.doesNotMatch(text, /gap: figure|P1/);
  assert.match(text, /₹500/);
  assert.match(text, /10%/);
  assert.equal(p.sheet.rows[2][1].est, true);
  const strict = readPlan(
    JSON.stringify({ ...plan, file: { ...plan.file, rows: [['Hotel', 9000, 'usually ₹12,345']] } }),
    { source: '₹9,000' },
  );
  assert.match(
    strict.sheet.rows[0][2].v,
    /gap: figure/,
    'a row that is not an estimate still may not make figures up',
  );
});

test("the guide's sample is done once for real, then played back to visitors", async (t) => {
  let asked = 0;
  const gw = await fakeGateway((req) => {
    asked++;
    return /Find every commitment/.test(req.messages[0].content)
      ? JSON.stringify({
          promises: [
            {
              what: 'send Meera the Goa trip budget',
              who: 'Meera',
              due: '',
              quote: "I'll send Meera the budget for our Goa trip by Friday",
              knit: 'MEERA GOA',
              motif: 'coin',
            },
          ],
          say: 'Goa. Itchy.',
        })
      : JSON.stringify(plan);
  });
  process.env.GATEWAY_BASE = gw.base;
  process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'le-ex-'));
  process.env.LOOSE_ENDS_REPLAY_MS = '0';
  t.after(() => gw.close());
  const agent = await import('../lib/agent.js');
  const { SAMPLE, read } = await import('../lib/example.js');
  const { vault } = await import('../lib/vault.js');
  const { sampleLibrary } = await import('../lib/library.js');
  assert.equal(read(), null);
  await agent.rehearse();
  assert.equal(read().draft.file.ext, 'xlsx');
  assert.doesNotMatch(read().draft.text, /15,000|gap: figure/, 'the note states no amount');

  const before = asked;
  const s = agent.demo();
  const v = vault(join(process.env.DATA_DIR, 'v'));
  const ctx = { real: false, vault: v, library: sampleLibrary };
  const [p] = await agent.tell(s, SAMPLE, ctx);
  assert.equal(p.what, 'Send Meera the Goa trip budget');
  assert.ok(p.due > Date.now());
  await agent.work(s, p, ctx);
  assert.equal(asked, before, 'no model was asked');
  assert.ok(p.draft.replay, 'and the page can say it is a saved run');
  assert.ok(v.has(p.draft.file.id));
  await agent.work(s, p, ctx);
  assert.ok(asked > before, 'doing it again is live');
  assert.equal(p.draft.replay, undefined);

  const [q] = await agent.tell(s, "Again: I'll send Meera the budget for our Goa trip by Friday", {
    ...ctx,
    live: true,
  });
  assert.equal(q, undefined, 'the same promise is not knitted twice');
  delete p.draft;
  const going = agent.work(s, p, { ...ctx, live: true });
  agent.settle(s, p, 'keep', 0, ctx);
  await going;
  assert.equal(p.draft, undefined);
});

test('a budget adds up its money, not its quantities', () => {
  const p = readPlan(
    JSON.stringify({
      kind: 'spreadsheet',
      message: 'x',
      file: {
        title: 'Goa Budget \u2014 9\u201311 Jan',
        columns: [
          { name: 'Category', type: 'text' },
          { name: 'Item', type: 'text' },
          { name: 'Quantity', type: 'number', total: 'sum' },
          { name: 'Unit Price (\u20b9)', type: 'number', total: 'sum' },
          { name: 'Total (\u20b9)', type: 'number', total: 'sum' },
        ],
        rows: [
          ['Stay', 'Guesthouse', 1, 9000, 9000],
          ['Food', 'Meals', 4, { est: 800 }, { est: 9600 }],
        ],
        split: { people: 4 },
      },
    }),
    { source: '\u20b99,000' },
  );
  assert.equal(preview(p).sum, 'Total 18,600, each of 4: 4,650');
  assert.deepEqual(estimatesOf(p), ['Meals: about 9,600']);
  assert.match(fileName(p, 'abcd'), /^Goa Budget-9-11 Jan\.xlsx$/);
});

test('a total row from the model is not counted twice', () => {
  const rows = [
    ['Stay', 9000, 'booked'],
    ['Total deposit to pay at desk', 100, 'x'],
    ['Food', { est: 3200 }, '4 people'],
    ['Subtotal', { est: 12300 }, ''],
    ['Total', { est: 12300 }, 'for 4 people'],
    ['Per person', { est: 3075 }, ''],
  ];
  const p = readPlan(
    JSON.stringify({
      kind: 'spreadsheet',
      message: 'x',
      file: {
        title: 'Goa',
        columns: [
          { name: 'Item', type: 'text' },
          { name: 'Amount', type: 'money', total: 'sum' },
          { name: 'Notes', type: 'text' },
        ],
        rows,
        split: { people: 4 },
      },
    }),
    { source: '9000 100' },
  );
  assert.deepEqual(
    p.sheet.rows.map((r) => r[0].v),
    ['Stay', 'Total deposit to pay at desk', 'Food'],
  );
  assert.equal(preview(p).sum, 'Total 12,300, each of 4: 3,075');
});

test('a sheet title carries no amount, and notes use plain words', () => {
  const mk = (title, message = 'Hi') =>
    readPlan(
      JSON.stringify({
        kind: 'spreadsheet',
        message,
        file: {
          title,
          columns: [
            { name: 'Item', type: 'text' },
            { name: 'Amount', type: 'money' },
            { name: 'Notes', type: 'text' },
          ],
          rows: [['Food', { est: 9600 }, '(est) 4 pax \u00d7 \u20b9400']],
          split: { people: 4 },
        },
      }),
      {},
    );
  assert.equal(
    mk('Goa Trip Budget \u2014 \u20b937,730 for 4 People, 9\u201311 Jan 2027').title,
    'Goa Trip Budget for 4 People, 9\u201311 Jan 2027',
  );
  assert.equal(mk('Goa budget (about \u20b937,730 total)').title, 'Goa budget');
  assert.equal(mk('\u20b937,730').title, 'Budget');
  assert.equal(mk('Goa').sheet.rows[0][2].v, '4 people \u00d7 \u20b9400');
});

test('a guess that happens to equal a real amount is still a guess', () => {
  const p = readPlan(
    JSON.stringify({
      kind: 'spreadsheet',
      message: 'Hi',
      file: {
        title: 'Goa',
        columns: [
          { name: 'Item', type: 'text' },
          { name: 'Amount', type: 'money' },
          { name: 'Notes', type: 'text' },
        ],
        rows: [
          ['Hotel', 9000, 'Confirmed: 2 rooms \u00d7 2 nights'],
          ['Scooters', 9000, '2 scooters \u00d7 3 days \u00d7 \u20b91,500/day'],
        ],
      },
    }),
    { source: 'Total \u20b99,000, fare \u20b91,500' },
  );
  assert.equal(p.sheet.rows[0][1].est, undefined);
  assert.equal(p.sheet.rows[1][1].est, true);
});

test("the sums are ours, not the model's", () => {
  const R = '\u20b9';
  const X = '\u00d7';
  const p = readPlan(
    JSON.stringify({
      kind: 'spreadsheet',
      message: 'Hi',
      file: {
        title: 'Goa',
        columns: [
          { name: 'Item', type: 'text' },
          { name: 'Category', type: 'text' },
          { name: 'Amount', type: 'money' },
          { name: 'Notes', type: 'text' },
        ],
        rows: [
          ['Train', 'Travel', 3200, 'Confirmed by train tickets'],
          ['Hotel', 'Stay', 9000, 'Confirmed by hotel booking'],
          ['Lunch', 'Food', { est: 7000 }, `4 people ${X} 3 days ${X} ${R}600 per person per day`],
          ['Scooters', 'Local', { est: 4100 }, `2 scooters ${X} 3 days ${X} ${R}600; fuel ${R}500`],
          ['Buffer (10%)', 'Buffer', { est: 2480 }, '10% of estimated items'],
        ],
        split: { people: 4 },
      },
    }),
    { source: '3200 9000' },
  );
  assert.deepEqual(
    p.sheet.rows.map((r) => r[2].n),
    [3200, 9000, 7200, 4100, 2350],
  );
  assert.equal(p.sheet.rows[4][3].v, `10% of ${R}23,500, for unexpected costs`);
  assert.equal(preview(p).sum, 'Total 25,850, each of 4: 6,462.50');
});
