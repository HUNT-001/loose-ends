// Run by the hourly automation, inside the Sprite: node scripts/tick.js
// Waits for the service to start, signs in as the owner, and asks it to do
// whatever is due, one promise at a time. The Sprite stays awake until this
// script ends, so the work is never cut off halfway.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIR } from '../lib/store.js';

const base = `http://127.0.0.1:${process.env.PORT || 8080}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toISOString().slice(0, 19);

for (let i = 0; ; i++) {
  try { if ((await fetch(`${base}/healthz`)).ok) break; } catch { /* still starting */ }
  if (i >= 45) { console.error(`${stamp()} the service did not start; check: sprite-env service logs http`); process.exit(1); }
  await wait(2000);
}
const key = readFileSync(join(DIR, 'owner.key'), 'utf8').trim();
const login = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key }) });
if (!login.ok) { console.error(`${stamp()} could not sign in: ${login.status}`); process.exit(1); }
const cookie = login.headers.get('set-cookie').split(';')[0];

let done = 0;
for (let i = 0; i < 8; i++) {
  try {
    const r = await fetch(`${base}/api/tick`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ max: 1, by: process.stdout.isTTY ? 'hand' : 'schedule' }), signal: AbortSignal.timeout(280_000) });
    if (!r.ok) { console.error(`${stamp()} tick answered ${r.status}`); break; }
    const { did } = await r.json();
    if (!did) break;
    done += did;
  } catch (e) { console.error(`${stamp()} ${e.message}; trying again`); }
}
console.log(`${stamp()} woke up and worked on ${done} promise${done === 1 ? '' : 's'}`);
