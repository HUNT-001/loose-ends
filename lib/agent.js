import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DAY, HOUR, parseWhen } from './when.js';
import * as brain from './brain.js';
import * as partners from './partners.js';
import * as files from './files.js';
import { citeFigures, fillGaps, PRIVATE, quoteLines, signAs, textOf, unknowns } from './fill.js';
import { webLibrary } from './web.js';
import { risk } from './record.js';
import * as example from './example.js';
import * as github from './github.js';
import { sampleLibrary } from './library.js';
import { DIR } from './store.js';
import { vault } from './vault.js';

export const blank = () => ({ promises: [], log: [], me: '', tz: 0, shift: 0, lastTick: 0, say: '' });
export const clock = (s) => Date.now() + s.shift;
// "Goa trip budget for Meera" reads oddly in a note to Meera.
export const titleFor = (title, who) => (who ? String(title).replace(new RegExp(`\\s*(?:[-\\u2013\\u2014,:]|for)\\s*${who.replace(/[^\p{L}\p{N} ]/gu, '.')}\\s*$`, 'iu'), '') : String(title)) || title;
export const isOpen = (p) => p.state === 'open';

const COLORS = 10;
export function log(s, text, via = '') {
  s.log.unshift({ id: randomUUID().slice(0, 8), at: clock(s), text, via });
  s.log.length = Math.min(s.log.length, 60);
}
// The same, also kept on the promise itself, so each band has its own story.
export function note(s, p, text, via = '') {
  log(s, text, via);
  (p.trail ??= []).push({ at: clock(s), text, via });
  if (p.trail.length > 40) p.trail.splice(1, p.trail.length - 40); // keep how it began
}

// real = the owner's own sweater. Visitors get a sandbox, which must never
// write to the owner's Box or Pinecone.
export async function tell(s, text, { real, live = false }) {
  const now = clock(s), saved = !real && !live && example.isSample(text) && example.read();
  const got = saved ? { promises: [{ ...saved.got, due: parseWhen(text, now, s.tz), guessed: false }], say: saved.heard, by: 'model' }
    : await brain.extract(text, { now, tz: s.tz, me: s.me });
  const fresh = [], added = [];
  for (const g of got.promises) {
    const twin = s.promises.find((p) => isOpen(p) && p.what.toLowerCase() === g.what.toLowerCase());
    if (twin) { // the same promise, said again with more to go on
      if (g.quote.length > (twin.quote || '').length) { twin.quote = g.quote; added.push(twin); note(s, twin, `Added your new details to "${twin.what}"`); }
      continue;
    }
    const p = { id: randomUUID(), ...g, made: now, state: 'open', moves: 0, color: s.promises.length % COLORS, record: '' };
    p.record = partners.trackRecord(await recall(s, p, real));
    s.promises.push(p);
    fresh.push(p);
    note(s, p, `Knitted in a new promise: ${p.what}`, saved ? 'OpenRouter, saved from a real run' : got.by === 'model' ? 'OpenRouter' : 'pattern match');
    if (real) remember(p);
  }
  s.say = got.promises.length && !fresh.length ? added.length ? `I already had "${added[0].what}", so I added your new details to it. Press ${added[0].draft ? 'Do it again' : 'Do it for me'} to use them.` : 'You already told me about that promise. I am wearing it.' : got.say;
  const worst = fresh.find((p) => /dropped|late|moved/.test(p.record));
  if (worst) s.say = `${worst.record} I have not forgotten, but I knitted this one in anyway.`;
  return fresh;
}

async function recall(s, p, real) {
  if (real && (await partners.attached()).pinecone) {
    try { return await partners.recall(p); } catch (e) { console.error('[pinecone]', e.message); }
  }
  return partners.recallLocally(p, s.promises);
}
async function remember(p) {
  if (!(await partners.attached()).pinecone) return;
  partners.remember({ ...p }).catch((e) => console.error('[pinecone]', e.message));
}

