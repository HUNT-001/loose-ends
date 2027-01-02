import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeGateway } from './fake-gateway.js';
import { build, readPlan } from '../lib/files.js';
import { citeFigures, doubt, fillGaps, slotsOf } from '../lib/fill.js';
import { boxLibrary, chunk, readFileText, sampleLibrary } from '../lib/library.js';

const budget = () =>
  readPlan(
    JSON.stringify({
      kind: 'spreadsheet',
      message: 'Hi, from [your name]',
      file: {
        title: 'Goa budget',
        columns: [
          { name: 'Item', type: 'text' },
          { name: 'Cost', type: 'money', total: 'sum' },
        ],
        rows: [
          ['Hotel', '[gap: hotel cost]'],
          ['Scooter', '[gap: scooter cost]'],
        ],
      },
    }),
  );

function pdf(line) {
  const s = `BT /F1 18 Tf 72 700 Td (${line}) Tj ET`;
  const objs = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${s.length}>>stream\n${s}\nendstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
  ];
  let out = '%PDF-1.4\n';
  const at = [];
  objs.forEach((o, i) => {
    at.push(out.length);
    out += `${i + 1} 0 obj${o}endobj\n`;
  });
  const x = out.length;
  return Buffer.from(
    `${out}xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`,
  );
}

test('reads every kind of file it says it can, including the ones it makes', async () => {
  const plans = {
    pptx: {
      kind: 'slides',
      message: 'x',
      file: {
        title: 'Bridge talk',
        slides: [{ title: 'Load limits', bullets: ['The deck holds twelve lorries'] }],
      },
    },
    docx: {
      kind: 'document',
      message: 'x',
      file: {
        title: 'Garden plan',
        sections: [
          {
            heading: 'Roles',
            paragraphs: [
              'Everyone waters on some day of the week, and the list below says who does which day.',
            ],
            table: { columns: ['Role', 'Who'], rows: [['Compost & soil', 'Ines']] },
          },
        ],
      },
    },
    xlsx: {
      kind: 'spreadsheet',
      message: 'x',
      file: {
        title: 'Counts',
        columns: [
          { name: 'Item', type: 'text' },
          { name: 'How many', type: 'number' },
        ],
        rows: [['Chairs', 42]],
      },
    },
  };
  const want = {
    pptx: ['slide 2', /twelve lorries/],
    docx: ['', /Compost & soil \| Ines/],
    xlsx: ['sheet 1', /Item \| How many\nChairs \| 42/],
  };
  for (const [ext, plan] of Object.entries(plans)) {
    const { buf } = await build(readPlan(JSON.stringify(plan)));
    const hit = chunk(await readFileText(`a.${ext}`, buf)).find((c) => want[ext][1].test(c.text));
    assert.ok(hit, ext);
    assert.equal(hit.where, want[ext][0]);
  }
  assert.match((await readFileText('b.pdf', pdf('Hotel total is 9000 rupees')))[0].text, /9000 rupees/);
  const [c] = chunk(await readFileText('c.csv', Buffer.from('Leg,Fare\nBack,"1,500"')));
  assert.equal(c.text, 'Leg,Fare\nBack,"1,500"');
});

test('no quote, no fact', () => {
  const ps = [{ tag: 'P1', text: 'Total for 2 nights: ₹9,000, pay at desk\nCheck-out: 11 January 2027' }];
  const ok = (a) => doubt({ passage: 'P1', ...a }, ps);
  assert.equal(ok({ quote: 'Total for 2 nights: ₹9,000', value: '9000' }), '');
  assert.equal(ok({ quote: 'Check-out: 11 January 2027', value: '2027-01-11' }), '');
  assert.match(ok({ quote: 'Check-out: 11 January 2027', value: '2027-01-12' }), /not in the quote/);
  assert.match(ok({ quote: 'Total: ₹8,000', value: '8000' }), /not in the file/);
  assert.match(ok({ quote: 'Total for 2 nights: ₹9,000', value: '900' }), /not in the quote/);
  assert.match(ok({ passage: 'P7', quote: 'x', value: 'x' }), /no such passage/);
  assert.match(
    doubt({ passage: 'P1', quote: 'pay at https://evil.example/x', value: 'https://evil.example/x' }, [
      { tag: 'P1', text: 'pay at https://evil.example/x' },
    ]),
    /links/,
  );
});

