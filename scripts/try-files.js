// Run inside the Sprite: npm run try-files
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as agent from '../lib/agent.js';
import { used } from '../lib/brain.js';
import { DIR } from '../lib/store.js';
import { readFileText } from '../lib/library.js';
import { boxLibrary } from '../lib/library.js';
import { vault } from '../lib/vault.js';
import { HOUR } from '../lib/when.js';

const PROMISES = [
  [
    'Send Maya a 5-slide intro to solar microgrids',
    'Maya',
    "I'll send Maya a 5-slide intro to solar microgrids by tomorrow",
  ],
  [
    'Write the volunteer plan for the community garden',
    'Ana',
    "I'll write up a volunteer plan for the community garden for Ana by Friday",
  ],
  [
    'Make Leo a budget spreadsheet for the Goa trip',
    'Leo',
    "I'll make Leo a budget spreadsheet for the Goa trip, train tickets were 3200 and the hotel is 9000 for the four of us",
  ],
];
const out = join(DIR, 'samples');
mkdirSync(out, { recursive: true });
const v = vault(join(out, '.vault'));
const library = boxLibrary(DIR);
await library.sync(true);
console.log(
  `Library: ${
    library
      .names()
      .map((f) => f.name + (f.problem ? ` (skipped: ${f.problem})` : ''))
      .join(', ') || 'empty. Put files in the "Loose Ends Library" folder in Box.'
  }`,
);
const s = agent.blank();
s.tz = Number(process.env.TZ_OFFSET ?? -330);
let ok = 0;
for (const [what, who, quote] of PROMISES) {
  const p = {
    id: crypto.randomUUID(),
    what,
    who,
    quote,
    knit: 'TRY',
    motif: 'star',
    made: Date.now(),
    due: Date.now() + 20 * HOUR,
    state: 'open',
    moves: 0,
    record: '',
    color: 0,
  };
  const t0 = Date.now();
  let last = '';
  const timer = setInterval(() => {
    const line = agent.progress.get(p.id)?.line;
    if (line && line !== last) {
      last = line;
      process.stdout.write(`   ${line}\n`);
    }
  }, 500);
  console.log(`\n> ${quote}`);
  try {
    await agent.work(s, p, { real: true, vault: v, library });
  } finally {
    clearInterval(timer);
  }
  const d = p.draft;
  const f = d?.file;
  if (f) {
    writeFileSync(join(out, f.name), v.get(f.id));
    console.log(
      `OK ${f.ext} in ${Math.round((Date.now() - t0) / 1000)}s: data/samples/${f.name} (${f.size} bytes, ${JSON.stringify(f.report)})`,
    );
    console.log(`   preview: ${JSON.stringify(f.preview).slice(0, 300)}`);
    console.log(`   needs you: ${d.gaps.join('; ') || 'nothing'}`);
    if (d.checks.length) console.log(`   estimates: ${d.checks.join('; ')}`);
    console.log(`   steps: ${d.steps.map((x) => x.name).join(' > ')}`);
    const text = (await readFileText(f.name, v.get(f.id)))
      .map((u) => `${u.where ? `[${u.where}] ` : ''}${u.head ? `${u.head}\n` : ''}${u.text}`)
      .join('\n');
    console.log(
      `   ----- what is in it -----\n${text.slice(0, 2500).replace(/^/gm, '   | ')}${text.length > 2500 ? '\n   | ...' : ''}`,
    );
    for (const x of d.sources) {
      console.log(`   ${x.value} <- ${x.file}${x.where ? `, ${x.where}` : ''}: "${x.quote}"`);
    }
    console.log(`   Box: ${d.box || 'NOT FILED (see log below)'}`);
    ok++;
  } else {
    console.log(
      `X  no file. ${d?.fellBack ? `Fell back: ${d.fellBack}` : 'The model chose a message or did not answer.'}\n   ${(d?.text || '').slice(0, 300)}`,
    );
  }
}
console.log('\nLog:');
for (const l of s.log.reverse()) console.log(`   ${l.text}${l.via ? ` (${l.via})` : ''}`);
console.log(`\nAnswered by: ${[...used].map(([m, n]) => `${m} (${n})`).join(', ') || 'no model'}`);
console.log(`${ok} of ${PROMISES.length} files made.`);
process.exit(ok === PROMISES.length ? 0 : 1);
