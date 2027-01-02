// Keeps the Sprite awake during long work: `sprite-env keep-awake` on Sprites 2, the Tasks API on Sprites 1.
import { execFile } from 'node:child_process';
import http from 'node:http';
import { existsSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIR } from './store.js';

const SOCK = process.env.SPRITE_SOCK || '/.sprite/api.sock';
const ALIVE = join(DIR, 'alive');
const NAP = 90_000;
const FRESH = 20 * 60_000;

const CLI = process.env.SPRITE_ENV || 'sprite-env';
const cli = (...args) =>
  new Promise((ok, no) =>
    execFile(
      CLI,
      ['keep-awake', ...args],
      {
        timeout: 10_000,
        env: { ...process.env, PATH: `${process.env.PATH || ''}:/.sprite/bin:/usr/local/bin` },
      },
      (e, out, err) =>
        e
          ? no(
              new Error(
                String(err || e.message)
                  .trim()
                  .slice(0, 160),
              ),
            )
          : ok(),
    ),
  );
const task = (method, body) =>
  new Promise((ok, no) => {
    const text = body ? JSON.stringify(body) : '';
    const r = http.request(
      {
        socketPath: SOCK,
        path: '/v1/tasks/loose-ends',
        method,
        timeout: 5000,
        headers: {
          host: 'sprite',
          ...(text ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } : {}),
        },
      },
      (res) => {
        res.resume();
        res.on('end', () => (res.statusCode < 300 ? ok() : no(new Error(`answered ${res.statusCode}`))));
      },
    );
    r.on('error', no);
    r.on('timeout', () => r.destroy(new Error('no answer')));
    r.end(text);
  });
let old = false;

async function ask(on) {
  if (!old) {
    try {
      return await cli(...(on ? ['--for', '5m'] : ['--release']));
    } catch (e) {
      if (!on) throw e;
      try {
        await task('PUT', { expire: '5m' });
        old = true;
        return;
      } catch {
        throw e;
      }
    }
  }
  return task(on ? 'PUT' : 'DELETE', on ? { expire: '5m' } : undefined);
}

let holds = 0;
let timer = null;
let line = Promise.resolve();
const tell = (on) => {
  line = line.then(() => ask(on)).catch((e) => console.error('[awake]', on ? 'hold' : 'let go', e.message));
  return line;
};
export const canHold = () => existsSync(SOCK);
export async function during(fn) {
  const can = canHold();
  if (can && ++holds === 1) {
    await tell(true);
    timer = setInterval(() => tell(true), 2 * 60_000);
  }
  try {
    return await fn();
  } finally {
    if (can && --holds === 0) {
      clearInterval(timer);
      await tell(false);
    }
  }
}

let last = 0;
let woke = null;
let event = { at: -1e9, why: '' };
try {
  last = statSync(ALIVE).mtimeMs;
} catch {}
let wrote = 0;
export function look(why = '', now = Date.now()) {
  const tick = performance.now();
  if (why && tick - event.at > 30_000) event = { at: tick, why };
  if (last && now - last > NAP) {
    woke = { at: now, slept: now - last, why: tick - event.at < 30_000 ? event.why : '' };
  } else if (woke && !woke.why && why && now - woke.at < 30_000) woke.why = why;
  last = now;
  if (now - wrote > 15_000) {
    wrote = now;
    try {
      writeFileSync(ALIVE, '');
    } catch {}
  }
  return woke;
}
const long = (ms) => {
  const m = Math.round(ms / 60_000);
  const h = Math.floor(m / 60);
  return h
    ? `${h} hour${h > 1 ? 's' : ''}${m % 60 ? ` ${m % 60} min` : ''}`
    : `${m} minute${m === 1 ? '' : 's'}`;
};
export function mark(p, now = Date.now()) {
  if (!woke || now - woke.at > FRESH || (p.trail ??= []).some((t) => t.at === woke.at)) return false;
  p.trail.push({
    at: woke.at,
    text: `Slept for ${long(woke.slept)}, then woke up${woke.why ? ` because ${woke.why}` : ''}`,
    via: 'Sprite',
  });
  p.trail.sort((a, b) => a.at - b.at);
  return true;
}
