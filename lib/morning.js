// The morning note: once a day, on the first wake after 8am, the sweater says
// what is coming loose, in Deepgram's voice, to the owner's own inbox.
import { toWall, DAY } from './when.js';
import { speak, attached } from './partners.js';
import { sendOwner, owners } from './mail.js';
import { log, isOpen, clock } from './agent.js';
import { risk } from './record.js';

const FROM = Number(process.env.LOOSE_ENDS_MORNING || 8), UNTIL = FROM + 4;
const say = (p) => `${p.what}${p.who ? `, for ${p.who}` : ''}`;

export function script(s, now) {
  const open = s.promises.filter(isOpen).sort((a, b) => a.due - b.due);
  if (!open.length) return '';
  const end = (Math.floor(toWall(now, s.tz) / DAY) + 1) * DAY;
  const late = open.filter((p) => p.due < now), today = open.filter((p) => p.due >= now && toWall(p.due, s.tz) < end);
  const later = open.filter((p) => !late.includes(p) && !today.includes(p));
  const list = (l) => l.slice(0, 3).map(say).join('. ') + (l.length > 3 ? `. And ${l.length - 3} more` : '');
  const risky = open.find((p) => risk(s, p));
  return [
    `Good morning. ${open.length} promise${open.length > 1 ? 's' : ''} on the needles.`,
    late.length ? `Unravelling now: ${list(late)}.` : '',
    today.length ? `Due today: ${list(today)}.` : '',
    !late.length && !today.length ? `Nothing is due today. Next is ${say(later[0])}.` : '',
    risky ? `Watch ${say(risky)}. ${risk(s, risky)}` : '',
  ].filter(Boolean).join(' ');
}

// force: the owner asked for it now.
export async function morning(s, { force = false } = {}) {
  if (!s.mail || !owners(s).length) return false;
  const now = clock(s), wall = new Date(toWall(now, s.tz)), day = wall.toISOString().slice(0, 10);
  if (!force && (s.noteDay === day || wall.getUTCHours() < FROM || wall.getUTCHours() >= UNTIL)) return false;
  const text = script(s, now);
  if (!text) return false;
  let attachments = [];
  if ((await attached()).deepgram) {
    try { attachments = [{ filename: `morning-note-${day}.mp3`, content: (await speak(text)).toString('base64'), content_type: 'audio/mpeg' }]; }
    catch (e) { console.error('[morning]', e.message); }
  }
  const sent = await sendOwner(s, { subject: `Your sweater, ${day}`, text: `${text}\n\n${attachments.length ? 'The voice note is attached.' : ''}`.trim(), attachments });
  if (sent.thread_id) s.mail.threads[sent.thread_id] = 'morning';
  s.noteDay = day;
  log(s, `Sent you the morning ${attachments.length ? 'voice note' : 'note'}`, attachments.length ? 'Deepgram, AgentMail' : 'AgentMail');
  return true;
}