// What the sweater is doing right now, by promise id. Not saved: it only
// matters while the work is happening.
export const progress = new Map();
export const queued = (p, line) => progress.set(p.id, { line, steps: [] });
const NOUN = { slides: 'deck', document: 'document', spreadsheet: 'spreadsheet' };
const BUSY = {
  slides: (pl) => `Knitting ${pl.slides.length + 1} slides. Every line has to fit, I measure.`,
  document: () => 'Typing up the document. These sleeves were not made for keyboards.',
  spreadsheet: () => 'Laying out the spreadsheet. Real formulas, not vibes.',
};

const CHECKED = { slides: (r) => `${r.pages} slides, all the text fits`, document: (r) => `${r.words} words, nothing lost`, spreadsheet: (r) => `${r.rows} rows, the totals add up` };

// ctx: { real, vault, library } — real is the owner's own sweater; vault is where this
// sweater's files go. Visitors must never write to the owner's Box or Pinecone.
export async function work(s, p, ctx) {
  const saved = !ctx.real && !ctx.live && !p.draft && example.isSample(p.quote) && example.read();
  if (saved && ctx.vault.room()) return replay(s, p, ctx, saved);
  const now = clock(s), steps = [], t0 = Date.now();
  // say: the line in the bubble. say.step: one finished link of the chain,
  // kept with the draft so anyone can see how the work was done.
  const say = (line) => progress.set(p.id, { line, steps });
  say.step = (name, detail = '', ok = true) => { steps.push({ name, detail, ok, at: Date.now() - t0 }); say(progress.get(p.id)?.line || ''); };
  try {
    say(`Reading what you promised${p.who ? ` ${p.who}` : ''}.`);
    const done = (await pullRequest(p, ctx, say)) || (await finish(s, p, ctx, now, say));
    if (!done || gone(s, p, ctx)) return;
    const { text, by, plan, built, fellBack, sources = [], from = [] } = done;
    const old = p.draft?.file;
    p.draft = { text, by, at: now, late: now > p.due, gaps: built ? built.gaps : files.gapsIn(text), checks: built?.checks || [], steps, sources, from };
    if (fellBack) p.draft.fellBack = fellBack;
    if (done.pull) {
      p.draft.pull = done.pull;
      note(s, p, `Opened pull request #${done.pull.number} for "${p.what}"`, 'GitHub');
      s.say = done.say || `I opened a pull request for "${p.what}". Please review it, because only you can merge it.`;
    } else if (built) {
      const id = ctx.vault.put(built.buf);
      p.draft.file = { id, name: files.fileName(plan), ext: built.ext, kind: plan.kind, size: built.buf.length, preview: built.preview, report: built.report };
      note(s, p, `Made the ${NOUN[plan.kind]} for "${p.what}": ${p.draft.file.name}`, 'OpenRouter, then checked');
      if (plan.say) s.say = plan.say;
    } else {
      note(s, p, `${p.draft.late ? 'Wrote an apology for' : 'Drafted a message for'} "${p.what}"${fellBack ? ` instead of a file, because ${fellBack}` : ''}`, by === 'model' ? 'OpenRouter' : 'template');
      if (fellBack) s.say = `I tried to make the ${NOUN[done.wanted] || 'file'} but it came out wrong twice, so I wrote a message instead.`;
    }
    if (old && old.id !== p.draft.file?.id) ctx.vault.drop(old.id);
    if (ctx.real && (await partners.attached()).box) {
      say('Filing it in Box.');
      try {
        const stamp = new Date(now).toISOString().slice(0, 16).replace(':', '');
        p.draft.box = p.draft.file
          ? await partners.fileAway(`${stamp} ${p.draft.file.name}`, built.buf, files.MIME[built.ext])
          : await partners.fileAway(`${stamp} ${p.what.replace(/[^\p{L}\p{N} -]/gu, '').slice(0, 60).trim()} ${p.id.slice(0, 4)}.md`, text);
        say.step('Filed it in Box', p.draft.file?.name || 'the message');
        note(s, p, `Saved the work for "${p.what}" in Box`, 'Box');
      } catch (e) { console.error('[box]', e.message); note(s, p, `Box did not accept the work for "${p.what}", but it is safe here`); }
    }
  } finally { progress.delete(p.id); }
}

