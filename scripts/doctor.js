// Run inside the Sprite: node scripts/doctor.js
import { complete } from '../lib/brain.js';
import { call, connectors, unknown } from '../lib/gateway.js';
import { fileAway, learn, nearest, recall, remember, speak, unlearn } from '../lib/partners.js';
import { search } from '../lib/web.js';
import { load } from '../lib/store.js';
import { inbox } from '../lib/mail.js';
import { canHold, during } from '../lib/awake.js';
import { board } from '../lib/notion.js';
import { check } from '../lib/push.js';
import { allowed, who } from '../lib/github.js';

const found = await connectors(true);
const tests = {
  openrouter: async () =>
    (await complete({ max_tokens: 500, messages: [{ role: 'user', content: 'Say: warm' }] })).model,
  deepgram: async () => `${(await speak('Loose ends.')).length} bytes of speech`,
  box: async () => {
    const said = 'The sweater can reach Box.';
    const url = await fileAway(`doctor ${Date.now()}.md`, said);
    try {
      const back = await (
        await call('box', `/2.0/files/${url.split('/').pop()}/content`, { method: 'GET' })
      ).text();
      return `wrote ${url}, ${back === said ? 'and read it back' : 'but what came back was different'}`;
    } catch (e) {
      throw new Error(`wrote ${url}, but could not read it back, so the library will not work: ${e.message}`);
    }
  },
  agentmail: async () => {
    const s = load();
    const had = s.mail?.address;
    const m = await inbox({ ...s });
    return `the sweater's inbox is ${m.address}${had ? '' : ' (new; the server will use this same one)'}`;
  },
  tavily: async () => {
    const r = await search('Hyderabad to Goa train fare sleeper class', 2);
    return r.length ? `${r.length} pages, first from ${r[0].file}` : 'searched, but no pages came back';
  },
  github: async () => {
    const me = await who();
    const list = allowed();
    for (const r of list) {
      await (
        await call('github', `/repos/${r}`, { method: 'GET', headers: { 'user-agent': 'loose-ends' } })
      ).json();
    }
    return `signed in as ${me}, ${list.length ? `allowed to change only ${list.join(', ')}` : 'but no repository is allowed yet: put owner/name in data/github-repos.txt'}`;
  },
  notion: async () => {
    const b = await board({ ...load() });
    return `your promise board is ${b.url || b.db}`;
  },
  pushover: check,
  pinecone: async () => {
    const p = { id: 'doctor', what: 'Test the wool', who: '', state: 'kept', moves: 0, due: 0, closed: 0 };
    await remember(p);
    await recall(p);
    await learn([{ id: 'doctor', file: 'doctor', text: 'Test the wool' }]);
    await new Promise((r) => setTimeout(r, 5000));
    const near = await nearest('wool test', 3);
    await unlearn(['doctor']);
    return `wrote and read a memory; file search ${near.includes('doctor') ? 'works' : 'did not find its test passage yet (new entries can take a while)'}`;
  },
};
let ok = 0;
if (canHold()) {
  let held = true;
  const quiet = console.error;
  console.error = (...a) => {
    held = false;
    console.log('X  staying awake:', ...a.slice(1));
  };
  await during(async () => {});
  console.error = quiet;
  if (held) console.log('OK staying awake: the Sprite will not doze off in the middle of a job');
}
for (const [name, test] of Object.entries(tests)) {
  if (!found[name]) {
    console.log(`-  ${name}: not attached (or no access policy for this Sprite)`);
    continue;
  }
  try {
    console.log(`OK ${name}: ${await test()}`);
    ok++;
  } catch (e) {
    console.log(
      `X  ${name}: ${e.message}\n     via ${found[name]}${name === 'box' && /oauth_unreachable/.test(e.message) ? '\n     Fly could not refresh the Box sign-in. In the Fly dashboard, open the Box connector and reconnect it with the same Box account.' : ''}${name === 'openrouter' && e.status === 401 ? '\n     OpenRouter does not know this key. Make a new one at openrouter.ai/keys and replace it in the Fly connector.' : ''}`,
    );
  }
}
if (unknown.size) console.log(`   Also attached, but not recognised: ${[...unknown].join('; ')}`);
console.log(
  ok
    ? `\n${ok} working. The rules need at least one.`
    : '\nNone working yet. The rules need at least one connector.',
);
process.exit(ok ? 0 : 1);
