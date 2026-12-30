// AgentMail: the sweater's own inbox. The wearer forwards it a thread, and the
// promises in it are knitted in. When work is done, the draft (and its file)
// goes to the wearer, and only the wearer, to check. Replying to that email
// settles the promise, or sends the work on, but only to an address the
// wearer typed in that reply, and only once nothing in it is still a gap.
// Mail from anyone else is never read into the model: anyone can write to an
// inbox, so a stranger's mail is labelled and left alone.
import { randomBytes } from 'node:crypto';
import { call } from './gateway.js';
import * as agent from './agent.js';
import { parseWhen } from './when.js';

let hookRefused = 0; // don't nag a gateway that said no
let prefix = null; // whether the gateway wants /v0 in front, learned on first use
async function am(path, opts = {}) {
  for (const pre of prefix !== null ? [prefix] : ['/v0', '']) {
    try {
      const r = await call('agentmail', pre + path, opts);
      prefix = pre;
      const t = await r.text();
      return t ? JSON.parse(t) : {};
    } catch (e) { if (prefix === null && pre === '/v0' && e.status === 404) continue; throw e; }
  }
}

export const owners = (s) => [...new Set([s.email, ...(process.env.LOOSE_ENDS_EMAIL || '').split(',')].map((x) => String(x || '').trim().toLowerCase()).filter(Boolean))];
const addressOf = (from) => String(from || '').match(/[^\s<>"]+@[^\s<>"]+/)?.[0]?.toLowerCase() || '';
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i;

// Finds the sweater's inbox, or makes it once.
export async function inbox(s) {
  if (s.mail?.inbox) return s.mail;
  const list = await am('/inboxes?limit=50', { method: 'GET' });
  let box = (list.inboxes || []).find((x) => x.client_id === 'loose-ends-sweater');
  if (!box) box = await am('/inboxes', { json: { username: `loose-ends-${randomBytes(3).toString('hex')}`, display_name: 'Loose Ends sweater', client_id: 'loose-ends-sweater' } });
  s.mail = { inbox: box.inbox_id, address: box.email || box.inbox_id, seen: [], threads: {}, hook: '' };
  agent.log(s, `I have my own email now: ${s.mail.address}. Forward me anything you promised.`, 'AgentMail');
  return s.mail;
}

// Asks AgentMail to ping this Sprite when mail arrives, which also wakes it.
// The ping carries no trust: it only makes the sweater go and look.
export async function hook(s, url) {
  if (!s.mail || s.mail.hook === url || Date.now() - hookRefused < 3_600_000) return;
  try {
    await am('/webhooks', { json: { url, event_types: ['message.received'], inbox_ids: [s.mail.inbox], client_id: `loose-ends-hook-${s.mail.inbox}`.slice(0, 120) } });
  } catch (e) { if (!/409|already/i.test(e.message)) { hookRefused = Date.now(); throw e; } }
  s.mail.hook = url;
}

