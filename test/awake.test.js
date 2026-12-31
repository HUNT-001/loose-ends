import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('asks the Sprite to stay up during work, and lets go once', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'awake-')); process.env.DATA_DIR = dir;
  const seen = [], sock = process.platform === 'win32' ? '\\\\.\\pipe\\loose-ends-test' : join(dir, 'api.sock'); process.env.SPRITE_SOCK = sock;
  const api = http.createServer(async (req, res) => { let b = ''; for await (const c of req) b += c; seen.push([req.method, req.url, b, req.headers.host]); res.end('{}'); });
  await new Promise((r) => api.listen(sock, r)); t.after(() => { api.close(); api.closeAllConnections(); });
  const { during, look, mark } = await import('../lib/awake.js');
  const nap = (ms) => new Promise((r) => setTimeout(r, ms));
  await Promise.all([during(() => nap(30)), during(() => nap(60))]);
  assert.deepEqual(seen, [['PUT', '/v1/tasks/loose-ends', '{"expire":"5m"}', 'sprite'], ['DELETE', '/v1/tasks/loose-ends', '', 'sprite']]);
  await assert.rejects(during(async () => { throw new Error('x'); }), /x/); assert.equal(seen.at(-1)[0], 'DELETE', 'lets go after a failure too');

  const t0 = Date.now(), p = {};
  assert.equal(look('', t0), null); look('', t0 + 60_000); assert.equal(mark(p, t0 + 60_000), false, 'a minute is not a sleep');
  const at = t0 + 60_000 + 43 * 60_000; look('', at); look('an email arrived', at + 500);
  assert.equal(mark(p, at + 1000), true); assert.equal(mark(p, at + 2000), false, 'told once');
  assert.equal(p.trail[0].text, 'Slept for 43 minutes, then woke up because an email arrived');
  assert.equal(mark({}, at + 30 * 60_000), false, 'an old wake has nothing to do with it');
});
