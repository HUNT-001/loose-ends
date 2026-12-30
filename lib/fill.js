// Fills gaps from the wearer's own files. The rule is the same one used for
// promises: no quote, no fact. A value is only accepted if the passage it
// names really contains the quote, and the quote really contains the value.
// Anything else stays a gap.
import { cell, FIGURE, LINK } from './files.js';

const GAP = /\[[^[\]\n]{1,100}\]/g;
const nameOf = (g) => g.slice(1, -1).replace(/^\s*gap\s*:\s*/i, '').trim();
const MAX_SLOTS = 16;

// Visits every piece of text in a plan, always in the same order.
// fn(text, context) returns the replacement text.
function visit(plan, fn) {
  const t = plan.title || '';
  if (plan.title) plan.title = fn(plan.title, 'the title');
  if (plan.subtitle) plan.subtitle = fn(plan.subtitle, `under the title "${t}"`);
  for (const s of plan.slides || []) {
    s.title = fn(s.title, t);
    const w = `${t}, ${s.title}`;
    s.bullets = s.bullets.map((b) => fn(b, w));
    if (s.stat) s.stat = fn(s.stat, w);
    if (s.caption) s.caption = fn(s.caption, w);
    for (const side of [s.left, s.right]) if (side) { side.title = fn(side.title, w); side.bullets = side.bullets.map((b) => fn(b, w)); }
  }
  for (const s of plan.sections || []) {
    s.heading = fn(s.heading, t);
    s.paragraphs = s.paragraphs.map((x) => fn(x, `${t}, ${s.heading}`)); s.bullets = s.bullets.map((x) => fn(x, `${t}, ${s.heading}`));
    if (s.table) s.table.rows = s.table.rows.map((r) => r.map((c, i) => fn(c, `${t}, ${s.heading}, column "${s.table.columns[i]}", row "${r[0]}"`)));
  }
  if (plan.sheet) {
    const { columns, rows } = plan.sheet;
    rows.forEach((r) => {
      const label = r.filter((c, i) => !c.gap && c.v && columns[i].type === 'text').map((c) => c.v).join(', ');
      r.forEach((c, i) => {
        if (!c.gap) return;
        const out = fn(c.v, `${t}, column "${columns[i].name}", row "${label}"`, columns[i]);
        if (out !== c.v) r[i] = typeof out === 'object' ? out : { v: out };
      });
    });
  }
  if (plan.message) plan.message = fn(plan.message, t || 'a message');
}

export function slotsOf(plan) {
  const slots = [];
  visit(plan, (text, where) => { for (const g of text.match(GAP) || []) slots.push({ id: `g${slots.length + 1}`, name: nameOf(g), where, around: text === g ? '' : text.slice(0, 200) }); return text; });
  return slots;
}

// "[your name]" is not something to look up.
const SELF = /^(?:your|my) (?:full |first )?name$/i;
// Nor will a web page know "your city".
export const PRIVATE = /^(?:your|my)\b/i;
export const unknowns = (plan, skip = SELF) => slotsOf(plan).filter((s) => !SELF.test(s.name) && !skip.test(s.name)).length;
export function signAs(plan, me) { if (me) visit(plan, (t) => t.replace(GAP, (g) => (SELF.test(nameOf(g)) ? me : g))); }

