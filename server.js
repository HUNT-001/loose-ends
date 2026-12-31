import http from 'node:http';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import * as agent from './lib/agent.js';
import { attached, listen, speak } from './lib/partners.js';
import { DIR, load, ownerKey, save } from './lib/store.js';
import { MIME } from './lib/files.js';
import { boxLibrary, sampleLibrary } from './lib/library.js';
import { vault } from './lib/vault.js';
import { mcpServer } from './lib/mcp.js';
import * as mail from './lib/mail.js';
import * as tour from './lib/tour.js';
import * as example from './lib/example.js';
import * as awake from './lib/awake.js';
import * as notion from './lib/notion.js';
import { alerts, phone } from './lib/push.js';
import { insights, risk } from './lib/record.js';
import { morning } from './lib/morning.js';
import { HOUR } from './lib/when.js';

const PORT = Number(process.env.PORT || 8080);
const KEY = ownerKey();
const OWNER = createHmac('sha256', KEY).update('owner-cookie').digest('base64url');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

const mine = load();
const mineVault = vault(join(DIR, 'files'), { maxBytes: 5_000_000 });
const OWNER_CTX = { real: true, s: mine, vault: mineVault, library: boxLibrary(DIR), mark: (p) => awake.mark(p) };
// Visitors' files live only as long as their sandbox. Sandboxes are in memory,
// so anything left on disk from before a restart belongs to nobody.
const VISITORS = join(DIR, 'visitors');
rmSync(VISITORS, { recursive: true, force: true });
const VISITOR_FILES = 3, VISITOR_FILE_BYTES = 1_000_000;
const sandboxes = new Map(); // visitor id -> { s, used, at, vault }
const forget = (id) => { sandboxes.get(id)?.vault.clear(); sandboxes.delete(id); };
// Visitors can reach the owner's model and speech connectors, so they are metered.
const VISITOR_CALLS = 14, DAILY_CALLS = Number(process.env.DEMO_DAILY_CALLS || 400);
let day = { on: '', n: 0 }, badKeys = { at: 0, n: 0 };

function spend(ctx) {
  if (ctx.real) return;
  const on = new Date().toISOString().slice(0, 10);
  if (day.on !== on) day = { on, n: 0 };
  if (ctx.box.used >= VISITOR_CALLS || day.n >= DAILY_CALLS) throw fail(429, 'You have used all the tries on this sample sweater. You can still press "Watch it work", or run your own copy from GitHub.');
  ctx.box.used++; day.n++;
}
const fail = (status, message) => Object.assign(new Error(message), { status });
const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(/;\s*/).filter(Boolean).map((c) => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; }));

