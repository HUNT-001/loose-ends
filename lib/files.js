// Turns the model's plan for a file into a real .pptx, .docx or .xlsx, then
// opens the result again to check it before anyone sees it.
//
// The model only ever sends data (titles, bullets, rows). Every layout choice,
// formula and byte of XML is ours. Nothing the model writes is ever run.
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import * as D from 'docx';

export const KINDS = ['message', 'slides', 'document', 'spreadsheet'];
export const EXT = { slides: 'pptx', document: 'docx', spreadsheet: 'xlsx' };
export const MIME = {
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
export const MAX_REPLY = 30_000;   // characters of model JSON we will even look at
export const MAX_FILE = 2_000_000; // bytes

export class Unfit extends Error {} // the plan or the file is not good enough; worth one retry
const no = (m) => { throw new Unfit(m); };

// ---- Gaps: whatever only the wearer knows --------------------------------
const GAP = /\[[^[\]\n]{1,100}\]/g;
export function gapsIn(...texts) {
  const seen = new Map();
  for (const t of texts.flat(Infinity)) for (const m of String(t ?? '').match(GAP) || []) {
    const g = m.slice(1, -1).replace(/^\s*gap\s*:\s*/i, '').trim();
    if (g && !seen.has(g.toLowerCase())) seen.set(g.toLowerCase(), g);
  }
  return [...seen.values()];
}

// ---- Checking the plan ---------------------------------------------------
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f￾￿]/g;
const str = (v, max, what, { need = true } = {}) => {
  if (v === undefined || v === null || v === '') { if (need) no(`${what} is missing`); return ''; }
  if (typeof v !== 'string' && typeof v !== 'number') no(`${what} must be text`);
  const s = String(v).replace(CONTROL, '').replace(/[ \t]+/g, ' ').trim();
  if (need && !s) no(`${what} is empty`);
  if (s.length > max) no(`${what} is longer than ${max} characters`);
  return s;
};
const list = (v, min, max, what) => {
  if (v === undefined && min === 0) return [];
  if (!Array.isArray(v)) no(`${what} must be a list`);
  if (v.length < min) no(`${what} needs at least ${min}`);
  if (v.length > max) no(`${what} has more than ${max}`);
  return v;
};

// Facts the model could not know become gaps instead of being made up: links,
// email addresses and money or percentage figures that are not in the promise.
export const LINK = /\b(?:https?:\/\/|www\.)\S+|\b[\w.+-]+@[\w-]+\.[\w.]+\b/gi;
export const FIGURE = /(?:[$€£₹¥]\s?\d[\d,.]*(?:\s?(?:k|m|bn|million|billion|lakh|crore))?|\d[\d,.]*\s?(?:%|percent\b|(?:million|billion|lakh|crore)\b))/gi;
// figures = false: figures are left alone (decks and documents may use general knowledge).
function honest(text, source, figures = true) {
  const src = source.toLowerCase(), plain = src.replace(/(\d),(?=\d)/g, '$1');
  // "₹9,000" is the same fact as "Rs 9000". Short numbers must match exactly,
  // or the 4 in "4 slides" would vouch for "$4".
  const same = (m) => { const d = m.replace(/,/g, '').match(/\d+(?:\.\d+)?/)?.[0]; return Boolean(d) && !/%|percent|k$|m$|illion|lakh|crore|bn/i.test(m) && d.length >= 3 && new RegExp(`(^|[^\\d.])${d.replace('.', '\\.')}(?![\\d])`).test(plain); };
  return text.replace(LINK, (m) => (src.includes(m.toLowerCase()) ? m : '[gap: link]'))
    .replace(FIGURE, (m) => (!figures || src.includes(m.toLowerCase().replace(/\s+/g, '')) || src.includes(m.toLowerCase()) || same(m) ? m : '[gap: figure]'));
}