const flat = (s) => ` ${String(s).toLowerCase().replace(/(\d),(?=\d)/g, '$1').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
function sameDate(value, quote) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(value);
  if (!m) return false;
  const q = flat(quote), mon = MONTHS[+m[2] - 1];
  return Boolean(mon) && q.includes(` ${m[1]} `) && new RegExp(` ${+m[3]}(?:st|nd|rd|th)? `).test(q) && new RegExp(` (?:${mon}|${mon.slice(0, 3)}) `).test(q);
}
// The reason a value was refused, or '' if it is proven.
export function doubt(a, passages) {
  const p = passages.find((x) => x.tag === a?.passage);
  if (!p) return 'no such passage';
  const value = String(a.value ?? '').trim(), quote = String(a.quote ?? '').trim();
  if (!value || value.length > 120 || /[[\]\n]/.test(value)) return 'no usable value';
  if (flat(quote).trim().length < 3 || !flat(p.text).includes(flat(quote))) return 'the quote is not in the file';
  if (!flat(quote).includes(flat(value)) && !sameDate(value, quote)) return 'the value is not in the quote';
  LINK.lastIndex = 0;
  if (LINK.test(value)) { LINK.lastIndex = 0; return 'links are left for you to add'; }
  return '';
}

const source = (value, name, p, quote) => ({ value, name, file: p.file, where: p.where, quote: quote.replace(/\s+/g, ' ').slice(0, 200), url: p.url, ...(p.web ? { web: true } : {}) });

// ask(slots, passages) -> [{ gap, passage, quote, value }]
// library.query(slot), if given, words the search for each gap (the web needs it short).
export async function fillGaps(plan, library, ask, { max = MAX_SLOTS, skip = SELF } = {}) {
  const slots = slotsOf(plan).filter((s) => !SELF.test(s.name) && !skip.test(s.name)).slice(0, max);
  if (!slots.length || !library) return { asked: 0, sources: [] };
  const seen = new Map();
  for (const s of slots) for (const c of await library.search(library.query ? library.query(s) : `${s.name} ${s.where} ${s.around}`, 3)) if (seen.size < 20 && !seen.has(c.id)) seen.set(c.id, { ...c, tag: `P${seen.size + 1}` });
  const passages = [...seen.values()];
  if (!passages.length) return { asked: slots.length, sources: [] };
  const good = new Map(), sources = [];
  for (const a of await ask(slots, passages)) {
    const slot = slots.find((s) => s.id === a?.gap);
    if (!slot || good.has(slot.id)) continue;
    const why = doubt(a, passages);
    if (why) { console.error(`[fill] kept [${slot.name}]: ${why}`); continue; }
    good.set(slot.id, { value: String(a.value).trim(), quote: String(a.quote), p: passages.find((x) => x.tag === a.passage), slot });
  }
  let n = 0;
  visit(plan, (text, where, column) => {
    let typed = null;
    const out = text.replace(GAP, (g) => {
      const hit = good.get(`g${++n}`);
      if (!hit) return g;
      if (column) { // a spreadsheet cell keeps its type, or it stays a gap
        try { typed = cell(hit.value, column, hit.quote, 0); } catch { return g; }
        if (typed.gap) { typed = null; return g; }
      }
      sources.push(source(hit.value, hit.slot.name, hit.p, hit.quote));
      return hit.value;
    });
    return typed || out;
  });
  return { asked: slots.length, sources };
}

// Figures the model took straight from the files while planning: find the line
// each came from, so nothing from a file goes in unexplained.
export function citeFigures(plan, passages, own) {
  const out = [], said = flat(own), done = new Set();
  const look = (value, name) => {
    const digits = String(value).replace(/,/g, '').match(/\d+(?:\.\d+)?/)?.[0];
    if (!digits || done.has(digits) || said.includes(flat(digits))) return;
    for (const p of passages) {
      const line = p.text.split('\n').find((l) => flat(l).includes(flat(digits)));
      if (line) { done.add(digits); out.push(source(String(value), name, p, line)); return; }
    }
  };
  if (plan.sheet) plan.sheet.rows.forEach((r) => r.forEach((c, i) => { if (typeof c.n === 'number' && !c.est && ['money', 'percent'].includes(plan.sheet.columns[i].type)) look(c.v, `${plan.sheet.columns[i].name}, ${r.find((x) => !x.gap && x.n === undefined)?.v || ''}`.replace(/, $/, '')); }));
  visit(structuredClone(plan), (t) => { for (const f of t.match(FIGURE) || []) look(f, 'figure'); return t; });
  return out;
}

// Everything the finished work says, as one piece of text.
export function textOf(plan) {
  const all = [];
  visit(structuredClone(plan), (t) => { all.push(typeof t === 'string' ? t : t?.v ?? ''); return t; });
  if (plan.sheet) for (const r of plan.sheet.rows) for (const c of r) all.push(String(c.v ?? ''));
  for (const s of plan.slides || []) if (s.notes) all.push(s.notes);
  return all.join('\n');
}

// Lines from the wearer's files that the work visibly took something from: a
// number, date or name that appears in the work and not in their own words.
// Each becomes a quote under "Found in your files", so nothing taken from a
// file goes in unexplained.
const NAME = /\b[A-Z][\p{L}'’-]+(?:\s+(?:[A-Z][\p{L}'’-]+|\d+))+/gu;
const NUM = /\d[\d,.:]*\d|\d{2,}/g;
const YEAR = /^(19|20)\d\d$/;
const DATE = /\b\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s+\d{4})?/gi;
export function quoteLines(passages, text, own) {
  const work = flat(text), said = flat(own), out = [], seen = new Set();
  for (const p of passages) for (const line of p.text.split('\n')) {
    const l = line.trim();
    if (l.length < 6 || l.length > 240 || seen.has(l)) continue;
    const hits = [...new Set([...(l.match(DATE) || []), ...(l.match(NAME) || []), ...(l.match(NUM) || [])])]
      .filter((t) => !YEAR.test(t) && flat(t).trim().length >= 2 && work.includes(flat(t)) && !said.includes(flat(t)));
    if (!hits.some((t) => /\D/.test(t) || t.replace(/\D/g, '').length >= 3)) continue;
    seen.add(l);
    // A date makes its own day and month numbers redundant.
    const shown = hits.filter((t) => !hits.some((u) => u !== t && u.includes(t)));
    out.push(source(shown.slice(0, 3).join(' · '), '', p, l));
    if (out.length >= 8) return out;
  }
  return out;
}

