// Run inside the Sprite: node scripts/doctor.js
// Tries each connector for real and says exactly what is wrong.
import { complete } from '../lib/brain.js';
import { connectors } from '../lib/gateway.js';
import { fileAway, recall, remember, speak } from '../lib/partners.js';

const found = await connectors(true);
const tests = {
  openrouter: async () => (await complete({ max_tokens: 500, messages: [{ role: 'user', content: 'Say: warm' }] })).model,
  deepgram: async () => `${(await speak('Loose ends.')).length} bytes of speech`,
  box: () => fileAway(`doctor ${Date.now()}.md`, 'The sweater can reach Box.'),
  pinecone: async () => { const p = { id: 'doctor', what: 'Test the wool', who: '', state: 'kept', moves: 0, due: 0, closed: 0 }; await remember(p); await recall(p); return 'wrote and read a memory'; },
};
let ok = 0;
for (const [name, test] of Object.entries(tests)) {
  if (!found[name]) { console.log(`-  ${name}: not attached (or no access policy for this Sprite)`); continue; }
  try { console.log(`OK ${name}: ${await test()}`); ok++; } catch (e) { console.log(`X  ${name}: ${e.message}\n     via ${found[name]}`); }
}
console.log(ok ? `\n${ok} working. The rules need at least one.` : '\nNone working yet. The rules need at least one connector.');
process.exit(ok ? 0 : 1);
