// Where finished files live on the Sprite's disk. One vault per sweater: the
// owner has one, and every visitor's sandbox has its own, removed with it.
// Files are only ever found through the sweater's own promises, so a visitor
// cannot name their way into someone else's folder.
import { mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

const ID = /^[A-Za-z0-9_-]{22}$/;

export function vault(dir, { maxFiles = Infinity, maxBytes = 5_000_000 } = {}) {
  const file = (id) => { if (!ID.test(id)) throw new Error('bad file id'); return join(dir, `${id}.bin`); };
  const count = () => { try { return readdirSync(dir).filter((n) => n.endsWith('.bin')).length; } catch { return 0; } };
  return {
    dir,
    room: () => count() < maxFiles,
    put(buf) {
      if (buf.length > maxBytes) throw Object.assign(new Error('That file is bigger than I am allowed to keep.'), { full: true });
      if (count() >= maxFiles) throw Object.assign(new Error(`This sample sweater holds ${maxFiles} files at most.`), { full: true });
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const id = randomBytes(16).toString('base64url');
      writeFileSync(file(id), buf, { mode: 0o600 });
      return id;
    },
    get(id) { try { return readFileSync(file(id)); } catch { return null; } },
    has(id) { try { return statSync(file(id)).isFile(); } catch { return false; } },
    drop(id) { try { rmSync(file(id), { force: true }); } catch { /* already gone */ } },
    clear() { rmSync(dir, { recursive: true, force: true }); },
  };
}