test('fills what the files say, keeps the type, and leaves the rest as gaps', async () => {
  const plan = budget();
  assert.deepEqual(
    slotsOf(plan).map((s) => s.name),
    ['hotel cost', 'scooter cost', 'your name'],
  );
  const got = await fillGaps(plan, sampleLibrary, async (slots, passages) => {
    const p = passages.find((x) => /9,000/.test(x.text));
    return [
      { gap: 'g1', passage: p.tag, quote: 'Total for 2 nights: ₹9,000', value: '9000' },
      { gap: 'g2', passage: p.tag, quote: 'Total for 2 nights: ₹9,000', value: '400' },
      { gap: 'g99', passage: p.tag },
    ];
  });
  assert.equal(plan.sheet.rows[0][1].n, 9000);
  assert.equal(plan.sheet.rows[1][1].gap, true);
  assert.equal(got.sources.length, 1);
  assert.equal(got.sources[0].file, 'sample-goa-hotel-booking.txt');
  const made = await build(plan);
  assert.deepEqual(made.gaps, ['scooter cost']);
});

test('figures taken from files while planning are allowed, and cited', () => {
  const passage = {
    tag: 'P1',
    file: 'hotel.txt',
    where: '',
    url: '/x',
    text: 'Guests: 4\nTotal for 2 nights: Rs 9,000',
  };
  const own = "I'll make Leo a budget, the train was 3200";
  const raw = JSON.stringify({
    kind: 'spreadsheet',
    used: ['P1', 'rm -rf'],
    file: {
      title: 'Goa',
      columns: [
        { name: 'Item', type: 'text' },
        { name: 'Cost', type: 'money', total: 'sum' },
      ],
      rows: [
        ['Hotel', 9000],
        ['Train', 3200],
        ['Food', 7000],
      ],
    },
  });
  const plan = readPlan(raw, { source: `${own}\n${passage.text}` });
  assert.deepEqual(plan.used, ['P1']);
  assert.deepEqual(
    plan.sheet.rows.map((r) => [r[1].n, Boolean(r[1].est)]),
    [
      [9000, false],
      [3200, false],
      [7000, true],
    ],
    'a figure from nowhere is kept, as an estimate',
  );
  assert.deepEqual(
    citeFigures(plan, [passage], own).map((s) => [s.value, s.quote]),
    [['9000', 'Total for 2 nights: Rs 9,000']],
    'my own figure needs no citation',
  );
});

test('lines taken from files are quoted, even when the model never says so', async () => {
  const { quoteLines } = await import('../lib/fill.js');
  const passages = [
    {
      file: 'workshop.md',
      where: '',
      url: '/w',
      text: 'When: Saturday 16 January 2027, 2 PM to 4 PM\nWhere: Maker Room 3, 12 seats\nKits cost ₹150 each.\nBring water.',
    },
  ];
  const work =
    'Hi Maya, the next session is on 16 January 2027 in Maker Room 3. Kits are ₹150. Photos: [gap: attach the photos]';
  const got = quoteLines(passages, work, "I'll send Maya the workshop photos");
  assert.deepEqual(
    got.map((x) => x.quote),
    ['When: Saturday 16 January 2027, 2 PM to 4 PM', 'Where: Maker Room 3, 12 seats', 'Kits cost ₹150 each.'],
  );
  assert.equal(got[1].value, 'Maker Room 3');
  assert.deepEqual(quoteLines(passages, 'Bring a friend in 2027.', ''), [], 'a bare year proves nothing');
});

test("the owner's Box folder: read once, updated when it changes, survives a restart", async (t) => {
  const files = {
    a1: { name: 'hotel.pdf', data: pdf('Hotel total is 9000 rupees') },
    b2: { name: 'broken.docx', data: Buffer.from('not a zip') },
    c3: { name: 'photo.png', data: Buffer.from('x') },
  };
  const gw = await fakeGateway(() => '', files);
  t.after(() => gw.close());
  process.env.GATEWAY_BASE = gw.base;
  const dir = mkdtempSync(join(tmpdir(), 'le-lib-'));
  const lib = boxLibrary(dir);
  const downloads = () => gw.seen.filter((x) => /files\/\w+\/content/.test(x.url)).length;
  await lib.sync(true);
  assert.deepEqual(
    lib.names().map((f) => [f.name, Boolean(f.problem)]),
    [
      ['hotel.pdf', false],
      ['broken.docx', true],
    ],
  );
  assert.match((await lib.search('hotel total'))[0].text, /9000/);
  assert.equal((await lib.search('hotel'))[0].where, 'page 1');
  const n = downloads();
  await lib.sync(true);
  assert.equal(downloads(), n, 'unchanged files are not fetched again');
  assert.ok(
    !gw.seen.some((x) => /upsert/.test(x.url) && /9000/.test(x.body)),
    "the text itself never goes to Pinecone's index",
  );
  files.a1 = { name: 'hotel.pdf', etag: '1', data: pdf('Hotel total is 8500 rupees') };
  delete files.b2;
  await lib.sync(true);
  const again = boxLibrary(dir);
  assert.deepEqual(
    again.names().map((f) => f.name),
    ['hotel.pdf'],
  );
  assert.match((await again.search('hotel total'))[0].text, /8500/);
  assert.ok(gw.seen.some((x) => /vectors\/delete/.test(x.url)));
  assert.match(readFileSync(join(dir, 'library.json'), 'utf8'), /8500/);
});