const COMMANDS = [
  [/^\W*(done|kept|did it|sent it|delivered)\b/i, 'keep'],
  [/^\W*(drop|let (it )?go|cancel|can'?t do it)\b/i, 'drop'],
  [/^\W*(move|push|postpone|snooze)\b/i, 'move'],
  [/\bsend (?:it |this )?(?:on )?to\s+(\S+@\S+)/i, 'send'],
];

// Reads new mail. Returns the promises it knitted in.
export async function check(s, ctx) {
  const m = await inbox(s), me = owners(s);
  const list = await am(`/inboxes/${encodeURIComponent(m.inbox)}/messages?limit=20`, { method: 'GET' });
  const knitted = [];
  for (const head of (list.messages || []).slice().reverse()) {
    if (m.seen.includes(head.message_id) || (head.labels || []).some((l) => ['sent', 'knitted', 'ignored'].includes(l))) continue;
    m.seen.push(head.message_id); m.seen.splice(0, m.seen.length - 300);
    const from = addressOf(head.from);
    if (from === m.address.toLowerCase()) continue;
    const label = (l) => am(`/inboxes/${encodeURIComponent(m.inbox)}/messages/${encodeURIComponent(head.message_id)}`, { method: 'PATCH', json: { add_labels: [l] } }).catch(() => {});
    if (!me.includes(from)) {
      agent.log(s, `Ignored an email from ${from || 'someone'}, because I only read mail from you`, 'AgentMail');
      await label('ignored');
      continue;
    }
    const full = await am(`/inboxes/${encodeURIComponent(m.inbox)}/messages/${encodeURIComponent(head.message_id)}`, { method: 'GET' });
    const reply = String(full.extracted_text || '').trim(), whole = String(full.text || full.extracted_text || full.preview || '').slice(0, 12_000);
    const pid = m.threads[full.thread_id], p = pid && s.promises.find((x) => x.id === pid);
    if (p && reply) {
      const [, act] = COMMANDS.find(([re]) => re.test(reply)) || [];
      if (act) { await command(s, ctx, p, act, reply, full); await label('knitted'); continue; }
    }
    // In a reply to one of my own emails, only the new words count: the quoted
    // part underneath is my own list of promises.
    if (pid && !reply) { await label('knitted'); continue; }
    const got = await agent.tell(s, pid ? reply : `${full.subject ? `Subject: ${full.subject}\n\n` : ''}${whole}`, ctx);
    for (const x of got) agent.note(s, x, `Came in by email${full.subject ? `: "${String(full.subject).slice(0, 60)}"` : ''}`, 'AgentMail');
    knitted.push(...got);
    if (!got.length) agent.log(s, `Read your email${full.subject ? ` "${String(full.subject).slice(0, 60)}"` : ''} and found no promises in it`, 'AgentMail');
    await label('knitted');
  }
  return knitted;
}

async function command(s, ctx, p, act, reply, full) {
  if (act === 'send') return sendOn(s, ctx, p, reply.match(COMMANDS[3][0])[1].replace(/[.,;:)>]+$/, ''), full);
  if (act === 'move') {
    const when = parseWhen(reply.replace(/^\W*\w+\s*(it\s*)?(to\s*)?/i, ''), agent.clock(s), s.tz);
    if (!when) return tellOwner(s, p, full, `I did not understand the new time for "${p.what}". Please reply with something like "move to Friday 5pm".`);
    try { agent.settle(s, p, 'move', when.due ?? when, ctx); } catch (e) { return tellOwner(s, p, full, e.message); }
    return;
  }
  try { agent.settle(s, p, act, 0, ctx); agent.note(s, p, `You said "${reply.split('\n')[0].slice(0, 40)}" by email`, 'AgentMail'); } catch { /* already settled */ }
}

export async function sendOwner(s, { subject, text, attachments = [] }) {
  return am(`/inboxes/${encodeURIComponent(s.mail.inbox)}/messages/send`, { json: { to: owners(s)[0], subject, text, attachments } });
}

async function tellOwner(s, p, full, text) {
  const to = owners(s)[0];
  if (!to) return;
  await am(`/inboxes/${encodeURIComponent(s.mail.inbox)}/messages/send`, { json: { to, subject: `Re: ${full.subject || p.what}`, text: `${text}\n\nYour sweater` } });
  agent.log(s, text, 'AgentMail');
}

const ROOM = 4_500_000; // AgentMail takes 6 MB per message, in base64
function attachment(p, ctx) {
  const f = p.draft?.file, buf = f && ctx.vault.get(f.id);
  return buf && buf.length < ROOM ? [{ filename: f.name, content: buf.toString('base64'), content_type: { pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }[f.ext] || 'application/octet-stream' }] : [];
}
export const gapsLeft = (p) => (p.draft?.gaps?.length || 0) + ((p.draft?.text || '').match(/\[[^\]\n]{1,100}\]/g) || []).length;

// The wearer asked, in their own reply, for the work to go to this address.
async function sendOn(s, ctx, p, to, full) {
  if (!EMAIL.test(to)) return tellOwner(s, p, full, `"${to}" does not look like an email address, so I did not send anything.`);
  if (!p.draft) return tellOwner(s, p, full, `I have not finished "${p.what}" yet, so I did not send anything.`);
  const left = gapsLeft(p);
  if (left) return tellOwner(s, p, full, `"${p.what}" still has ${left > 1 ? `${left} blanks` : 'one blank'} in square brackets, and I won't send blanks to ${to}. Please tell me what goes there, press "Do it again" on my page, and then reply here again.`);
  const sent = await am(`/inboxes/${encodeURIComponent(s.mail.inbox)}/messages/send`, { json: {
    to, cc: owners(s)[0], subject: p.draft.file ? `As promised: ${agent.titleFor(p.draft.file.name.replace(/\.\w+$/, ''), p.who)}` : `As promised: ${p.what.replace(/^(?:send|give|write|email|tell)\s+(?:to\s+)?/i, '').replace(new RegExp(`^${(p.who || '\u0000').replace(/[^\p{L}\p{N} ]/gu, '.')}\\s+`, 'iu'), '')}`, text: p.draft.text, attachments: attachment(p, ctx) } });
  agent.note(s, p, `Sent "${p.what}" to ${to}, as you asked by email${sent.message_id ? '' : ' (not confirmed)'}`, 'AgentMail');
  agent.settle(s, p, 'keep', 0, ctx);
}

