import { createHash } from 'node:crypto';
import { call } from './gateway.js';
import { clock, note } from './agent.js';

const HOME = 'Loose Ends';
const TITLE = 'Loose Ends promises';
const MAX = 10;
let prefix = null;

async function api(path, opts = {}) {
  for (const pre of prefix !== null ? [prefix] : ['/v1', '']) {
    try {
      const r = await (
        await call('notion', pre + path, { ...opts, headers: { 'Notion-Version': '2022-06-28' } })
      ).json();
      prefix = pre;
      return r;
    } catch (e) {
      if (
        prefix === null &&
        pre &&
        [400, 404].includes(e.status) &&
        /invalid_request_url|not found/i.test(e.message)
      ) {
        continue;
      }
      throw e;
    }
  }
}

const words = (s) => [{ type: 'text', text: { content: String(s || '').slice(0, 1900) } }];
const titleOf = (x) =>
  (x.title || Object.values(x.properties || {}).find((p) => p.type === 'title')?.title || [])
    .map((t) => t.plain_text || t.text?.content || '')
    .join('')
    .trim();

export async function board(s) {
  if (s.notion?.db) return s.notion;
  const find = async (query, value) =>
    ((await api('/search', { json: { query, filter: { property: 'object', value } } })).results || []).find(
      (x) => titleOf(x) === query && !x.archived,
    );
  let db = await find(TITLE, 'database');
  if (!db) {
    const home = await find(HOME, 'page');
    if (!home) throw new Error(`make a Notion page called "${HOME}" and share it with the integration`);
    const select = (...names) => ({ select: { options: names.map(([name, color]) => ({ name, color })) } });
    db = await api('/databases', {
      json: {
        parent: { type: 'page_id', page_id: home.id },
        icon: { type: 'emoji', emoji: '🧶' },
        title: words(TITLE),
        properties: {
          Promise: { title: {} },
          Status: select(
            ['To do', 'gray'],
            ['Ready to check', 'yellow'],
            ['Late', 'red'],
            ['Kept', 'green'],
            ['Let go', 'brown'],
          ),
          For: { rich_text: {} },
          Due: { date: {} },
          'Your words': { rich_text: {} },
          Work: { rich_text: {} },
          'Needs you': { rich_text: {} },
          Box: { url: {} },
        },
      },
    });
  }
  s.notion = { db: db.id, url: db.url || '', pages: {} };
  return s.notion;
}

const status = (p, now) =>
  p.state === 'kept'
    ? 'Kept'
    : p.state === 'dropped'
      ? 'Let go'
      : now > p.due
        ? 'Late'
        : p.draft
          ? 'Ready to check'
          : 'To do';
export function card(p, now) {
  return {
    Promise: { title: words(p.what) },
    Status: { select: { name: status(p, now) } },
    For: { rich_text: words(p.who) },
    Due: { date: { start: new Date(p.due).toISOString() } },
    'Your words': { rich_text: words(p.quote) },
    Work: {
      rich_text: words(
        p.draft
          ? p.draft.pull
            ? `Pull request: ${p.draft.pull.url}`
            : p.draft.file?.name || 'A message is drafted'
          : '',
      ),
    },
    'Needs you': { rich_text: words((p.draft?.gaps || []).join(', ')) },
    Box: { url: /^https:/.test(p.draft?.box || '') ? p.draft.box : null },
  };
}

export async function sync(s) {
  const b = await board(s);
  const now = clock(s);
  let n = 0;
  for (const p of s.promises) {
    if (n >= MAX) break;
    const properties = card(p, now);
    const hash = createHash('sha1').update(JSON.stringify(properties)).digest('hex');
    const had = b.pages[p.id];
    if (had?.hash === hash) continue;
    if (had) await api(`/pages/${had.page}`, { method: 'PATCH', json: { properties } });
    const page =
      had?.page ||
      (
        await api('/pages', {
          json: { parent: { database_id: b.db }, icon: { type: 'emoji', emoji: '🧶' }, properties },
        })
      ).id;
    b.pages[p.id] = { page, hash };
    n++;
    if (!had) note(s, p, `Added "${p.what}" to your Notion board`, 'Notion');
  }
  for (const id of Object.keys(b.pages)) {
    if (n < MAX && !s.promises.some((p) => p.id === id)) {
      await api(`/pages/${b.pages[id].page}`, { method: 'PATCH', json: { archived: true } });
      delete b.pages[id];
      n++;
    }
  }
  return n;
}