// A promise about one of the wearer's own repositories becomes a pull request.
async function pullRequest(p, ctx, say) {
  if (!ctx.real || !github.about(p) || !(await partners.attached()).github || !(await brain.hasBrain())) return null;
  try {
    const got = await github.openPull(p, say);
    if (!got) return null;
    const q = got.pull;
    return { ...got, by: 'model', plan: { kind: 'message' }, text: `Hi${p.who ? ` ${p.who}` : ''},\n\nAs promised, I opened a pull request: ${q.title}\n${q.url}\n\nIt changes ${q.plus + q.minus} line${q.plus + q.minus === 1 ? '' : 's'}. Please take a look when you have a moment.` };
  } catch (e) { console.error('[github]', e.message); say.step('GitHub did not accept the change', String(e.message).slice(0, 120), false); return null; }
}
// Closes promises whose pull request a person has merged.
export async function watchPulls(s, ctx) {
  const merged = await github.watch(s.promises);
  for (const p of merged) { note(s, p, `Pull request #${p.draft.pull.number} was merged, so this promise is kept`, 'GitHub'); settle(s, p, 'keep', 0, ctx); }
  return merged.length;
}

// Settled, removed or started over while the work was going on.
const gone = (s, p, ctx) => !isOpen(p) || Boolean(ctx.box && ctx.box.s !== s);

// The guide's sample, from the real run kept in lib/example.js. The steps and
// their times are the real ones; only the waiting is skipped, and the page says so.
const PACE = Number(process.env.LOOSE_ENDS_REPLAY_MS ?? 750);
async function replay(s, p, ctx, { draft, buf, say, at }) {
  const now = clock(s), steps = [];
  try {
    for (const x of draft.steps) {
      progress.set(p.id, { line: 'Playing back the time I did this one for real.', steps });
      await new Promise((ok) => setTimeout(ok, PACE));
      steps.push(x);
    }
    await new Promise((ok) => setTimeout(ok, PACE));
    if (gone(s, p, ctx)) return;
    p.draft = { ...structuredClone(draft), at: now, late: now > p.due, replay: at };
    if (s.me) { p.draft.text = p.draft.text.replace(/\[(?:gap: )?your name\]/gi, s.me); p.draft.gaps = p.draft.gaps.filter((g) => !/^your name$/i.test(g)); }
    if (buf) p.draft.file.id = ctx.vault.put(buf);
    note(s, p, `Made the ${NOUN[draft.file?.kind] || 'message'} for "${p.what}": ${draft.file?.name || ''}`, 'saved from a real run');
    if (say) s.say = say;
  } finally { progress.delete(p.id); }
}
// Does the sample for real and keeps it, if it came out clean.
export async function rehearse(tries = 3) {
  for (let i = 1; ; i++) {
    try { return await rehearseOnce(); } catch (e) { if (i >= tries) throw e; console.log(`   Not good enough: ${e.message}. Trying again.`); }
  }
}
async function rehearseOnce() {
  const s = blank(), v = vault(join(DIR, 'rehearsal')), ctx = { real: false, live: true, vault: v, library: sampleLibrary };
  s.tz = -330; // the sample files are about a trip in India
  try {
    const [p] = await tell(s, example.SAMPLE, ctx);
    if (!p) throw new Error('it did not find the promise');
    const heard = s.say, { what, who, quote, knit, motif } = p;
    await work(s, p, ctx);
    if (!p.draft?.file || p.draft.by !== 'model') throw new Error('no file came out of it');
    if (/gap:? figure/.test(JSON.stringify(p.draft)) || p.draft.gaps.includes('figure')) throw new Error('it has blank figures');
    if (!/^Hi\b|^Hello\b|^Hey\b|^Dear\b/i.test(p.draft.text)) throw new Error('the note does not greet Meera');
    // The sample files hold ₹3,200 of tickets and a ₹9,000 hotel. Only those may be shown as facts.
    const t = p.draft.file.preview.table, col = t?.columns.findIndex((c) => /amount|cost|total/i.test(c)) ?? -1;
    const sure = (t?.rows || []).map((r) => r[col]).filter((v) => /^[\d,.]+$/.test(v || '')).reduce((a, v) => a + Number(v.replace(/,/g, '')), 0);
    if (sure !== 12200) throw new Error(`it shows ${sure} as confirmed instead of 12200`);
    if ((p.draft.file.preview.table?.columns.length || 9) > 5) throw new Error('the table is too wide');
    example.keep({ at: Date.now(), got: { what, who, quote, knit, motif }, heard, say: s.say, draft: p.draft, buf: v.get(p.draft.file.id) });
    return p;
  } finally { v.clear(); }
}

