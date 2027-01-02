import { toWall, DAY } from './when.js';
import { speak, attached } from './partners.js';
import { sendOwner, owners } from './mail.js';
import { log, isOpen, clock } from './agent.js';
import { risk } from './record.js';

const FROM = Number(process.env.LOOSE_ENDS_MORNING || 8);
const UNTIL = FROM + 4;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const who = (p) => (p.who && !p.what.toLowerCase().includes(p.who.toLowerCase()) ? `, for ${p.who}` : '');
const say = (p) => `${p.what}${who(p)}`;
const hour = (d) => {
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
};
const plain = (g) =>
  String(g)
    .replace(/[[\]]/g, '')
    .replace(/^\s*gap\s*:\s*/i, '')
    .trim();
const dayOf = (t, tz) => Math.floor(toWall(t, tz) / DAY);

function when(p, now, tz) {
  const d = new Date(toWall(p.due, tz));
  const away = dayOf(p.due, tz) - dayOf(now, tz);
  if (p.due < now) {
    const late = dayOf(now, tz) - dayOf(p.due, tz);
    return late < 1 ? 'was due earlier today' : late === 1 ? 'was due yesterday' : `is ${late} days late`;
  }
  return `is due ${away === 0 ? 'today' : away === 1 ? 'tomorrow' : away < 7 ? `on ${DAYS[d.getUTCDay()]}` : `on ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`} at ${hour(d)}`;
}

function state(p) {
  if (!p.draft) return 'I have not started it yet.';
  const made = p.draft.file
    ? `I have made the ${{ xlsx: 'spreadsheet', pptx: 'slides', docx: 'document' }[p.draft.file.ext] || 'file'}`
    : 'I have written the draft';
  const gaps = (p.draft.gaps || []).map(plain).filter(Boolean);
  return gaps.length
    ? `${made}. It still needs ${gaps.length === 1 ? 'one thing' : `${gaps.length} things`} from you: ${gaps.slice(0, 2).join(', and ')}${gaps.length > 2 ? ', and more' : ''}.`
    : `${made}, so all you have to do is read it and send it.`;
}

export function script(s, now) {
  const open = s.promises.filter(isOpen).sort((a, b) => a.due - b.due);
  if (!open.length) return '';
  const d = new Date(toWall(now, s.tz));
  const late = open.filter((p) => p.due < now).length;
  const kept = s.promises.filter((p) => p.state === 'kept' && now - p.closed < 7 * DAY).length;
  const [first, ...others] = open;
  const risky = open.find((p) => risk(s, p));
  return [
    `Good morning. It's your sweater, and it's ${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}.`,
    `You have ${open.length === 1 ? 'one promise' : `${open.length} promises`} on the needles${late ? `, and ${late === 1 ? 'one is' : `${late} are`} unravelling` : ''}.`,
    `${late ? 'Unravelling now' : 'First'}: ${say(first)}. It ${when(first, now, s.tz)}. ${state(first)}`,
    ...others
      .slice(0, 2)
      .map((p, i) => `${i ? 'And' : 'Then'}, ${say(p)}. It ${when(p, now, s.tz)}. ${state(p)}`),
    others.length > 2 ? `${others.length - 2} more can wait.` : '',
    risky ? `Be careful with ${say(risky)}. ${risk(s, risky)}` : '',
    kept ? `You kept ${kept} this week, and I noticed.` : '',
    'Reply done when one is finished, and I will light up its row.',
  ]
    .filter(Boolean)
    .join(' ');
}

export function headline(s, now) {
  const open = s.promises.filter(isOpen);
  const late = open.filter((p) => p.due < now).length;
  const today = open.filter((p) => p.due >= now && dayOf(p.due, s.tz) === dayOf(now, s.tz)).length;
  const n = (k, word = 'promise') => `${k === 1 ? 'one' : k} ${word}${k === 1 ? '' : 's'}`;
  return late
    ? `☀️ Good morning! I am coming apart: ${n(late)} ${late === 1 ? 'is' : 'are'} late`
    : today
      ? `☀️ Good morning! ${n(today).replace(/^./, (c) => c.toUpperCase())} due today`
      : `☀️ Good morning! You have ${n(open.length)} to keep`;
}

export async function morning(s, { force = false } = {}) {
  if (!s.mail || !owners(s).length) return false;
  const now = clock(s);
  const wall = new Date(toWall(now, s.tz));
  const day = wall.toISOString().slice(0, 10);
  if (!force && (s.noteDay === day || wall.getUTCHours() < FROM || wall.getUTCHours() >= UNTIL)) return false;
  const text = script(s, now);
  if (!text) return false;
  let attachments = [];
  if ((await attached()).deepgram) {
    try {
      attachments = [
        {
          filename: `morning-note-${day}.mp3`,
          content: (await speak(text)).toString('base64'),
          content_type: 'audio/mpeg',
        },
      ];
    } catch (e) {
      console.error('[morning]', e.message);
    }
  }
  const sent = await sendOwner(s, {
    subject: headline(s, now),
    text: `${text}\n\n${attachments.length ? 'You can also listen to this: the voice note is attached.\n\nYour sweater' : 'Your sweater'}`.trim(),
    attachments,
  });
  if (sent.thread_id) s.mail.threads[sent.thread_id] = 'morning';
  s.noteDay = day;
  log(
    s,
    `Sent you the morning ${attachments.length ? 'voice note' : 'note'}`,
    attachments.length ? 'Deepgram, AgentMail' : 'AgentMail',
  );
  return true;
}