// Parses the model's reply. Throws Unfit with a reason the model can act on.
export function readPlan(reply, { source = '', slideCount = 0 } = {}) {
  if (typeof reply !== 'string') no('the reply was not text');
  if (reply.length > MAX_REPLY) no(`the reply was over ${MAX_REPLY} characters`);
  const a = reply.indexOf('{'), b = reply.lastIndexOf('}');
  if (a < 0 || b < a) no('the reply had no JSON object');
  let raw;
  try { raw = JSON.parse(reply.slice(a, b + 1)); } catch { no('the reply was not valid JSON'); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) no('the reply was not a JSON object');
  const kind = KINDS.includes(raw.kind) ? raw.kind : no(`kind must be one of ${KINDS.join(', ')}`);
  // "Confirmed: P2" means nothing to a reader. The tags are ours, so take them out.
  const tags = (Array.isArray(raw.used) ? raw.used : []).filter((x) => /^P\d{1,2}$/.test(x));
  if (tags.length) {
    const tag = new RegExp(`\\s*[([]?\\b(?:passage )?(?:${tags.join('|')})\\b[)\\]]?(?:\\s*[,;:]\\s*)?`, 'g');
    const tidy = (v) => typeof v === 'string' ? v.replace(tag, ' ').replace(/\s+([,.;])/g, '$1').trim()
      : Array.isArray(v) ? v.map(tidy) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidy(x)])) : v;
    raw.file = tidy(raw.file); raw.message = tidy(raw.message);
  }
  if (kind === 'spreadsheet' && Array.isArray(raw.file?.rows)) { // plain words, and no "(est)": the colour says that
    raw.file.rows = raw.file.rows.map((r) => (Array.isArray(r) ? r.map((c) => (typeof c === 'string' ? c.replace(/\bpax\b/gi, 'people').replace(/\s*\(est(?:\.|imated?)?\)\s*/gi, ' ').trim() : c)) : r));
  }
  const loose = kind === 'slides' || kind === 'document';
  const h = (v, max, what, o) => honest(str(v, max, what, o), source, !loose);
  // The note that goes to a person is held to the strict rule whatever the file is.
  const plan = { kind, say: str(brief(raw.say), 200, 'say', { need: false }), message: honest(str(raw.message, 2500, 'message', { need: kind === 'message' }), source) };
  plan.used = tags.slice(0, 10);
  if (kind === 'message') return plan;
  const f = raw.file;
  if (!f || typeof f !== 'object' || Array.isArray(f)) no('file is missing');
  // A sheet's name says what it is. The amount is at the bottom, where it is added up.
  const heading = (v) => (kind !== 'spreadsheet' || typeof v !== 'string' ? v : v.replace(FIGURE, '\u0000').replace(/\s*(?:[-\u2013\u2014:,|(\u2022\u00b7]\s*)?(?:(?:about|around|total|approx\.?|of|at|under|~|\u2248|=)\s*)*\u0000(?:\s*(?:total|in all|in total|each|per person))*\)?/gi, '').replace(/\s{2,}/g, ' ').trim());
  plan.title = h(heading(f.title) || 'Budget', 70, 'file.title');
  plan.subtitle = h(heading(f.subtitle), 120, 'file.subtitle', { need: false });

  if (kind === 'slides') {
    let slides = list(f.slides, 1, 12, 'file.slides');
    if (slideCount) {
      // The cover is one of the slides they asked for.
      if (slides.length < slideCount - 1) no(`the promise says ${slideCount} slides: give ${slideCount - 1} plus the cover`);
      slides = slides.slice(0, slideCount - 1);
    }
    plan.slides = slides.map((s, i) => {
      if (!s || typeof s !== 'object') no(`slide ${i + 1} is not an object`);
      const at = `slide ${i + 1}`, layout = ['stat', 'compare'].includes(s.layout) ? s.layout : 'bullets';
      const out = { layout, title: h(s.title, 90, `${at} title`), notes: h(s.notes, 900, `${at} notes`, { need: false }) };
      if (layout === 'stat') {
        out.stat = h(s.stat, 12, `${at} stat`);
        out.caption = h(s.caption, 160, `${at} caption`, { need: false });
        out.bullets = list(s.bullets, 0, 3, `${at} bullets`).map((x, j) => h(x, 140, `${at} bullet ${j + 1}`));
      } else if (layout === 'compare') {
        const side = (v, n) => {
          if (!v || typeof v !== 'object') no(`${at} has no ${n} column`);
          return { title: h(v.title, 40, `${at} ${n} title`), bullets: list(v.bullets, 1, 5, `${at} ${n} bullets`).map((x, j) => h(x, 120, `${at} ${n} bullet ${j + 1}`)) };
        };
        out.left = side(s.left, 'left'); out.right = side(s.right, 'right'); out.bullets = [];
      } else out.bullets = list(s.bullets, 1, 6, `${at} bullets`).map((x, j) => h(x, 160, `${at} bullet ${j + 1}`));
      return out;
    });
  } else if (kind === 'document') {
    plan.sections = list(f.sections, 1, 12, 'file.sections').map((s, i) => {
      if (!s || typeof s !== 'object') no(`section ${i + 1} is not an object`);
      const out = { heading: h(s.heading, 90, `section ${i + 1} heading`),
        paragraphs: list(s.paragraphs, 0, 6, `section ${i + 1} paragraphs`).map((x, j) => h(x, 900, `section ${i + 1} paragraph ${j + 1}`)),
        bullets: list(s.bullets, 0, 10, `section ${i + 1} bullets`).map((x, j) => h(x, 220, `section ${i + 1} bullet ${j + 1}`)) };
      if (s.table !== undefined && s.table !== null) {
        const cols = list(s.table.columns, 2, 5, `section ${i + 1} table columns`).map((x, j) => h(x, 40, `table column ${j + 1}`));
        const rows = list(s.table.rows, 1, 30, `section ${i + 1} table rows`).map((r, j) => {
          if (!Array.isArray(r) || r.length !== cols.length) no(`table row ${j + 1} must have ${cols.length} cells`);
          return r.map((c) => { const t = h(c, 140, `table row ${j + 1} cell`, { need: false }); if (/\S{41,}/.test(t)) no('a table cell has a word too long to wrap'); return t; });
        });
        out.table = { columns: cols, rows };
      }
      if (!out.paragraphs.length && !out.bullets.length && !out.table) no(`section ${i + 1} is empty`);
      return out;
    });
  } else {
    const columns = list(f.columns, 1, 8, 'file.columns').map((c, i) => {
      if (!c || typeof c !== 'object') no(`column ${i + 1} is not an object`);
      const type = ['text', 'number', 'money', 'percent', 'date'].includes(c.type) ? c.type : 'text';
      const total = ['sum', 'average'].includes(c.total) && ['number', 'money', 'percent'].includes(type) ? c.total : '';
      return { name: h(c.name, 30, `column ${i + 1} name`), type, total };
    });
    settleTotals(columns);
    const rows = withoutTotals(list(f.rows, 1, 60, 'file.rows'), columns).map((r, j) => {
      if (!Array.isArray(r) || r.length !== columns.length) no(`row ${j + 1} must have ${columns.length} cells`);
      // In a row that is openly an estimate, the notes may show the working
      // ("4 people × ₹500"). Elsewhere a figure still has to be the wearer's.
      const cells = r.map((c, i) => cell(c, columns[i], source, j));
      // A guess can match a real amount by chance (₹9,000 for scooters, ₹9,000 for the hotel).
      // If the row works its amount out from a unit price and nothing confirms it, it is a guess.
      const said = r.filter((c) => typeof c === 'string').join(' ');
      if (/[×x*]\s*(?:[₹$€£¥]|rs\.?\s?)\s*\d/i.test(said) && !/\b(?:confirmed|booked|booking|paid|tickets?|invoice|receipt|quoted)\b/i.test(said)) cells.forEach((c, i) => { if (typeof c.n === 'number' && columns[i].type === 'money') c.est = true; });
      const guessing = cells.some((c) => c.est) || r.some((c) => c && typeof c === 'object' && 'est' in c);
      return guessing ? r.map((c, i) => (columns[i].type === 'text' ? cell(c, columns[i], source, j, true) : cells[i])) : cells;
    });
    redoSums(columns, rows);
    // A budget with no total is not much of a budget.
    if (!columns.some((c) => c.total)) columns.filter((c) => c.type === 'money').forEach((c) => { c.total = 'sum'; });
    plan.sheet = { columns, rows };
    const people = Number(f.split?.people);
    if (Number.isInteger(people) && people >= 2 && people <= 100 && columns.some((c) => c.total === 'sum')) plan.sheet.split = people;
  }
  return plan;
}