// Plan with the model, build it, check it. One retry with the reason; after
// that, fall back to a message and say so.
async function finish(s, p, ctx, now, say) {
  const opts = { now, tz: s.tz, me: s.me, history: p.record, hedge: ctx.real || ctx.live ? 0 : 40_000 };
  if (!(await brain.hasBrain())) return message(s, p, opts);
  const source = brain.sourceOf(p, s.me), slideCount = brain.slideCount(p);
  let retry = null, wanted = '', passages = [];
  if (ctx.library) {
    say('Going through your files.');
    try {
      await ctx.library.sync();
      passages = (await ctx.library.search(`${p.what} ${p.who} ${p.quote}`, 6, { strict: true })).map((c, i) => ({ ...c, tag: `P${i + 1}` }));
    } catch (e) { console.error('[library]', e.message); }
    const n = ctx.library.names().length, hit = [...new Set(passages.map((x) => x.file))];
    say.step('Looked in your files', !n ? 'there are none yet' : hit.length ? `${passages.length} useful passage${passages.length > 1 ? 's' : ''} in ${hit.join(', ')}` : `nothing about this in ${n} file${n > 1 ? 's' : ''}`);
  }
  // Price a budget from what things cost today, not from the model's memory.
  // These pages only inform estimates: they never count as the wearer's facts.
  let prices = [];
  if ((ctx.real || ctx.live) && /\b(budget|cost|expenses?|estimate)\b/i.test(`${p.what} ${p.quote}`) && (await partners.attached()).tavily) {
    say('Checking what things cost.');
    try {
      const web = webLibrary(s.tz, new Date(now).getUTCFullYear()), about = `${p.what} ${p.quote}`.slice(0, 200);
      const found = (await Promise.all([web.search(`${about} train bus fare hotel price`, 3), web.search(`${about} food and local transport cost per person per day`, 3)])).flat();
      prices = [...new Map(found.map((x) => [x.url, x])).values()].slice(0, 5).map((x, i) => ({ ...x, tag: `P${passages.length + i + 1}` }));
      say.step('Checked current prices on the web', prices.length ? [...new Set(prices.map((x) => x.file))].join(', ') : 'found nothing useful', prices.length > 0);
    } catch (e) { console.error('[web]', e.message); say.step('Checked current prices on the web', 'the search failed', false); }
  }
  const shown = [...passages, ...prices];
  for (let attempt = 0; attempt < 2; attempt++) {
    say(attempt ? 'My first try did not pass the check. Trying once more.' : 'Deciding what to make: slides, a document, a spreadsheet or a message.');
    let reply;
    const t1 = Date.now();
    try { reply = await brain.planWork(p, { ...opts, retry, passages: shown }); }
    catch (e) { console.error('[brain] plan failed:', e.message); break; }
    try {
      const read = (r) => files.readPlan(r, { source: [source, ...passages.map((x) => x.text)].join('\n'), slideCount });
      let plan = read(reply);
      say.step(plan.kind === 'message' ? 'Chose a message' : `Chose a ${NOUN[plan.kind]}`, plan.title || '');
      // Second pass: an editor reads it as the recipient would and rewrites it.
      // If the rewrite fails any check, the first draft stands.
      const took = Date.now() - t1;
      if (plan.kind !== 'message' && brain.EDIT && took > brain.EDIT_IF_UNDER) say.step('Skipped the second draft', `the first one took ${Math.round(took / 1000)} seconds, so there was no time`, false);
      else if (plan.kind !== 'message' && brain.EDIT) {
        say(`Reading it back as ${p.who || 'the reader'} would, and rewriting the weak parts.`);
        try {
          const better = read(await brain.improvePlan(p, reply, { ...opts, passages: shown }));
          if (better.kind !== plan.kind) throw new files.Unfit(`it turned the ${NOUN[plan.kind]} into something else`);
          await files.build(structuredClone(better));
          plan = better;
          say.step('Read it back and rewrote it', `a second draft, as ${p.who || 'the reader'} would see it`);
        } catch (e) {
          console.error('[edit]', e.message);
          say.step('Kept the first draft', e instanceof files.Unfit ? `the rewrite failed a check: ${e.message}` : 'the second draft did not arrive in time', false);
        }
      }
      // The note may not state an amount they never gave, and one full of blanks is worse than a plain one.
      // The same goes for one that is not addressed to anybody.
      const greets = (m) => /^(?:hi|hey|hello|dear|good (?:morning|afternoon|evening))\b/i.test(m) || (p.who && m.toLowerCase().startsWith(p.who.toLowerCase()));
      if (plan.kind !== 'message' && plan.kind !== 'spreadsheet' && !greets(plan.message)) plan.message = `Hi${p.who ? ` ${p.who}` : ''},\n\nAs promised, the ${NOUN[plan.kind]} is attached: ${titleFor(plan.title, p.who)}. Please tell me if anything needs changing.\n\n[gap: your name]`;
      if (plan.kind === 'spreadsheet' && (/\[gap: figure\]/.test(plan.message) || !greets(plan.message))) plan.message = `Hi${p.who ? ` ${p.who}` : ''},\n\nAs promised, here is the ${titleFor(plan.title, p.who)}. The total is at the bottom. The amounts in orange are my estimates, so please tell me if any of them look wrong.\n\n[gap: your name]`;
      signAs(plan, s.me);
      const sources = citeFigures(plan, passages, source), before = unknowns(plan);
      if (before && ctx.library?.names().length) {
        say(`There ${before > 1 ? `are ${before} things` : 'is one thing'} I don't know. Checking your files again.`);
        try {
          const got = await fillGaps(plan, ctx.library, brain.lookUp);
          sources.push(...got.sources);
          say.step('Looked up the gaps', `${got.sources.length} of ${got.asked} found, each with a quote`);
        } catch (e) { console.error('[fill]', e.message); say.step('Looked up the gaps', 'the search failed, so I left them blank', false); }
      }
      const still = unknowns(plan, PRIVATE);
      if (still && plan.kind !== 'message' && (await partners.attached()).tavily) {
        say(`${still > 1 ? `${still} things are` : 'One thing is'} not in your files. Looking on the web, and keeping only what a page really says.`);
        try {
          const got = await fillGaps(plan, webLibrary(s.tz, new Date(now).getUTCFullYear()), (sl, ps) => brain.lookUp(sl, ps, { web: true }), { max: 6, skip: PRIVATE });
          sources.push(...got.sources);
          say.step('Looked on the web', `${got.sources.length} of ${got.asked} found, each with a quote and its link`, got.sources.length > 0);
        } catch (e) { console.error('[web]', e.message); say.step('Looked on the web', 'the search failed, so I left them blank', false); }
      }
      const same = (a, b) => a.replace(/[\s,]/g, '').toLowerCase() === b.replace(/[\s,]/g, '').toLowerCase();
      for (const q of quoteLines(passages, textOf(plan), source)) if (!sources.some((x) => q.quote.includes(x.quote) || x.quote.includes(q.quote) || same(x.value, q.value))) sources.push(q);
      const from = [...new Set([...shown.filter((x) => plan.used.includes(x.tag)), ...sources].map((x) => x.file))].map((f) => ({ file: f, url: shown.find((x) => x.file === f)?.url || sources.find((x) => x.file === f)?.url }));
      if (plan.kind === 'message') return { text: plan.message, by: 'model', plan, sources, from };
      wanted = plan.kind;
      if (!ctx.vault.room()) { const m = await message(s, p, opts); return m && { ...m, fellBack: 'this sample sweater already holds its 3 files', wanted }; }
      say(BUSY[plan.kind](plan));
      const built = await files.build(plan);
      say.step(`Built the .${built.ext}`, `${Math.max(1, Math.round(built.buf.length / 1024))} KB`);
      say.step('Opened it again and checked it', CHECKED[plan.kind](built.report));
      say('Opened the file again to check it. Everything fits.');
      return { text: plan.message || `Here it is${p.who ? `, ${p.who}` : ''}: ${plan.title}.`, by: 'model', plan, built, sources, from };
    } catch (e) {
      if (!(e instanceof files.Unfit)) throw e;
      console.error(`[files] attempt ${attempt + 1}:`, e.message);
      say.step(attempt ? 'Second try failed too' : 'Threw it away and started again', e.message, false);
      retry = { reply, reason: e.message };
    }
  }
  // A cover note for a file that does not exist would be a lie: write the whole message.
  const out = await message(s, p, opts);
  return out && { ...out, fellBack: retry ? `the file failed its check (${retry.reason})` : '', wanted };
}
async function message(s, p, opts) {
  try { return await brain.draft(p, opts); }
  catch (e) { console.error('[brain] draft failed:', e.message); note(s, p, `Could not write a draft for "${p.what}". I will try again.`); return null; }
}

