import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIR } from './store.js';

export const SAMPLE = "I'll send Meera the budget for our Goa trip by Friday";
const meta = () => join(DIR, 'example.json');
const blob = () => join(DIR, 'example.bin');
const flat = (t) =>
  String(t || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
export const isSample = (t) => flat(t) === flat(SAMPLE);

export function read() {
  try {
    const x = JSON.parse(readFileSync(meta(), 'utf8'));
    return { ...x, buf: x.draft.file ? readFileSync(blob()) : null };
  } catch {
    return null;
  }
}
export function keep({ buf, ...x }) {
  if (buf) writeFileSync(blob(), buf);
  writeFileSync(meta(), JSON.stringify(x));
}