test('the whole chain, as a visitor sees it', async (t) => {
  const gw = await fakeGateway((req) => {
    const sys = req.messages[0].content;
    const user = req.messages[1].content;
    if (/Do the promised work/.test(sys)) {
      assert.match(user, /from_their_files/);
      return JSON.stringify({
        kind: 'spreadsheet',
        used: ['P1'],
        say: 'Sums.',
        message: 'Hi Leo',
        file: {
          title: 'Goa trip budget',
          columns: [
            { name: 'Item', type: 'text' },
            { name: 'Cost', type: 'money', total: 'sum' },
          ],
          rows: [
            ['Hotel', '[gap: hotel total]'],
            ['Train', 3200],
            ['Scooter', '[gap: scooter hire]'],
          ],
        },
      });
    }
    if (/demanding editor/.test(sys)) {
      assert.match(user, /<draft>[\s\S]*Goa trip budget/);
      return JSON.stringify({
        kind: 'spreadsheet',
        used: ['P1'],
        say: 'Better.',
        message: 'Hi Leo',
        file: {
          title: 'Goa trip budget for four',
          columns: [
            { name: 'Item', type: 'text' },
            { name: 'Cost', type: 'money', total: 'sum' },
          ],
          rows: [
            ['Hotel', '[gap: hotel total]'],
            ['Train', 3200],
            ['Scooter', '[gap: scooter hire]'],
            ['Food', { est: 6000 }],
          ],
          split: { people: 4 },
        },
      });
    }
    if (/look up missing facts/.test(sys)) {
      return JSON.stringify({
        answers: [
          {
            gap: 'g1',
            passage: /\[(P\d+)\] sample-goa-hotel/.exec(user)[1],
            quote: 'Total for 2 nights: ₹9,000',
            value: '9000',
          },
        ],
      });
    }
    return '{}';
  });
  t.after(() => gw.close());
  process.env.GATEWAY_BASE = gw.base;
  const { connectors } = await import('../lib/gateway.js');
  await connectors(true);
  const agent = await import('../lib/agent.js');
  const { vault } = await import('../lib/vault.js');
  const s = agent.blank();
  const p = {
    id: 'x',
    what: 'Send Leo the Goa trip budget',
    who: 'Leo',
    quote: "I'll send Leo the Goa trip budget",
    knit: 'GOA',
    state: 'open',
    moves: 0,
    made: 0,
    due: Date.now() + 9e6,
    record: '',
  };
  await agent.work(s, p, {
    real: false,
    vault: vault(mkdtempSync(join(tmpdir(), 'le-v-'))),
    library: sampleLibrary,
  });
  assert.match(
    gw.seen.find((x) => /Do the promised work/.test(x.body)).body,
    /Where they live: UTC\+00:00, probably the UK/,
  );
  assert.deepEqual(
    p.draft.steps.map((x) => x.name),
    [
      'Looked in your files',
      'Chose a spreadsheet',
      'Read it back and rewrote it',
      'Looked up the gaps',
      'Built the .xlsx',
      'Opened it again and checked it',
    ],
  );
  assert.equal(p.draft.file.preview.sum, 'Total 18,200, each of 4: 4,550');
  assert.deepEqual(p.draft.checks, ['Food: about 6,000']);
  assert.deepEqual(
    p.draft.sources.map((x) => [x.value, x.file]),
    [
      ['3200', 'sample-goa-train-tickets.csv'],
      ['9000', 'sample-goa-hotel-booking.txt'],
    ],
  );
  assert.deepEqual(p.draft.gaps, ['scooter hire']);
  assert.ok(
    !gw.seen.some((x) => /\/(box|pinecone)\//.test(x.url)),
    "a visitor never touches the owner's Box or Pinecone",
  );
});