async function lateNote(s, p, now) {
  const m = await message(s, p, { now, tz: s.tz, me: s.me, history: p.record, attached: p.draft.file.name });
  if (!m) return;
  Object.assign(p.draft, { text: m.text, by: m.by, at: now, late: true });
  note(s, p, `Wrote an apology for "${p.what}", which is late. The ${NOUN[p.draft.file.kind] || 'file'} has not changed`, m.by === 'model' ? 'OpenRouter' : 'template');
}

// What the sweater does by itself each time it wakes: get ahead of anything due
// within a day, and write the honest note for anything that has just gone late.
export async function tick(s, ctx, max = 2) {
  const now = clock(s);
  s.lastTick = now;
  // One that looks like the ones you usually miss gets started a day earlier.
  const todo = s.promises.filter((p) => isOpen(p) && (p.due - now < (risk(s, p) ? 2 * DAY : DAY)) && (!p.draft || (now > p.due && !p.draft.late)))
    .sort((a, b) => a.due - b.due).slice(0, max);
  for (const p of todo) {
    if (gone(s, p, ctx)) continue; // settled while the last one was being made
    // Finished work that goes late is still finished. Keep the file they may
    // already have checked, and only change the note that goes with it.
    if (p.draft?.file && ctx.vault.has(p.draft.file.id)) await lateNote(s, p, now);
    else {
      const why = p.due - now >= DAY ? risk(s, p) : '';
      p.auto ??= 'schedule'; ctx.mark?.(p);
      if (why) note(s, p, `Started "${p.what}" a day early. ${why}`, 'track record');
      await work(s, p, ctx);
    }
  }
  complain(s);
  return todo.length;
}
export function complain(s) {
  const now = clock(s), worst = s.promises.filter((p) => isOpen(p) && p.due - now < DAY).sort((a, b) => a.due - b.due)[0];
  if (worst) s.say = brain.nag(worst, now);
}