function who(req, res) {
  const c = cookies(req);
  if (c.owner && same(c.owner, OWNER)) return OWNER_CTX;
  for (const [id, b] of sandboxes) if (Date.now() - b.at > 3 * HOUR) forget(id);
  let box = sandboxes.get(c.guest);
  if (!box) {
    if (sandboxes.size >= 500) forget(sandboxes.keys().next().value);
    const id = randomBytes(16).toString('base64url');
    box = { s: agent.demo(), used: 0, at: 0, vault: vault(join(VISITORS, randomBytes(12).toString('hex')), { maxFiles: VISITOR_FILES, maxBytes: VISITOR_FILE_BYTES }) };
    sandboxes.set(id, box);
    setCookie(req, res, 'guest', id, 10_800);
  }
  box.at = Date.now();
  return { real: false, s: box.s, box, vault: box.vault, library: sampleLibrary };
}
function setCookie(req, res, name, value, age) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('set-cookie', `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`);
}
async function body(req, max) {
  const parts = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw fail(413, 'That is too long. Please send less at once.'); parts.push(c); }
  return Buffer.concat(parts);
}
async function json(req) {
  if (!/^application\/json/.test(req.headers['content-type'] || '')) throw fail(415, 'Send JSON.');
  let v; try { v = JSON.parse(await body(req, 64_000)); } catch (e) { throw e.status ? e : fail(400, 'That was not JSON.'); }
  if (!v || typeof v !== 'object') throw fail(400, 'That was not JSON.');
  return v;
}
// One thing at a time per sweater, so a tick and a click cannot interleave.
const queues = new WeakMap();
function inTurn(s, fn) {
  const next = (queues.get(s) || Promise.resolve()).then(fn);
  queues.set(s, next.catch(() => {}));
  return next;
}
// Work can take minutes, and the proxy in front of a Sprite cuts a request off
// after about 100 seconds. So the page gets its answer at once, the work goes on
// here, and the page keeps asking how it is going.
const jobs = new WeakMap(), dozing = new WeakSet();
function later(ctx, fn) {
  const { s } = ctx, count = (n) => jobs.set(s, (jobs.get(s) || 0) + n);
  count(1);
  awake.during(() => inTurn(s, fn)).catch((e) => { console.error('[job]', e.message); s.say = 'A service I depend on did not answer. Nothing was lost. Please try again.'; })
    .finally(() => { count(-1); if (ctx.real) { save(mine); setTimeout(boardbeat, 0); setTimeout(pushbeat, 0); } });
}
const view = async (ctx) => ({
  busy: jobs.get(ctx.s) > 0,
  real: ctx.real, now: agent.clock(ctx.s), shift: ctx.s.shift, say: ctx.s.say, me: ctx.s.me,
  promises: ctx.s.promises.map((p) => (p.state === 'open' ? { ...p, risk: risk(ctx.s, p) } : p)), log: ctx.s.log.slice(0, 25), connectors: await attached(),
  working: Object.fromEntries(ctx.s.promises.filter((p) => agent.progress.has(p.id)).map((p) => [p.id, agent.progress.get(p.id)])),
  library: ctx.library.names(),
  insights: insights(ctx.s),
  tour: tour.read(DIR)?.what || '',
  board: ctx.real ? ctx.s.notion?.url || '' : '',
  phone: ctx.real && Boolean(phone()),
  mail: ctx.real ? { address: ctx.s.mail?.address || '', email: ctx.s.email || '' } : null,
  limits: ctx.real ? null : { files: VISITOR_FILES },
});
const finish = async (ctx) => { if (ctx.real) { save(mine); setTimeout(boardbeat, 0); } return view(ctx); };
const mcp = mcpServer({ ctx: OWNER_CTX, inTurn, save: () => { save(mine); setTimeout(mailbeat, 0); }, version: '1.0.0' });
const tooManyKeys = () => { if (Date.now() - badKeys.at > 10 * 60_000) badKeys = { at: Date.now(), n: 0 }; return badKeys.n >= 20; };
async function mcpRoute(req, res) {
  if (req.method !== 'POST') return res.writeHead(405, { allow: 'POST' }).end();
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '')?.[1];
  if (tooManyKeys()) return res.writeHead(429, { 'content-type': 'application/json' }).end('{"error":"Too many tries. Wait ten minutes."}');
  if (!token || !same(token, KEY)) {
    badKeys.n++;
    return res.writeHead(401, { 'content-type': 'application/json', 'www-authenticate': 'Bearer' }).end('{"error":"Send the owner key as: Authorization: Bearer <key>"}');
  }
  let msg;
  try { msg = JSON.parse(await body(req, 64_000)); } catch { return res.writeHead(400, { 'content-type': 'application/json' }).end('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}'); }
  const t0 = Date.now(), out = await mcp(msg), text = out ? JSON.stringify(out) : '';
  const what = [].concat(msg).map((m) => m?.method === 'tools/call' ? `tools/call ${m.params?.name}` : m?.method).join(', ');
  console.log(`[mcp] ${what} answered in ${Date.now() - t0} ms`);
  if (!out) return res.writeHead(202, { 'content-length': '0' }).end();
  res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(text) }).end(text);
}

