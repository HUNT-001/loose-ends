// npm run score              with the model, if the OpenRouter connector is attached
// npm run score -- --words   without a model, the pattern-matching fallback
// Marks the agent against test/score-cases.js and prints a table for the
// README. Uses about 30 model requests.
import { extract, extractLocally, hasBrain, lookUp, used } from '../lib/brain.js';
import { fillGaps, slotsOf } from '../lib/fill.js';
import { sampleLibrary } from '../lib/library.js';
import { fromWall } from '../lib/when.js';
import { GAPS, MESSAGES } from '../test/score-cases.js';

const TZ = -330;
const NOW = fromWall(Date.parse('2026-12-28T10:00:00Z'), TZ);
const model = !process.argv.includes('--words') && (await hasBrain());
let found = 0;
let wanted = 0;
let invented = 0;
let fellBack = 0;
const misses = [];
for (const [text, want, me = 'Asha'] of MESSAGES) {
  const got = model
    ? await extract(text, { now: NOW, tz: TZ, me })
    : { promises: extractLocally(text, NOW, TZ, me), by: 'patterns' };
  if (model && got.by !== 'model') fellBack++;
  const left = [...got.promises];
  for (const w of want) {
    wanted++;
    const i = left.findIndex((p) => w.test(`${p.what} ${p.who} ${p.quote}`));
    if (i >= 0) {
      found++;
      left.splice(i, 1);
    } else misses.push(`missed ${w}: ${text.slice(0, 70)}`);
  }
  invented += left.length;
  for (const p of left) misses.push(`not a promise: "${p.what}" from: ${text.slice(0, 70)}`);
}
const rows = [
  ['Promises found', `${found} of ${wanted}`],
  ['Things wrongly called promises', String(invented)],
];
if (model) {
  let right = 0;
  let wrong = 0;
  let kept = 0;
  const can = GAPS.filter((g) => g[2]).length;
  for (const [gap, context, answer] of GAPS) {
    const plan = {
      kind: 'document',
      title: context,
      sections: [{ heading: 'Details', paragraphs: [`It is [gap: ${gap}].`], bullets: [] }],
    };
    try {
      await fillGaps(plan, sampleLibrary, lookUp);
    } catch (e) {
      misses.push(`lookup failed for ${gap}: ${e.message}`);
    }
    if (slotsOf(plan).length) {
      if (answer) misses.push(`left a gap it could fill: ${gap}`);
      else kept++;
    } else if (answer?.test(plan.sections[0].paragraphs[0])) right++;
    else {
      wrong++;
      misses.push(`wrong answer for ${gap}: ${plan.sections[0].paragraphs[0]}`);
    }
  }
  rows.push(
    ['Gaps filled correctly from files', `${right} of ${can}`],
    ['Unanswerable gaps left alone', `${kept} of ${GAPS.length - can}`],
    ['Gaps filled wrongly', String(wrong)],
  );
}
console.log(
  `\n| ${model ? `With the model (${[...used.keys()].join(', ')})` : 'Without a model'}, ${MESSAGES.length} messages | |\n|---|---|\n${rows.map((r) => `| ${r[0]} | ${r[1]} |`).join('\n')}`,
);
if (fellBack) {
  console.log(
    `\nCareful: the model did not answer ${fellBack} times and patterns were used instead, so this is not a clean score.`,
  );
}
if (misses.length) console.log(`\nWhat went wrong:\n${misses.map((m) => `- ${m}`).join('\n')}`);