export function settle(s, p, action, arg, ctx) {
  const { real } = ctx;
  const now = clock(s);
  if (action === 'keep' && isOpen(p)) {
    p.state = 'kept'; p.closed = now;
    s.say = now > p.due ? `"${p.what}" is done. It was late, but I am whole again, so I will switch on its lights.` : `"${p.what}" is done, and on time. Look at my lights. LOOK AT THEM!`;
    note(s, p, `You kept "${p.what}"${now > p.due ? ', a little late' : ' on time'}`);
  } else if (action === 'move' && isOpen(p)) {
    if (!(arg > now) || arg > now + 366 * DAY) throw new Error('Pick a time in the next year.');
    p.due = arg; p.moves += 1; p.guessed = false; if (p.draft) p.draft.late = false;
    s.say = `I moved "${p.what}" and sewed on a patch. The patch stays, so we both remember.`;
    note(s, p, `Moved "${p.what}" to a new time${p.moves > 1 ? `, for the ${p.moves === 2 ? 'second' : p.moves === 3 ? 'third' : `${p.moves}th`} time` : ''}`);
  } else if (action === 'drop' && isOpen(p)) {
    p.state = 'dropped'; p.closed = now;
    s.say = `I am letting go of "${p.what}". Please tell ${p.who || 'them'}. Staying silent would be the ugly part.`;
    note(s, p, `You let go of "${p.what}"`);
  } else if (action === 'remove') {
    if (p.draft?.file) ctx.vault.drop(p.draft.file.id);
    s.promises = s.promises.filter((x) => x.id !== p.id);
    p.state = 'gone';
    s.say = 'My mistake. I took it out, and nobody will ever know.';
    note(s, p, `Took out "${p.what}", because it was not a promise`);
    return;
  } else throw new Error('That promise is already settled.');
  if (real) remember(p);
}