// A chatty remark is no reason to throw good work away, so cut it at a sentence.
function brief(s, max = 200) {
  if (typeof s !== 'string' || s.length <= max) return s;
  const cut = s.slice(0, max), end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return end > 40 ? cut.slice(0, end + 1) : `${cut.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
}
// Models like to add up the wrong column. "Quantity" and "Unit price" say
// nothing when summed, so if there is a column of money spent, that is the total.
const EACH = /\b(?:unit|per|each|rate)\b|^price\b/i, COUNT = /^(?:qty|quantity|units?|people|persons|days|nights|no\.?|number|count)\b/i;
export function settleTotals(columns) {
  const priced = columns.some((c) => c.type === 'money' || EACH.test(c.name));
  for (const c of columns) if (c.type === 'number' && !COUNT.test(c.name) && (/[₹$€£¥]|\b(?:rs|inr|amount|cost)\b/i.test(c.name) || (priced && /^(?:sub)?total$/i.test(c.name)))) c.type = 'money';
  const money = columns.filter((c) => c.type === 'money' && !EACH.test(c.name));
  if (!money.length) return;
  for (const c of columns) if (c.total === 'sum' && (COUNT.test(c.name) || EACH.test(c.name))) c.total = '';
  if (!money.some((c) => c.total === 'sum')) (money.find((c) => /total|amount|cost/i.test(c.name)) || money[0]).total = 'sum';
}

// We add the total row ourselves. One from the model would be counted twice.
const TOTAL_ROW = /^(?:(?:grand|sub|overall|estimated|trip|final)[\s-]*)*total(?:s|\s*(?:cost|amount|budget|estimate|expenses?|spend))?(?:\s*[(:,\u2013\u2014-].*|\s+(?:for|per|each)\b.*)?$|^(?:cost\s+|amount\s+|share\s+)?(?:per person|per head|each of \d+|each person)\b/i;
function withoutTotals(rows, columns) {
  if (!columns.some((c) => c.total === 'sum')) return rows;
  const words = columns.flatMap((c, i) => (c.type === 'text' ? [i] : []));
  const kept = rows.filter((r) => !Array.isArray(r) || !words.slice(0, 2).some((i) => TOTAL_ROW.test(String(r[i] ?? '').replace(/[*_]/g, '').trim())));
  return kept.length ? kept : rows;
}

// Models are bad at sums. Where an estimate shows its working, "4 people x 3 days
// x ₹600", the amount is worked out here. A buffer is a share of everything else.
// Confirmed amounts are never touched.
const num = (s) => Number(String(s).replace(/,/g, ''));
export function redoSums(columns, rows) {
  const at = columns.findIndex((c) => c.type === 'money' && !EACH.test(c.name) && (c.total === 'sum' || !columns.some((x) => x.total === 'sum')));
  if (at < 0) return;
  const text = (r) => r.filter((c, i) => columns[i].type === 'text' && c.v).map((c) => String(c.v));
  const isBuffer = (r) => /^(?:buffer|contingency)\b/i.test(text(r)[0] || '');
  const put = (r, n) => { r[at] = { ...r[at], n, v: String(n) }; };
  for (const r of rows) {
    if (!r[at]?.est || isBuffer(r)) continue;
    for (const t of text(r)) {
      const m = /^((?:\d[\d,]*(?:\.\d+)?\s*[\p{L}/& -]{0,24}?\s*[×x]\s*)+)₹\s?(\d[\d,]*(?:\.\d+)?)/iu.exec(t);
      if (!m || /[+;]|\bplus\b/i.test(t)) continue;
      const n = (m[1].match(/\d[\d,]*(?:\.\d+)?/g) || []).reduce((a, x) => a * num(x), num(m[2]));
      if (n > 0 && n !== r[at].n) put(r, n);
      break;
    }
  }
  const buffers = rows.filter((r) => isBuffer(r) && r[at]?.est), rest = rows.filter((r) => !isBuffer(r));
  if (buffers.length !== 1 || rest.some((r) => typeof r[at]?.n !== 'number')) return;
  const [r] = buffers, pct = Number(/(\d+(?:\.\d+)?)\s*%/.exec(text(r).join(' '))?.[1]);
  if (!(pct > 0 && pct <= 50)) return;
  const base = rest.reduce((a, x) => a + x[at].n, 0);
  put(r, Math.round((base * pct) / 100));
  const say = columns.map((c, i) => i).filter((i) => i > 0 && columns[i].type === 'text' && /%/.test(r[i].v || '')).at(-1);
  if (say !== undefined) r[say] = { v: `${pct}% of ₹${base.toLocaleString('en-US')}, for unexpected costs` };
}

// A spreadsheet cell, typed. A number that is not in the promise is a guess,
// so money and percentages must come from the wearer's own words; plain
// counts up to 100 (weeks, items, people) are allowed.
export function cell(v, col, source, j, guessing = false) {
  // An amount the model is guessing is marked as a guess: counted in the
  // total, shown in its own colour, and listed for the wearer to check.
  if (v && typeof v === 'object' && !Array.isArray(v) && 'est' in v) {
    if (!['number', 'money', 'percent'].includes(col.type)) v = v.est;
    else {
      const n = Number(String(v.est).replace(/[,$€£₹¥%\s~]/g, ''));
      if (!Number.isFinite(n)) return { gap: true, v: `[gap: ${col.name.toLowerCase()}]` };
      return { n: col.type === 'percent' && n > 1 ? n / 100 : n, v: String(v.est).replace(/^~/, ''), est: true };
    }
  }
  // A missing amount is a gap, so a total can't quietly come out too small.
  if (v === null || v === undefined || v === '') return ['money', 'percent'].includes(col.type) ? { gap: true, v: `[gap: ${col.name.toLowerCase()}]` } : { v: '' };
  if (typeof v !== 'string' && typeof v !== 'number') no(`row ${j + 1} has a cell that is not text or a number`);
  const s = String(v).replace(CONTROL, '').trim();
  if (s.length > 200) no(`row ${j + 1} has a cell over 200 characters`);
  if (GAP.test(s)) { GAP.lastIndex = 0; return { gap: true, v: s }; }
  GAP.lastIndex = 0;
  if (col.type === 'text') return { v: honest(s, source, !guessing) };
  if (col.type === 'date') {
    const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s);
    if (!m) return { gap: true, v: `[gap: ${col.name.toLowerCase()}]` };
    return { date: Date.UTC(+m[1], +m[2] - 1, +m[3]), v: s };
  }
  const n = Number(s.replace(/[,$€£₹¥%\s~]/g, ''));
  if (!Number.isFinite(n)) no(`row ${j + 1}: "${s.slice(0, 30)}" is not a number`);
  const known = new RegExp(`(^|[^\\d.])${String(n).replace('.', '\\.')}(?![\\d])`).test(source.replace(/,/g, ''));
  const guess = s.startsWith('~') || (!known && (col.type !== 'number' || !Number.isInteger(n) || n < 0 || n > 100));
  const num = col.type === 'percent' && (n > 1 || /%/.test(s)) ? n / 100 : n;
  return { n: num, v: s.replace(/^~/, ''), ...(guess ? { est: true } : {}) };
}

// ---- Fitting text into boxes ---------------------------------------------
// A deliberately pessimistic model of how wide Calibri is. If this says it
// fits, it fits in PowerPoint.
const CHAR_EM = 0.56, LEAD = 1.2;
export function linesFor(text, widthIn, pt) {
  const per = Math.max(8, Math.floor((widthIn * 72) / (pt * CHAR_EM)));
  let lines = 0;
  for (const para of String(text).split('\n')) {
    let n = 1, len = 0;
    for (const w of para.split(/\s+/).filter(Boolean)) {
      if (w.length > per) { n += Math.ceil(w.length / per); len = 0; continue; }
      if (len && len + 1 + w.length > per) { n++; len = w.length; } else len += (len ? 1 : 0) + w.length;
    }
    lines += n;
  }
  return lines;
}
// Height in inches a set of paragraphs takes in a box of this width.
export function heightFor(paras, widthIn, pt, { indentIn = 0, afterPt = 0 } = {}) {
  const w = widthIn - 0.2 - indentIn; // minus the box's own insets
  const lines = paras.reduce((n, p) => n + linesFor(p, w, pt), 0);
  return (lines * pt * LEAD + paras.length * afterPt) / 72 + 0.15; // plus top and bottom insets
}

// ---- Slides --------------------------------------------------------------
const C = { night: '1C1147', pink: 'E0218A', gold: 'F2B705', green: '0B7A3E', ink: '2A1633', dim: '6B5470', gap: 'FFF2A8', paper: 'FFFFFF' };
const W = 10, H = 5.625;
const BOX = {
  coverTitle: { x: 0.7, y: 1.5, w: 8.6, h: 1.6 }, coverSub: { x: 0.7, y: 3.15, w: 8.6, h: 1.0 },
  title: { x: 0.6, y: 0.35, w: 8.8, h: 1.0 }, body: { x: 0.6, y: 1.55, w: 8.8, h: 3.45 },
};
const BULLET_IN = 0.375, AFTER = 8;
function pick(paras, box, sizes, opts) {
  for (const pt of sizes) if (heightFor(paras, box.w, pt, opts) <= box.h) return pt;
  return 0;
}
function stripes(s, y) {
  [C.pink, C.gold, C.green].forEach((c, i) => s.addShape('rect', { x: i * (W / 3), y, w: W / 3 + 0.01, h: 0.12, fill: { color: c }, line: { color: c, width: 0 } }));
}
export async function makeSlides(plan) {
  const p = new PptxGenJS();
  p.layout = 'LAYOUT_16x9'; p.title = plan.title; p.company = ''; p.author = '';
  const font = 'Calibri';

  const cover = p.addSlide();
  cover.background = { color: C.night };
  const ct = pick([plan.title], BOX.coverTitle, [40, 34, 28]) || no('the deck title does not fit on the cover');
  cover.addText(plan.title, { ...BOX.coverTitle, fontFace: font, fontSize: ct, bold: true, color: C.paper, valign: 'bottom', margin: [5, 7, 5, 7] });
  if (plan.subtitle) {
    const cs = pick([plan.subtitle], BOX.coverSub, [20, 18, 16]) || no('the subtitle does not fit on the cover');
    cover.addText(plan.subtitle, { ...BOX.coverSub, fontFace: font, fontSize: cs, color: 'D9D2F2', valign: 'top', margin: [5, 7, 5, 7] });
  }
  stripes(cover, H - 0.12);

  plan.slides.forEach((sl, i) => {
    const s = p.addSlide();
    s.background = { color: C.paper };
    const tp = pick([sl.title], BOX.title, [30, 26, 22]) || no(`slide ${i + 2} title does not fit`);
    s.addText(sl.title, { ...BOX.title, fontFace: font, fontSize: tp, bold: true, color: C.night, valign: 'bottom', margin: [5, 7, 5, 7] });
    s.addShape('rect', { x: 0.67, y: 1.4, w: 1.1, h: 0.07, fill: { color: C.pink }, line: { color: C.pink, width: 0 } });
    const bulletsIn = (items, box, sizes) => {
      if (!items.length) return;
      // Smaller type first; if even the smallest will not fit, the last points go.
      let pt = 0;
      while (items.length && !(pt = pick(items, box, sizes, { indentIn: BULLET_IN, afterPt: AFTER }))) items = items.slice(0, -1);
      if (!pt) no(`slide ${i + 2} has too much text`);
      // One run per paragraph: pptxgenjs writes invalid XML for mixed runs, so
      // gaps are highlighted afterwards, in highlightGaps().
      s.addText(items.map((b) => ({ text: b, options: { bullet: { indent: BULLET_IN * 72 }, paraSpaceAfter: AFTER, breakLine: true } })),
        { ...box, fontFace: font, fontSize: pt, color: C.ink, valign: 'top', margin: [5, 7, 5, 7] });
    };
    const textIn = (t, box, sizes, o) => {
      const pt = pick([t], box, sizes) || no(`slide ${i + 2} has too much text`);
      s.addText(t, { ...box, fontFace: font, fontSize: pt, color: C.ink, valign: 'top', margin: [5, 7, 5, 7], ...o });
    };
    if (sl.layout === 'stat') {
      const w = sl.bullets.length ? 4.2 : 8.8;
      textIn(sl.stat, { x: 0.6, y: 1.55, w, h: 1.75 }, [88, 72, 60, 48, 40], { bold: true, color: C.pink, valign: 'bottom' });
      if (sl.caption) textIn(sl.caption, { x: 0.6, y: 3.4, w, h: 1.55 }, [26, 24, 22, 20, 18, 16]);
      bulletsIn(sl.bullets, { x: 5.1, y: 1.6, w: 4.3, h: 3.4 }, [24, 22, 20, 18, 16, 14]);
    } else if (sl.layout === 'compare') {
      [sl.left, sl.right].forEach((side, k) => {
        const x = k ? 5.15 : 0.6, fill = k ? C.green : C.night;
        s.addShape('rect', { x, y: 1.6, w: 4.25, h: 0.6, fill: { color: fill }, line: { color: fill, width: 0 } });
        textIn(side.title, { x, y: 1.6, w: 4.25, h: 0.6 }, [20, 18, 16, 14, 12], { bold: true, color: C.paper, valign: 'middle' });
        bulletsIn(side.bullets, { x, y: 2.3, w: 4.25, h: 2.7 }, [24, 22, 20, 18, 16, 14, 12]);
      });
    } else bulletsIn(sl.bullets, BOX.body, [26, 24, 22, 20, 18, 16]);
    s.addText(`${i + 2}`, { x: W - 1.1, y: H - 0.55, w: 0.6, h: 0.35, fontFace: font, fontSize: 10, color: C.dim, align: 'right', margin: 0 });
    stripes(s, H - 0.12);
    if (sl.notes) s.addNotes(sl.notes);
  });
  const buf = await p.write({ outputType: 'nodebuffer' });
  return highlightGaps(buf);
}
async function highlightGaps(buf) {
  const zip = await JSZip.loadAsync(buf);
  for (const name of Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))) {
    const xml = await zip.file(name).async('string');
    const out = xml.replace(/<a:r><a:rPr([^>]*)>(.*?)<\/a:rPr><a:t>(.*?)<\/a:t><\/a:r>/g, (all, attrs, inner, text) => {
      if (!/\[[^[\]]+\]/.test(text)) return all;
      // Dark text on the yellow, whatever colour the box uses.
      const lit = inner.replace(/<a:solidFill>.*?<\/a:solidFill>/, `<a:solidFill><a:srgbClr val="${C.ink}"/></a:solidFill><a:highlight><a:srgbClr val="${C.gap}"/></a:highlight>`);
      return text.split(/(\[[^[\]]+\])/).filter(Boolean)
        .map((t) => `<a:r><a:rPr${attrs}>${/^\[.*\]$/.test(t) ? lit : inner}</a:rPr><a:t>${t}</a:t></a:r>`).join('');
    });
    zip.file(name, out);
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

// ---- Documents -----------------------------------------------------------
const runs = (text, o = {}) => String(text).split(/(\[[^[\]]+\])/).filter(Boolean)
  .map((t) => new D.TextRun({ text: t, ...o, ...(/^\[.*\]$/.test(t) ? { highlight: 'yellow' } : {}) }));
export async function makeDocument(plan) {
  const body = [new D.Paragraph({ heading: D.HeadingLevel.TITLE, children: runs(plan.title) })];
  if (plan.subtitle) body.push(new D.Paragraph({ style: 'Subtle', children: runs(plan.subtitle) }));
  for (const s of plan.sections) {
    body.push(new D.Paragraph({ heading: D.HeadingLevel.HEADING_1, children: runs(s.heading) }));
    for (const t of s.paragraphs) body.push(new D.Paragraph({ children: runs(t) }));
    for (const t of s.bullets) body.push(new D.Paragraph({ bullet: { level: 0 }, children: runs(t) }));
    if (s.table) {
      const width = Math.floor(9000 / s.table.columns.length);
      const tc = (t, head) => new D.TableCell({
        width: { size: width, type: D.WidthType.DXA },
        margins: { top: 80, bottom: 80, left: 110, right: 110 },
        shading: head ? { type: D.ShadingType.CLEAR, color: 'auto', fill: C.night } : undefined,
        children: [new D.Paragraph({ children: runs(t, head ? { bold: true, color: C.paper } : {}) })],
      });
      body.push(new D.Table({
        width: { size: 9000, type: D.WidthType.DXA }, columnWidths: s.table.columns.map(() => width), layout: D.TableLayoutType.FIXED,
        rows: [new D.TableRow({ tableHeader: true, children: s.table.columns.map((c) => tc(c, true)) }),
          ...s.table.rows.map((r) => new D.TableRow({ cantSplit: true, children: r.map((c) => tc(c, false)) }))],
      }));
      body.push(new D.Paragraph({ children: [] }));
    }
  }
  const doc = new D.Document({
    title: plan.title, creator: 'Loose Ends',
    styles: {
      default: { document: { run: { font: 'Calibri', size: 22, color: C.ink }, paragraph: { spacing: { after: 120, line: 276 } } } },
      paragraphStyles: [
        { id: 'Title', name: 'Title', basedOn: 'Normal', run: { size: 48, bold: true, color: C.night }, paragraph: { spacing: { after: 80 } } },
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', run: { size: 30, bold: true, color: C.night }, paragraph: { spacing: { before: 280, after: 100 }, keepNext: true } },
        { id: 'Subtle', name: 'Subtle', basedOn: 'Normal', run: { size: 26, color: C.dim }, paragraph: { spacing: { after: 240 } } },
      ],
    },
    sections: [{ properties: { page: { margin: { top: 1300, bottom: 1300, left: 1300, right: 1300 } } }, children: body }],
  });
  return D.Packer.toBuffer(doc);
}

// ---- Spreadsheets --------------------------------------------------------
// Written by hand: it is a few small XML files, and this way every formula is
// one we chose and every cached value is one we computed.
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i) => String.fromCharCode(65 + i);
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
const STYLE = { title: 1, head: 2, text: 3, number: 4, money: 5, percent: 6, date: 7, gap: 8, totalLabel: 9, totalnumber: 10, totalmoney: 11, totalpercent: 12, estnumber: 13, estmoney: 14, estpercent: 15 };
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd"/></numFmts>
<fonts count="5"><font><sz val="11"/><color rgb="FF${C.ink}"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FF${C.night}"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><i/><sz val="11"/><color rgb="FF${C.ink}"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF${C.ink}"/><name val="Calibri"/></font></fonts>
<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF${C.night}"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF${C.gap}"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFE1C2"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="thin"><color rgb="FF${C.ink}"/></top><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="16">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf>
<xf numFmtId="0" fontId="3" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>
<xf numFmtId="164" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="10" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="3" fillId="4" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="164" fontId="3" fillId="4" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="10" fontId="3" fillId="4" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
const HEAD_ROW = 3, FIRST = 4;
export function totalsOf(sheet) {
  const last = FIRST + sheet.rows.length - 1;
  return sheet.columns.map((c, i) => {
    if (!c.total) return null;
    const nums = sheet.rows.map((r) => r[i].n).filter((n) => typeof n === 'number');
    const range = `${colName(i)}${FIRST}:${colName(i)}${last}`;
    return c.total === 'sum'
      ? { f: `SUM(${range})`, v: nums.reduce((a, b) => a + b, 0) }
      : { f: `IFERROR(AVERAGE(${range}),0)`, v: nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0 };
  });
}
export async function makeSpreadsheet(plan) {
  const { columns, rows } = plan.sheet;
  const inline = (ref, s, text) => `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(text)}</t></is></c>`;
  const out = [`<row r="1" ht="22" customHeight="1">${inline('A1', STYLE.title, plan.title)}</row>`];
  if (plan.subtitle) out.push(`<row r="2">${inline('A2', STYLE.number, plan.subtitle)}</row>`); // no wrap: it may run across empty cells
  out.push(`<row r="${HEAD_ROW}" ht="20" customHeight="1">${columns.map((c, i) => inline(`${colName(i)}${HEAD_ROW}`, STYLE.head, c.name)).join('')}</row>`);
  rows.forEach((r, j) => {
    const at = FIRST + j;
    out.push(`<row r="${at}">${r.map((c, i) => {
      const ref = `${colName(i)}${at}`;
      if (c.gap) return inline(ref, STYLE.gap, c.v);
      if (c.date !== undefined) return `<c r="${ref}" s="${STYLE.date}"><v>${(c.date - EXCEL_EPOCH) / 86_400_000}</v></c>`;
      if (typeof c.n === 'number') return `<c r="${ref}" s="${STYLE[(c.est ? 'est' : '') + columns[i].type]}"><v>${c.n}</v></c>`;
      return c.v ? inline(ref, STYLE.text, c.v) : '';
    }).join('')}</row>`);
  });
  const totals = totalsOf(plan.sheet);
  if (totals.some(Boolean)) {
    const at = FIRST + rows.length;
    const labelAt = totals.findIndex((t) => !t);
    out.push(`<row r="${at}">${columns.map((c, i) => {
      const ref = `${colName(i)}${at}`, t = totals[i];
      if (t) return `<c r="${ref}" s="${STYLE[`total${c.type}`]}"><f>${t.f}</f><v>${t.v}</v></c>`;
      return i === labelAt ? inline(ref, STYLE.totalLabel, 'Total') : `<c r="${ref}" s="${STYLE.totalLabel}"/>`;
    }).join('')}</row>`);
    const k = plan.sheet.split;
    if (k) out.push(`<row r="${at + 1}">${columns.map((c, i) => {
      const ref = `${colName(i)}${at + 1}`, t = totals[i];
      if (t && c.total === 'sum') return `<c r="${ref}" s="${STYLE[`total${c.type}`]}"><f>ROUND(${colName(i)}${at}/${k},2)</f><v>${Math.round((t.v / k) * 100) / 100}</v></c>`;
      return i === labelAt ? inline(ref, STYLE.totalLabel, `Each of ${k}`) : `<c r="${ref}" s="${STYLE.totalLabel}"/>`;
    }).join('')}</row>`);
  }
  const widths = columns.map((c, i) => Math.min(50, Math.max(10, c.name.length + 4, ...rows.map((r) => String(r[i].v).length + 2))));
  const lastRow = FIRST + rows.length - 1, lastCol = colName(columns.length - 1);
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="${HEAD_ROW}" topLeftCell="A${FIRST}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${out.join('')}</sheetData>
<autoFilter ref="A${HEAD_ROW}:${lastCol}${lastRow}"/>
<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>
</worksheet>`;
  const name = plan.title.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).trim() || 'Sheet1';
  const zip = new JSZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(name)}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${esc(name.replace(/'/g, "''"))}'!$A$${HEAD_ROW}:$${lastCol}$${lastRow}</definedName></definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  zip.file('xl/worksheets/sheet1.xml', sheet);
  zip.file('xl/styles.xml', STYLES);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

// ---- Opening it again ----------------------------------------------------
const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, '&');
const texts = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}(?: [^>]*)?>([^<]*)</${tag}>`, 'g'))].map((m) => unxml(m[1]));
const EMU = 914_400;

// Opens the bytes as a stranger would and checks what is really inside.
// Returns a short report, or throws Unfit.
export async function verify(kind, buf, plan) {
  if (!Buffer.isBuffer(buf) || buf.length < 500) no('the file came out empty');
  if (buf.length > MAX_FILE) no('the file came out too big');
  let zip;
  try { zip = await JSZip.loadAsync(buf); } catch { no('the file does not open'); }
  const read = async (n) => { const f = zip.file(n); if (!f) no(`the file is missing ${n}`); return f.async('string'); };
  await read('[Content_Types].xml');

  if (kind === 'slides') {
    const pres = await read('ppt/presentation.xml');
    const slides = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    const want = plan.slides.length + 1;
    if (slides.length !== want || (pres.match(/<p:sldId /g) || []).length !== want) no(`the deck has ${slides.length} slides, not ${want}`);
    for (const [i, name] of slides.entries()) {
      const xml = await read(name);
      if (/<\/a:r><a:pPr/.test(xml)) no(`slide ${i + 1} has broken paragraphs`);
      const shapes = [...xml.matchAll(/<p:sp>(.*?)<\/p:sp>/g)].map((m) => m[1]);
      let words = 0;
      for (const sp of shapes) {
        const paras = [...sp.matchAll(/<a:p>(.*?)<\/a:p>/g)].map((m) => ({ text: texts(m[1], 'a:t').join(''), pt: Number(/sz="(\d+)"/.exec(m[1])?.[1] || 1800) / 100, indent: Number(/marL="(\d+)"/.exec(m[1])?.[1] || 0) / EMU }))
          .filter((p) => p.text.trim());
        if (!paras.length) continue;
        words += paras.reduce((n, p) => n + p.text.split(/\s+/).length, 0);
        const ext = /<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(sp);
        if (!ext) no(`slide ${i + 1} has a text box with no size`);
        const w = ext[1] / EMU, h = ext[2] / EMU;
        const after = /<a:spcAft><a:spcPts val="(\d+)"/.exec(sp) ? AFTER : 0;
        const need = heightFor(paras.map((p) => p.text), w, paras[0].pt, { indentIn: paras[0].indent, afterPt: after });
        if (need > h + 0.01) no(`text overflows on slide ${i + 1}`);
        if (Number(/<a:off x="(\d+)" y="(\d+)"/.exec(sp)?.[2] || 0) / EMU + h > H + 0.01) no(`a box runs off slide ${i + 1}`);
      }
      if (!words) no(`slide ${i + 1} is blank`);
    }
    return { pages: want };
  }
  if (kind === 'document') {
    const xml = await read('word/document.xml');
    const all = texts(xml, 'w:t').join(' ');
    if (!all.includes(plan.title.slice(0, 20))) no('the document lost its title');
    const tables = plan.sections.filter((s) => s.table).length;
    if ((xml.match(/<w:tbl>/g) || []).length !== tables) no('the document lost a table');
    const words = all.split(/\s+/).filter(Boolean).length;
    if (words < 20) no('the document is nearly empty');
    return { words };
  }
  const sheet = await read('xl/worksheets/sheet1.xml');
  await read('xl/styles.xml'); await read('xl/workbook.xml');
  const rows = (sheet.match(/<row /g) || []).length;
  const want = 2 + (plan.subtitle ? 1 : 0) + plan.sheet.rows.length + (plan.sheet.columns.some((c) => c.total) ? 1 : 0) + (plan.sheet.split ? 1 : 0);
  if (rows !== want) no(`the sheet has ${rows} rows, not ${want}`);
  // Recompute every formula from the cells actually in the file.
  for (const m of sheet.matchAll(/<c r="([A-Z])\d+"[^>]*><f>([^<]*)<\/f><v>([^<]*)<\/v><\/c>/g)) {
    const [, col, f, cached] = m, split = /^ROUND\(([A-Z])(\d+)\/(\d+),2\)$/.exec(f);
    if (split) { // the per-person row: the total cell above, divided
      const total = split[1] === col && new RegExp(`<c r="${col}${split[2]}"[^>]*><f>[^<]*</f><v>([^<]*)</v>`).exec(sheet);
      if (!total || Math.abs(Math.round((Number(total[1]) / Number(split[3])) * 100) / 100 - Number(cached)) > 1e-9) no(`formula ${f} does not add up`);
      continue;
    }
    const r = /([A-Z])(\d+):\1(\d+)/.exec(f);
    if (!r || r[1] !== col || !/^(SUM|IFERROR\(AVERAGE)\(/.test(f)) no(`a formula is not one of ours: ${f}`);
    const vals = [...sheet.matchAll(new RegExp(`<c r="${col}(\\d+)"[^>]*?(?:/>|>(?!<f>)<v>([^<]*)</v></c>)`, 'g'))]
      .filter((x) => +x[1] >= +r[2] && +x[1] <= +r[3] && x[2] !== undefined).map((x) => Number(x[2]));
    const sum = vals.reduce((a, b) => a + b, 0), v = f.startsWith('SUM') ? sum : vals.length ? sum / vals.length : 0;
    if (Math.abs(v - Number(cached)) > 1e-9) no(`formula ${f} does not add up`);
  }
  return { rows: plan.sheet.rows.length };
}

// ---- The whole job -------------------------------------------------------
const MAKE = { slides: makeSlides, document: makeDocument, spreadsheet: makeSpreadsheet };
export async function build(plan) {
  const buf = await MAKE[plan.kind](plan);
  const report = await verify(plan.kind, buf, plan);
  return { buf, report, ext: EXT[plan.kind], gaps: gapsOf(plan), checks: estimatesOf(plan), preview: preview(plan) };
}
export function gapsOf(plan) {
  if (plan.kind === 'slides') return gapsIn(plan.title, plan.subtitle, plan.slides.map((s) => [s.title, s.bullets, s.stat, s.caption, s.left?.title, s.left?.bullets, s.right?.title, s.right?.bullets]));
  if (plan.kind === 'document') return gapsIn(plan.title, plan.subtitle, plan.sections.map((s) => [s.heading, s.paragraphs, s.bullets, s.table?.columns, s.table?.rows]));
  if (plan.kind === 'spreadsheet') return gapsIn(plan.title, plan.subtitle, plan.sheet.rows.map((r) => r.map((c) => c.v)));
  return gapsIn(plan.message);
}
// What the wearer should check: every amount that is a guess.
export function estimatesOf(plan) {
  if (plan.kind !== 'spreadsheet') return [];
  const { columns, rows } = plan.sheet, item = columns.findIndex((c) => c.type === 'text' && /^(?:item|expense|description|what|task)/i.test(c.name));
  return rows.flatMap((r) => r.map((c, i) => (c.est && !EACH.test(columns[i].name) ? `${(item >= 0 && !r[item].gap && r[item].v) || r.find((x, k) => columns[k].type === 'text' && x.v && !x.gap)?.v || columns[i].name}: about ${show(c, columns[i])}` : null)).filter(Boolean)).slice(0, 15);
}
const show = (c, col) => (col.type === 'percent' ? `${+(c.n * 100).toFixed(2)}%` : c.n.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: col.type === 'money' && !Number.isInteger(Math.round(c.n * 100) / 100) ? 2 : 0 }));
export function preview(plan) {
  if (plan.kind === 'slides') return { lines: [plan.title, ...plan.slides.map((s) => s.title)].map((t, i) => `${i + 1}. ${t}`) };
  if (plan.kind === 'document') return { lines: plan.sections.map((s) => s.heading), first: (plan.sections[0].paragraphs[0] || plan.sections[0].bullets[0] || '').slice(0, 220) };
  const { columns, rows } = plan.sheet;
  const money = columns.findIndex((c) => c.total === 'sum' && c.type === 'money'), at = money >= 0 ? money : columns.findIndex((c) => c.total === 'sum'), total = at >= 0 ? totalsOf(plan.sheet)[at].v : null;
  const sum = total === null ? '' : `Total ${show({ n: total }, columns[at])}${plan.sheet.split ? `, each of ${plan.sheet.split}: ${show({ n: Math.round((total / plan.sheet.split) * 100) / 100 }, columns[at])}` : ''}`;
  return { table: { columns: columns.map((c) => c.name), rows: rows.slice(0, 8).map((r) => r.map((c, i) => (c.date !== undefined || typeof c.n !== 'number' ? c.v : `${c.est ? '~' : ''}${show(c, columns[i])}`))) }, more: Math.max(0, rows.length - 8), sum };
}
export const fileName = (plan) => `${plan.title.replace(/\s*[\u2012-\u2015]\s*/g, '-').replace(/[^\p{L}\p{N} ,'()-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Loose Ends'}.${EXT[plan.kind]}`;