async function api(req, res, path) {
  if (req.method === 'POST' && req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])) throw fail(403, 'Not from here.');
  if (path === 'login' && req.method === 'POST') {
    if (tooManyKeys()) throw fail(429, 'Too many tries. Wait ten minutes.');
    if (!same((await json(req)).key ?? '', KEY)) { badKeys.n++; throw fail(401, 'That key is not right.'); }
    setCookie(req, res, 'owner', OWNER, 30 * 86_400);
    return { ok: true };
  }
  if (path === 'logout' && req.method === 'POST') { setCookie(req, res, 'owner', '', 0); return { ok: true }; }

  const ctx = who(req, res), { s, real } = ctx;
  if (req.method === 'GET') {
    if (path === 'state') { if (real) ctx.library.sync(); return view(ctx); }
    if (path === 'say') { // only ever speaks the sweater's own line
      if (!s.say) throw fail(404, 'Nothing to say.');
      spend(ctx);
      const mp3 = await speak(s.say);
      res.writeHead(200, { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' }).end(mp3);
      return;
    }
    const f = /^file\/([A-Za-z0-9_-]{22})$/.exec(path);
    if (f) {
      // Only files this sweater made can be found, so one visitor can never
      // fetch another's, or the owner's.
      const file = s.promises.map((p) => p.draft?.file).find((x) => x?.id === f[1]);
      const buf = file && ctx.vault.get(file.id);
      if (!buf) throw fail(404, 'That file is no longer here.');
      res.writeHead(200, { 'content-type': MIME[file.ext], 'content-length': buf.length, 'cache-control': 'private, no-store',
        'content-disposition': `attachment; filename="${file.name.replace(/[^ -~]|"/g, '_')}"; filename*=UTF-8''${encodeURIComponent(file.name)}` }).end(buf);
      return;
    }
    if (path === 'tour') return tour.read(DIR) || {};
    if (path === 'tour/file') { // only what the owner chose to show
      const shown = tour.read(DIR)?.file, buf = shown && tour.file(DIR);
      if (!buf) throw fail(404, 'Nothing is on show.');
      res.writeHead(200, { 'content-type': MIME[shown.ext], 'content-length': buf.length, 'cache-control': 'no-store',
        'content-disposition': `attachment; filename="${shown.name.replace(/[^ -~]|"/g, '_')}"; filename*=UTF-8''${encodeURIComponent(shown.name)}` }).end(buf);
      return;
    }
    throw fail(404, 'No such thread.');
  }
  if (req.method !== 'POST') throw fail(405, 'No.');

  if (path === 'voice') {
    const type = (req.headers['content-type'] || '').split(';')[0];
    if (!/^(audio\/[\w.+-]+|video\/webm)$/.test(type)) throw fail(415, 'Send audio.');
    const audio = await body(req, 6_000_000);
    if (audio.length < 1000) throw fail(400, 'I did not hear enough. Please speak a little longer.');
    spend(ctx);
    const text = await listen(audio, type);
    if (!text) throw fail(422, 'I did not hear any words. Please try again, closer to the microphone.');
    return { text };
  }
  const b = await json(req);
  if (Number.isFinite(b.tz) && Math.abs(b.tz) <= 900) s.tz = b.tz;

  if (path === 'tell') {
    const text = typeof b.text === 'string' ? b.text.trim() : '';
    if (!text) throw fail(400, 'Tell me something first.');
    if (text.length > 12_000) throw fail(413, 'That is a very long chat. Paste the last part.');
    if (!real && s.promises.length > 30) throw fail(429, 'This sample sweater is full. Press "Start over" to empty it.');
    if (typeof b.me === 'string') s.me = b.me.trim().slice(0, 40);
    spend(ctx);
    await agent.tell(s, text, ctx);
    return finish(ctx);
  }
  if (path === 'skip') {
    if (real) throw fail(403, 'Real time only moves at real speed.');
    if (s.shift > 30 * 24 * HOUR) throw fail(400, 'That is far enough into the future.');
    spend(ctx);
    s.shift += 24 * HOUR;
    agent.log(s, 'A day passed. I woke up and checked your promises.');
    agent.complain(s);
    if (!dozing.has(s)) { dozing.add(s); later(ctx, () => { dozing.delete(s); return agent.tick(s, ctx, 2); }); }
    return view(ctx);
  }
  if (path === 'reset') { if (real) throw fail(403, 'Not on the real one.'); ctx.vault.clear(); ctx.box.s = agent.demo(s.tz); ctx.s = ctx.box.s; return view(ctx); }
  if (path === 'tour') {
    if (!real) throw fail(403, 'Only the owner chooses what is on show.');
    if (!b.id) { tour.unpin(DIR); return finish(ctx); }
    const p = s.promises.find((x) => x.id === b.id);
    if (!p?.draft) throw fail(400, 'Do the work first, then you can show it.');
    tour.pin(DIR, p, ctx.vault, agent.clock(s));
    agent.log(s, `Visitors can now watch how I did "${p.what}"`);
    return finish(ctx);
  }
  if (path === 'morning') {
    if (!real) throw fail(403, 'Only the owner gets a morning note.');
    await mailbeat();
    return inTurn(s, async () => {
      if (!(await morning(s, { force: true }))) throw fail(400, 'I need your email saved and at least one open promise.');
      return finish(ctx);
    });
  }
  if (path === 'email') {
    if (!real) throw fail(403, 'Only the owner can give the sweater an email.');
    const email = String(b.email || '').trim().toLowerCase();
    if (email && !/^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(email)) throw fail(400, 'That does not look like an email address.');
    s.email = email;
    agent.log(s, email ? `I will only read mail from ${email}, and I will send your drafts there` : 'Removed your email address. I will not read any mail.');
    setTimeout(mailbeat, 0);
    return finish(ctx);
  }
  if (path === 'tick') { // max 1 lets scripts/tick.js go one promise at a time
    spend(ctx);
    if (real) { if (b.by === 'schedule') awake.look('the hourly automation ran'); await mailbeat(); }
    const max = Math.max(1, Math.min(4, Number(b.max) || 4));
    return inTurn(s, async () => { const did = await agent.tick(s, ctx, max); if (real) { save(mine); await flush(); } return { ...(await finish(ctx)), did }; });
  }

  const m = /^promise\/([\w-]{36})\/(keep|move|drop|remove|work)$/.exec(path);
  if (!m) throw fail(404, 'No such thread.');
  const p = s.promises.find((x) => x.id === m[1]);
  if (!p) throw fail(404, 'That promise is gone.');
  if (m[2] === 'work') {
    if (!agent.isOpen(p)) throw fail(400, 'That promise is already settled.');
    if (!agent.progress.has(p.id)) {
      spend(ctx);
      agent.queued(p, jobs.get(s) > 0 ? 'Finishing another row first.' : 'Picking up the needles.');
      p.auto = '';
      later(ctx, () => agent.work(s, p, ctx));
    }
    return view(ctx);
  }
  try { agent.settle(s, p, m[2], Number(b.due), ctx); } catch (e) { throw fail(400, e.message); }
  return finish(ctx);
}

const TYPES = { '.txt': 'text/plain; charset=utf-8', '.csv': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const CSP = "default-src 'self'; style-src 'self'; media-src 'self' blob:; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'";

export const server = http.createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  res.setHeader('x-content-type-options', 'nosniff');
  try {
    if (path === '/healthz') return res.end('warm');
    if (path === '/mcp') return await mcpRoute(req, res);
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    if (!process.env.LOOSE_ENDS_URL && /^[\w.-]+\.sprites\.app$/.test(host)) publicUrl = `https://${host}`;
    // AgentMail's ping when mail arrives. It carries nothing that is trusted:
    // it only makes the sweater go and read its inbox the usual careful way.
    if (path === '/webhook/agentmail') { // the only path the Sprites gateway will register
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
      awake.look('an email arrived');
      if (Date.now() - lastPoke > 10_000) { lastPoke = Date.now(); awake.during(async () => { while (mailing) await nap(300); await mailbeat(); await flush(); }).catch((e) => console.error('[mail]', e.message)); }
      return;
    }
    if (path.startsWith('/api/')) {
      const out = await api(req, res, path.slice(5));
      if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(out));
      return;
    }
    const name = path === '/' ? 'index.html' : path.slice(1);
    if (!/^[\w-]+\.\w+$/.test(name)) throw fail(404, 'Nothing here but lint.');
    const file = await readFile(new URL(`./public/${name}`, import.meta.url)).catch(() => { throw fail(404, 'Nothing here but lint.'); });
    res.writeHead(200, { 'content-type': TYPES[extname(name)] || 'application/octet-stream', 'content-security-policy': CSP, 'cache-control': 'no-cache' }).end(file);
  } catch (e) {
    if (!e.status || e.status >= 500 || /answered/.test(e.message)) console.error('[server]', path, e.message);
    const known = e.status && !/answered/.test(e.message);
    if (!res.headersSent) res.writeHead(known ? e.status : 502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: known ? e.message : 'A service I depend on did not answer. Nothing was lost. Please try again.' }));
  }
});

