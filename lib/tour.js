// "Watch it work": the owner can pin one finished piece of work so visitors can
// replay how it was done. It is a recording of a real run, saved on the Sprite
// (never in the repo), with email addresses and private links taken out.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const EMAIL = /[^\s<>"'()]+@[^\s<>"'()]+\.[a-z]{2,}/gi;
const PRIVATE = /https?:\/\/[\w.-]*box\.com\/\S*/gi;
export const scrub = (v) => typeof v === 'string' ? v.replace(EMAIL, '[email]').replace(PRIVATE, '[private link]')
  : Array.isArray(v) ? v.map(scrub)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x)])) : v;

const meta = (dir) => join(dir, 'tour.json'), blob = (dir) => join(dir, 'tour.bin');

export function pin(dir, p, vault, now) {
  const d = p.draft;
  if (!d) throw new Error('Do the work first, then you can show it.');
  const buf = d.file && vault.get(d.file.id);
  const out = scrub({
    at: now, what: p.what, who: p.who, quote: p.quote, knit: p.knit, color: p.color, by: d.by, text: d.text,
    trail: (p.trail || []).filter((x) => !/^(You |Added (?:your new|.* to your Notion)|Box did not)/.test(x.text)).map(({ at, text, via }) => ({ at, text, via })),
    steps: d.steps || [], gaps: d.gaps || [], checks: d.checks || [],
    sources: (d.sources || []).map((x) => ({ value: x.value, name: x.name, file: x.file, where: x.where, quote: x.quote, url: x.web ? x.url : '', web: !!x.web })),
    file: buf ? { name: d.file.name, ext: d.file.ext, kind: d.file.kind, size: d.file.size, preview: d.file.preview } : null,
  });
  if (buf) writeFileSync(blob(dir), buf); else rmSync(blob(dir), { force: true });
  writeFileSync(meta(dir), JSON.stringify(out));
  return out;
}
export function unpin(dir) { rmSync(meta(dir), { force: true }); rmSync(blob(dir), { force: true }); }
export function read(dir) { try { return JSON.parse(readFileSync(meta(dir), 'utf8')); } catch { return null; } }
export function file(dir) { try { return readFileSync(blob(dir)); } catch { return null; } }