// The email that comes with finished work: what it is, what to check, what to do.
const LINE = '----------------------------------------';
export function letter(p, left = gapsLeft(p)) {
  const d = p.draft, kind = { pptx: 'slides', docx: 'document', xlsx: 'spreadsheet' }[d.file?.ext] || 'message', are = kind === 'slides' ? 'are' : 'is';
  const name = d.file ? agent.titleFor(d.file.name.replace(/\.\w+$/, ''), p.who) : p.what, whom = p.who ? ` for ${p.who}` : '';
  const blanks = [...new Set([...(d.gaps || []), ...(d.text.match(/\[[^\]\n]{1,100}\]/g) || []).map((g) => g.slice(1, -1).replace(/^\s*gap\s*:\s*/i, ''))])];
  const subject = d.late ? `🧵 Help, I'm unravelling! This is late: ${p.what}`
    : d.pull ? `🧶 Pull request ready: ${d.pull.title}`
    : left ? `🧶 Almost done: ${name}${d.file ? whom : ''} (I need ${blanks.length === 1 ? 'one detail' : `${blanks.length} details`} from you)`
      : `🧶 Finished! ${name}${d.file ? whom : ''} is ready for you to check`;
  const facts = [...new Map((d.sources || []).map((x) => [`${x.file} ${x.quote}`, x])).values()];
  const part = (title, list) => (list.length ? [title, ...list.map((x) => `- ${x}`), ''] : []);
  const text = [
    'Hello,', '',
    d.late ? `You promised to ${p.what[0].toLowerCase()}${p.what.slice(1)}, and it is now late. I wrote an honest note you can send${p.who ? ` to ${p.who}` : ''}.`
      : `You promised to ${p.what[0].toLowerCase()}${p.what.slice(1)}. I have done the work, so you only need to check it.`,
    ...(d.file ? ['', `The ${kind} ${are} attached: ${d.file.name}`] : []),
    ...(d.pull ? ['', `The pull request is here: ${d.pull.url}`, 'It is a draft. Please review it and merge it yourself, because I never merge. When it is merged, I will mark this promise as kept.'] : []), '',
    ...part(`I still need ${blanks.length === 1 ? 'one detail' : 'these details'} from you:`, blanks),
    ...part('Please check these amounts. They are my estimates:', d.checks || []),
    p.who ? `Here is the message for ${p.who}:` : 'Here is the draft:', LINE, d.text, LINE, '',
    ...part('Where I found the facts:', facts.map((x) => `"${x.quote}" (from ${x.file}${x.url?.startsWith('http') ? `, ${x.url}` : ''})`)),
    'What would you like to do? Reply with one of these:',
    `- send it to name@example.com${left ? ' (after the missing details are filled in)' : ' (I will send it and copy you)'}`,
    '- done (if you sent it yourself)', '- move to Friday 5pm', '- drop', '',
    'If you write anything else, I will read it as a new promise.', '', 'Yours, itchily,', 'Your sweater',
  ].join('\n');
  return { subject: subject.slice(0, 140), text };
}

// Sends each new or changed draft to the wearer to check.
export async function notify(s, ctx) {
  const to = owners(s)[0];
  if (!to || !s.mail) return 0;
  let n = 0;
  for (const p of s.promises) {
    if (!agent.isOpen(p) || !p.draft || p.mailed >= p.draft.at) continue;
    const d = p.draft, left = gapsLeft(p);
    const { subject, text } = letter(p, left);
    const sent = await am(`/inboxes/${encodeURIComponent(s.mail.inbox)}/messages/send`, { json: { to, subject, text, attachments: attachment(p, ctx) } });
    if (sent.thread_id) { s.mail.threads[sent.thread_id] = p.id; const ids = Object.keys(s.mail.threads); for (const k of ids.slice(0, Math.max(0, ids.length - 100))) delete s.mail.threads[k]; }
    p.mailed = d.at;
    agent.note(s, p, `Emailed you ${d.file ? d.file.name : `the draft for "${p.what}"`} to check`, 'AgentMail');
    n++;
  }
  return n;
}