// The Notion board, if the owner attached one. Never holds anything else up.
let boarding = false, boardOff = 0;
async function boardbeat() {
  if (boarding || Date.now() < boardOff || !(await attached()).notion || boarding) return;
  boarding = true;
  try { if (await notion.sync(mine)) save(mine); }
  catch (e) { console.error('[notion]', e.message); boardOff = Date.now() + 5 * 60_000; save(mine); }
  finally { boarding = false; }
}
setInterval(boardbeat, 60_000).unref();
// Everything outside is up to date before the Sprite may sleep again.
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
async function flush() {
  while (boarding || pushing) await nap(200);
  await boardbeat(); await pushbeat();
}
// Alerts to the owner's phone.
let pushing = false, pushOff = 0;
async function pushbeat() {
  if (pushing || Date.now() < pushOff || !(await attached()).pushover || pushing) return;
  pushing = true;
  try { if (await alerts(mine, publicUrl, OWNER_CTX.mark)) save(mine); }
  catch (e) { console.error('[push]', e.message); pushOff = Date.now() + 5 * 60_000; save(mine); }
  finally { pushing = false; }
}
setInterval(pushbeat, 60_000).unref();
// Has somebody merged a pull request the sweater opened?
let pulling = false;
async function pullbeat() {
  if (pulling || !mine.promises.some((p) => agent.isOpen(p) && p.draft?.pull?.state === 'open') || !(await attached()).github) return;
  pulling = true;
  try { if (await agent.watchPulls(mine, OWNER_CTX)) { save(mine); setTimeout(boardbeat, 0); } } catch (e) { console.error('[github]', e.message); }
  finally { pulling = false; }
}
setInterval(pullbeat, 60_000).unref();

