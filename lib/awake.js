// Sleeping and waking. A Sprite pauses soon after the last request, even in the
// middle of a job, so long work asks it to stay up and lets go as soon as it is
// done. Sprites 2 has `sprite-env keep-awake` for this; Sprites 1 has the Tasks
// API. It also notices when it has slept.
import { execFile } from 'node:child_process';
import http from 'node:http';
import { existsSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIR } from './store.js';

const SOCK = process.env.SPRITE_SOCK || '/.sprite/api.sock', ALIVE = join(DIR, 'alive');
const NAP = 90_000, FRESH = 20 * 60_000;

const CLI = process.env.SPRITE_ENV || 'sprite-env';
const cli = (...args) => new Promise((ok, no) => execFile(CLI, ['keep-awake', ...args], { timeout: 10_000, env: { ...process.env, PATH: `${process.env.PATH || ''}:/.sprite/bin:/usr/local/bin` } }, (e, out, err) => (e ? no(new Error(String(err || e.message).trim().slice(0, 160))) : ok())));
const task = (method, body) => new Promise((ok, no) => {
  const text = body ? JSON.stringify(body) : '';
  const r = http.request({ socketPath: SOCK, path: '/v1/tasks/loose-ends', method, timeout: 5000, headers: { host: 'sprite', ...(text ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } : {}) } },
    (res) => { res.resume(); res.on('end', () => (res.statusCode < 300 ? ok() : no(new Error(`answered ${res.statusCode}`)))); });
  r.on('error', no); r.on('timeout', () => r.destroy(new Error('no answer'))); r.end(text);
});
let old = false; // a Sprites 1 Sprite, which knows only the Tasks API
async function ask(on) {
  if (!old) try { return await cli(...(on ? ['--for', '5m'] : ['--release'])); } catch (e) { if (!on) throw e; try { await task('PUT', { expire: '5m' }); old = true; return; } catch { throw e; } }
  return task(on ? 'PUT' : 'DELETE', on ? { expire: '5m' } : undefined);
}
let holds = 0, timer = null, line = Promise.resolve();
const tell = (on) => { line = line.then(() => ask(on)).catch((e) => console.error('[awake]', on ? 'hold' : 'let go', e.message)); return line; };
export const canHold = () => existsSync(SOCK);
// Stay up while fn runs. If this process dies, the hold ends by itself.
export async function during(fn) {
  const can = canHold();
  if (can && ++holds === 1) { await tell(true); timer = setInterval(() => tell(true), 2 * 60_000); }
  try { return await fn(); }
  finally { if (can && --holds === 0) { clearInterval(timer); await tell(false); } }
}

let last = 0, woke = null, event = { at: -1e9, why: '' };
try { last = statSync(ALIVE).mtimeMs; } catch { /* first boot */ }
let wrote = 0;
// Call often. why: what just happened, if this is the thing that may have woken it.
export function look(why = '', now = Date.now()) {
  const tick = performance.now();
  if (why && tick - event.at > 30_000) event = { at: tick, why };
  if (last && now - last > NAP) woke = { at: now, slept: now - last, why: tick - event.at < 30_000 ? event.why : '' };
  else if (woke && !woke.why && why && now - woke.at < 30_000) woke.why = why;
  last = now;
  if (now - wrote > 15_000) { wrote = now; try { writeFileSync(ALIVE, ''); } catch { /* only a clock */ } }
  return woke;
}
const long = (ms) => { const m = Math.round(ms / 60_000), h = Math.floor(m / 60); return h ? `${h} hour${h > 1 ? 's' : ''}${m % 60 ? ` ${m % 60} min` : ''}` : `${m} minute${m === 1 ? '' : 's'}`; };
// Puts the last sleep into a promise's own story, once, where it belongs in time.
export function mark(p, now = Date.now()) {
  if (!woke || now - woke.at > FRESH || (p.trail ??= []).some((t) => t.at === woke.at)) return false;
  p.trail.push({ at: woke.at, text: `Slept for ${long(woke.slept)}, then woke up${woke.why ? ` because ${woke.why}` : ''}`, via: 'Sprite' });
  p.trail.sort((a, b) => a.at - b.at);
  return true;
}
