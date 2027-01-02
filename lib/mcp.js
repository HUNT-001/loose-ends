import * as agent from './agent.js';
import { isoWall, toWall } from './when.js';

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const id = { type: 'string', description: 'The promise id, from list_promises' };

export const TOOLS = [
  {
    name: 'list_promises',
    title: 'List promises',
    description:
      'The promises on the sweater, soonest due first. Shows who each is to, when it is due, whether it is late and whether the work is done.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['open', 'kept', 'let_go', 'all'], description: 'Default: open' },
        due_within_days: {
          type: 'number',
          description: 'Only open promises due within this many days, late ones included',
        },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'get_promise',
    title: 'Get a promise',
    description:
      "Everything about one promise: the exact words it was made in, the deadline, the finished work and its file, every fact taken from the owner's files with its quote, what is still unknown, and the timeline of what happened.",
    inputSchema: { type: 'object', properties: { promise_id: id }, required: ['promise_id'] },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'add_promises',
    title: 'Add promises',
    description:
      'Finds the promises the owner made in some text (a sentence, a chat, meeting notes) and knits them onto the sweater. Promises made by other people are ignored. Returns what was added, each with the exact quote that proves it.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'What the owner said or wrote' },
        my_name: {
          type: 'string',
          description: "The owner's name as it appears in the chat, if it is a chat",
        },
      },
      required: ['text'],
    },
  },
  {
    name: 'do_the_work',
    title: 'Do the work',
    description:
      "Starts doing the promised work: a PowerPoint deck, Word document, Excel sheet or message, built and checked, with gaps filled from the owner's files and filed in Box. It takes one to three minutes, so this returns at once. Call get_promise afterwards to see progress and the result. Nothing is sent to anyone.",
    inputSchema: { type: 'object', properties: { promise_id: id }, required: ['promise_id'] },
  },
  {
    name: 'settle_promise',
    title: 'Settle a promise',
    description:
      'Records what happened to a promise: kept, moved to a new time, let go, or not a promise after all (removes it). Only do this when the owner has told you so.',
    inputSchema: {
      type: 'object',
      properties: {
        promise_id: id,
        action: { type: 'string', enum: ['kept', 'move', 'let_go', 'not_a_promise'] },
        new_due: { type: 'string', description: 'For move: the new local date and time, YYYY-MM-DDTHH:MM' },
      },
      required: ['promise_id', 'action'],
    },
    annotations: { destructiveHint: true },
  },
  {
    name: 'search_my_files',
    title: 'Search my files',
    description:
      'Searches the owner\'s "Loose Ends Library" folder in Box, by words and by meaning. Returns passages with their file and place in the file.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    annotations: { readOnlyHint: true },
  },
];

const fail = (message) => {
  throw Object.assign(new Error(message), { tool: true });
};

