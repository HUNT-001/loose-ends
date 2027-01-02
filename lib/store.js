import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { blank } from './agent.js';

export const DIR = process.env.DATA_DIR || fileURLToPath(new URL('../data', import.meta.url));
mkdirSync(DIR, { recursive: true });
const FILE = join(DIR, 'sweater.json');
const KEY = join(DIR, 'owner.key');

export function load() {
  let raw;
  try {
    raw = readFileSync(FILE, 'utf8');
  } catch {
    return blank();
  }
  return { ...blank(), ...JSON.parse(raw) }; // fail on a corrupt file rather than overwrite it
}
export function save(s) {
  writeFileSync(`${FILE}.tmp`, JSON.stringify(s), { mode: 0o600 });
  renameSync(`${FILE}.tmp`, FILE);
}
export function ownerKey() {
  try {
    return readFileSync(KEY, 'utf8').trim();
  } catch {}
  const k = randomBytes(18).toString('base64url');
  writeFileSync(KEY, k, { mode: 0o600 });
  return k;
}