export function demo(tz = 0) {
  const s = blank(), now = Date.now();
  s.tz = tz; s.demo = true;
  const add = (what, who, knit, motif, madeH, dueH, extra = {}) => s.promises.push({ id: randomUUID(), what, who, knit, motif,
    quote: '', made: now + madeH * HOUR, due: now + dueH * HOUR, state: 'open', moves: 0, guessed: false, record: '', color: s.promises.length % COLORS, ...extra });
  add('Water the plants while Sam is away', 'Sam', 'SAM PLANTS', 'tree', -120, -40, { state: 'kept', closed: now - 45 * HOUR, quote: "I'll water your plants, go!" });
  add('Call grandma back', 'grandma', 'GRANDMA', 'phone', -70, -31, { quote: "I'll call her back tomorrow, promise" });
  add('Send Priya the workshop slides', 'Priya', 'PRIYA DECK', 'laptop', -30, 20, { moves: 1, quote: "I'll get you the slides by Sunday" });
  add('Pay Leo back for the train tickets', 'Leo', 'PAY LEO', 'coin', -20, 52, { quote: "I'll pay you back after the weekend" });
  add('Return the wrong-size boots', '', 'BOOTS BACK', 'gift', -5, 130, { quote: 'I need to return these boots by Friday' });
  // Made-up past promises, so a visitor can see the track record at work.
  s.history = [['Priya', 'dropped', 0], ['Priya', 'kept', 30], ['Priya', 'kept', -3], ['Leo', 'kept', -5], ['Leo', 'kept', -1], ['grandma', 'dropped', 0]]
    .map(([who, state, lateH], i) => { const due = now - (i + 2) * 7 * DAY; return { who, state, due, closed: due + lateH * HOUR }; });
  s.say = 'Every row on me is a promise you made. The hole is the one to Grandma. Fix that first!';
  s.log = [];
  log(s, 'This is a sample sweater. Only you can see what you do here, and it is deleted later.');
  return s;
}