export function mcpServer({ ctx, inTurn, save, version }) {
  const s = () => ctx.s;
  const local = (ms) => `${isoWall(toWall(ms, s().tz))} (owner's local time)`;
  const find = (pid) =>
    s().promises.find((p) => p.id === pid) ||
    fail(`No promise has the id ${pid}. Use list_promises to see the ids.`);
  const brief = (p) => {
    const now = agent.clock(s());
    return {
      id: p.id,
      what: p.what,
      to: p.who || null,
      due: local(p.due),
      state: { open: 'open', kept: 'kept', dropped: 'let_go' }[p.state],
      late: p.state === 'open' && now > p.due,
      work: agent.progress.has(p.id)
        ? 'in progress'
        : p.draft
          ? p.draft.file
            ? p.draft.file.name
            : 'message drafted'
          : 'not started',
      box: p.draft?.box || null,
    };
  };
  const full = (p) => ({
    ...brief(p),
    their_words: p.quote,
    deadline_was_guessed: Boolean(p.guessed),
    times_moved: p.moves,
    track_record: p.record || null,
    now_doing: agent.progress.get(p.id)?.line || null,
    work: p.draft
      ? {
          kind: p.draft.pull ? 'pull request' : p.draft.file?.kind || 'message',
          pull_request: p.draft.pull?.url || null,
          file: p.draft.file?.name || null,
          box: p.draft.box || null,
          note_or_message: p.draft.text,
          from_their_files: (p.draft.sources || []).map((x) => ({
            value: x.value,
            what: x.name,
            file: x.file,
            where: x.where || null,
            quote: x.quote,
          })),
          still_unknown: p.draft.gaps || [],
          estimates_to_check: p.draft.checks || [],
          steps: (p.draft.steps || []).map((x) => `${x.name}${x.detail ? `: ${x.detail}` : ''}`),
        }
      : null,
    timeline: (p.trail || []).map((t) => `${local(t.at)} ${t.text}${t.via ? ` (${t.via})` : ''}`),
  });

  const tools = {
    async list_promises({ status = 'open', due_within_days } = {}) {
      const want = { open: ['open'], kept: ['kept'], let_go: ['dropped'], all: ['open', 'kept', 'dropped'] }[
        status
      ] || ['open'];
      const limit = Number.isFinite(due_within_days)
        ? agent.clock(s()) + due_within_days * 86_400_000
        : Infinity;
      return s()
        .promises.filter((p) => want.includes(p.state) && (p.state !== 'open' || p.due <= limit))
        .sort((a, b) => a.due - b.due)
        .map(brief);
    },
    async get_promise({ promise_id }) {
      return full(find(promise_id));
    },
    async add_promises({ text, my_name }) {
      if (typeof text !== 'string' || !text.trim()) fail('text is empty.');
      if (text.length > 12_000) fail('That is too long. Send the last part.');
      return inTurn(s(), async () => {
        if (typeof my_name === 'string' && my_name.trim()) s().me = my_name.trim().slice(0, 40);
        const fresh = await agent.tell(s(), text, ctx);
        save();
        return {
          added: fresh.map((p) => ({ ...brief(p), their_words: p.quote, deadline_was_guessed: p.guessed })),
          sweater_says: s().say,
        };
      });
    },
    async do_the_work({ promise_id }) {
      const p = find(promise_id);
      if (p.state !== 'open') fail('That promise is already settled.');
      if (agent.progress.has(p.id)) {
        return { started: false, why: 'already working on it', now_doing: agent.progress.get(p.id).line };
      }
      inTurn(s(), async () => {
        await agent.work(s(), p, ctx);
        save();
      }).catch((e) => console.error('[mcp] work failed:', e.message));
      return { started: true, next: 'Call get_promise with this id in a minute or two to see the result.' };
    },
    async settle_promise({ promise_id, action, new_due }) {
      const p = find(promise_id);
      const act =
        { kept: 'keep', move: 'move', let_go: 'drop', not_a_promise: 'remove' }[action] ||
        fail('action must be kept, move, let_go or not_a_promise.');
      let due;
      if (act === 'move') {
        const m = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d)$/.exec(String(new_due || ''));
        if (!m) fail("For move, give new_due as YYYY-MM-DDTHH:MM in the owner's local time.");
        due = Date.parse(`${m[1]}T${m[2]}:00Z`) + s().tz * 60_000;
      }
      return inTurn(s(), async () => {
        try {
          agent.settle(s(), p, act, due, ctx);
        } catch (e) {
          fail(e.message);
        }
        save();
        return { done: action, sweater_says: s().say, promise: act === 'remove' ? null : brief(p) };
      });
    },
    async search_my_files({ query }) {
      if (typeof query !== 'string' || !query.trim()) fail('query is empty.');
      await ctx.library.sync();
      const hits = await ctx.library.search(query, 6);
      return {
        files: ctx.library.names().map((f) => f.name),
        passages: hits.map((c) => ({ file: c.file, where: c.where || null, text: c.text })),
      };
    },
  };

  async function one(msg) {
    const reply = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
    const error = (code, message) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });
    if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return error(-32600, 'Invalid request');
    }
    if (msg.id === undefined) return null;
    switch (msg.method) {
      case 'initialize': {
        const asked = msg.params?.protocolVersion;
        return reply({
          protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'loose-ends', title: 'Loose Ends', version },
          instructions:
            'Loose Ends keeps track of the promises its owner makes, and can do the promised work. Use list_promises to see what is owed and get_promise for the details. Never settle a promise unless the owner says so.',
        });
      }
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools: TOOLS });
      case 'tools/call': {
        const fn = tools[msg.params?.name];
        if (!fn) return error(-32602, `Unknown tool: ${msg.params?.name}`);
        try {
          const out = await fn(msg.params.arguments || {});
          const data = Array.isArray(out) ? { promises: out } : out;
          return reply({
            content: [{ type: 'text', text: JSON.stringify(data, null, 1) }],
            structuredContent: data,
          });
        } catch (e) {
          if (!e.tool) console.error('[mcp]', msg.params.name, e.message);
          return reply({
            content: [
              { type: 'text', text: e.tool ? e.message : 'Something went wrong on the sweater. Try again.' },
            ],
            isError: true,
          });
        }
      }
      default:
        return error(-32601, `Method not found: ${msg.method}`);
    }
  }

  return async (body) => {
    if (Array.isArray(body)) {
      const out = (await Promise.all(body.map(one))).filter(Boolean);
      return out.length ? out : null;
    }
    return one(body);
  };
}