// The heartbeat. A Sprite sleeps between uses; a scheduled automation wakes it,
// this timer notices time has passed, and the sweater gets on with it.
// The inbox. Mail from the owner is read, new promises are worked on at once,
// and finished drafts go back to the owner to check.
let mailing = false, lastPoke = 0, publicUrl = process.env.LOOSE_ENDS_URL || '';
async function mailbeat() {
  if (mailing) return;
  mailing = true;
  try {
    if (!(await attached()).agentmail) return;
    const fresh = await inTurn(mine, async () => {
      await mail.inbox(mine);
      if (publicUrl) await mail.hook(mine, `${publicUrl.replace(/\/+$/, '')}/webhook/agentmail`).catch((e) => console.error('[mail] webhook', e.message));
      const got = mail.owners(mine).length ? await mail.check(mine, OWNER_CTX) : [];
      save(mine);
      return got;
    });
    for (const p of fresh) { p.auto = 'email'; awake.mark(p); }
    if (fresh.length) setTimeout(boardbeat, 0); // on the board before the work starts
    const rest = async () => {
      for (const p of fresh.slice(0, 2)) await inTurn(mine, async () => { if (agent.isOpen(p) && !p.draft) await agent.work(mine, p, OWNER_CTX); save(mine); });
      await inTurn(mine, async () => { if (await mail.notify(mine, OWNER_CTX)) save(mine); });
      if (fresh.length) await flush();
    };
    await (fresh.length ? awake.during(rest) : rest());
    await inTurn(mine, async () => { if (await morning(mine)) save(mine); });
  } catch (e) { console.error('[mail]', e.message); }
  finally { mailing = false; }
}
setInterval(mailbeat, 60_000).unref();

let ticking = false;
async function heartbeat() {
  if (ticking || Date.now() - mine.lastTick < 25 * 60_000 || !mine.promises.some(agent.isOpen)) return;
  ticking = true;
  try { await awake.during(async () => { await inTurn(mine, async () => { await agent.tick(mine, OWNER_CTX, 4); save(mine); }); while (mailing) await nap(300); await mailbeat(); await flush(); }); }
  catch (e) { console.error('[heartbeat]', e.message); }
  finally { ticking = false; }
}
setInterval(heartbeat, 20_000).unref();
setInterval(() => awake.look(), 5000).unref();

// The guide's sample is done for real once, so visitors need not wait for it.
let tries = 0;
async function rehearse() {
  if (tries >= 4 || example.read() || !(await attached()).openrouter) return;
  tries++;
  try { await agent.rehearse(); console.log('[example] the guide\'s sample is ready'); } catch (e) { console.error('[example]', e.message); }
}
setTimeout(rehearse, 30_000).unref();
setInterval(rehearse, 20 * 60_000).unref();

awake.look();
server.listen(PORT, () => { console.log(`Loose Ends is being worn on :${server.address().port}`); heartbeat(); setTimeout(mailbeat, 3000); setTimeout(pullbeat, 8000).unref(); setTimeout(pushbeat, 10_000).unref(); });
