import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { call } from './gateway.js';
import * as partners from './partners.js';

export const FOLDER = 'Loose Ends Library';
const MAX_FILES = 60;
const MAX_BYTES = 8_000_000;
const MAX_CHUNKS = 300;
const CHUNK = 600;
const FRESH = 10 * 60_000;
export const READS = /\.(txt|md|csv|tsv|docx|xlsx|pptx|pdf)$/i;

const unxml = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => String.fromCodePoint(parseInt(n, x ? 16 : 10)))
    .replace(/&amp;/g, '&');
const runs = (xml, tag) =>
  [...xml.matchAll(new RegExp(`<${tag}(?: [^>]*)?>([^<]*)</${tag}>`, 'g'))].map((m) => unxml(m[1])).join('');

async function unzip(buf) {
  const zip = await JSZip.loadAsync(buf);
  const size = Object.values(zip.files).reduce((n, f) => n + (f._data?.uncompressedSize || 0), 0);
  if (size > 60_000_000) throw new Error('it unpacks to something enormous');
  return zip;
}

const numbered = (zip, re) =>
  Object.keys(zip.files)
    .filter((n) => re.test(n))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));

export async function readFileText(name, buf) {
  const ext = name.toLowerCase().split('.').pop();
  if (ext === 'txt' || ext === 'md') return [{ where: '', text: buf.toString('utf8') }];
  if (ext === 'csv' || ext === 'tsv') {
    const [head, ...rows] = buf
      .toString('utf8')
      .split(/\r?\n/)
      .filter((l) => l.trim());
    return [{ where: '', head, text: rows.join('\n') || head }];
  }
  if (ext === 'pdf') {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(buf)), { mergePages: false });
    return text.map((t, i) => ({ where: `page ${i + 1}`, text: t }));
  }
  const zip = await unzip(buf);
  if (ext === 'docx') {
    const xml = await zip.file('word/document.xml').async('string');
    const flat = xml.replace(
      /<w:tr[ >].*?<\/w:tr>/gs,
      (tr) =>
        `<w:p><w:t>${[...tr.matchAll(/<w:tc[ >].*?<\/w:tc>/gs)].map((c) => runs(c[0], 'w:t').replace(/&/g, '&amp;').replace(/</g, '&lt;')).join(' | ')}</w:t></w:p>`,
    );
    return [
      {
        where: '',
        text: flat
          .split('</w:p>')
          .map((p) => runs(p, 'w:t'))
          .filter(Boolean)
          .join('\n'),
      },
    ];
  }
  if (ext === 'pptx') {
    return Promise.all(
      numbered(zip, /^ppt\/slides\/slide\d+\.xml$/).map(async (n, i) => ({
        where: `slide ${i + 1}`,
        text: (await zip.file(n).async('string'))
          .split('</a:p>')
          .map((p) => runs(p, 'a:t'))
          .filter(Boolean)
          .join('\n'),
      })),
    );
  }
  if (ext === 'xlsx') {
    const shared = zip.file('xl/sharedStrings.xml')
      ? (await zip.file('xl/sharedStrings.xml').async('string')).split('</si>').map((s) => runs(s, 't'))
      : [];
    return Promise.all(
      numbered(zip, /^xl\/worksheets\/sheet\d+\.xml$/).map(async (n, i) => {
        const rows = [...(await zip.file(n).async('string')).matchAll(/<row[ >].*?<\/row>/gs)]
          .map((r) =>
            [...r[0].matchAll(/<c([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)]
              .map(([, a, c = '']) =>
                /t="s"/.test(a)
                  ? (shared[Number(runs(c, 'v'))] ?? '')
                  : /t="inlineStr"/.test(a)
                    ? runs(c, 't')
                    : runs(c, 'v'),
              )
              .join(' | '),
          )
          .filter((r) => r.replace(/[| ]/g, ''));
        return { where: `sheet ${i + 1}`, head: rows[0], text: rows.slice(1).join('\n') || rows[0] || '' };
      }),
    );
  }
  throw new Error('I cannot read that kind of file');
}

export function chunk(units) {
  const out = [];
  for (const u of units) {
    let cur = [];
    const flush = () => {
      const t = cur.join('\n').trim();
      if (t) out.push({ where: u.where, text: u.head && !t.startsWith(u.head) ? `${u.head}\n${t}` : t });
    };
    for (const raw of u.text.split(/\r?\n/)) {
      for (const line of raw.match(/.{1,500}(?:\s|$)|.{1,500}/g) || []) {
        const l = line.replace(/[ \t]+/g, ' ').trim();
        if (!l) continue;
        if (cur.length && cur.join('\n').length + l.length > CHUNK) {
          flush();
          cur = cur.at(-1).length < 200 ? [cur.at(-1)] : [];
        }
        cur.push(l);
      }
    }
    flush();
  }
  return out.slice(0, MAX_CHUNKS);
}

const STOP = new Set(
  'a an the of to for in on at by and or is are was be it this that with from your my our their his her i you we they me will send make write get do ll gap what'.split(
    ' ',
  ),
);
const terms = (s) =>
  (
    String(s)
      .toLowerCase()
      .replace(/(\d),(?=\d)/g, '$1')
      .match(/[\p{L}\p{N}]+/gu) || []
  )
    .filter((t) => !STOP.has(t) && (t.length > 1 || /\d/.test(t)))
    .map((t) => (t.length > 3 ? t.replace(/(?:es|s)$/, '') : t));

export function byWords(chunks, query, k) {
  const q = [...new Set(terms(query))];
  const docs = chunks.map((c) => {
    const named = new Set(terms(c.file.replace(/\.\w+$/, '').replace(/[-_.]/g, ' ')));
    const t = terms(`${c.file.replace(/[-_.]/g, ' ')} ${c.text}`);
    const tf = new Map();
    for (const x of t) tf.set(x, (tf.get(x) || 0) + 1);
    return { c, tf, named, n: t.length };
  });
  const avg = docs.reduce((n, d) => n + d.n, 0) / (docs.length || 1) || 1;
  const idf = new Map(
    q.map((t) => {
      const df = docs.filter((d) => d.tf.has(t)).length;
      return [t, Math.log(1 + (docs.length - df + 0.5) / (df + 0.5))];
    }),
  );
  return docs
    .map((d) => {
      let s = 0;
      let hits = 0;
      let titled = false;
      for (const t of q) {
        const f = d.tf.get(t);
        if (f) {
          hits++;
          titled ||= d.named.has(t);
          s += (idf.get(t) * (f * 2.2)) / (f + 1.2 * (0.25 + (0.75 * d.n) / avg));
        }
      }
      return { c: d.c, s, about: hits >= 2 || titled };
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, k);
}
const merge = (lists, k) => {
  const score = new Map();
  for (const l of lists) l.forEach((c, i) => score.set(c, (score.get(c) || 0) + 1 / (60 + i)));
  return [...score]
    .sort((a, b) => b[1] - a[1])
    .slice(0, k)
    .map(([c]) => c);
};

export function boxLibrary(dir) {
  const path = join(dir, 'library.json');
  let lib = { files: {} };
  let checked = 0;
  let busy = null;
  try {
    lib = JSON.parse(readFileSync(path, 'utf8'));
  } catch {}
  const all = () => Object.values(lib.files).flatMap((f) => f.chunks);
  const save = () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${path}.tmp`, JSON.stringify(lib), { mode: 0o600 });
    renameSync(`${path}.tmp`, path);
  };

  async function listing(folder, depth = 0) {
    const out = [];
    const r = await (
      await call('box', `/2.0/folders/${folder}/items?fields=id,name,type,etag,size&limit=200`, {
        method: 'GET',
      })
    ).json();
    for (const e of r.entries || []) {
      if (e.type === 'folder' && depth < 2) out.push(...(await listing(e.id, depth + 1)));
      else if (e.type === 'file' && READS.test(e.name) && (e.size ?? 0) <= MAX_BYTES) out.push(e);
    }
    return out.slice(0, MAX_FILES);
  }

  async function refresh() {
    const on = await partners.attached();
    if (!on.box) return;
    const now = await listing(await partners.boxFolder(FOLDER));
    const ids = new Set(now.map((f) => f.id));
    let changed = false;
    const forget = async (f) => {
      if (f.inPinecone) {
        await partners.unlearn(f.chunks.map((c) => c.id)).catch((e) => console.error('[library]', e.message));
      }
    };
    for (const [id, f] of Object.entries(lib.files)) {
      if (!ids.has(id)) {
        await forget(f);
        delete lib.files[id];
        changed = true;
      }
    }
    for (const f of now) {
      const have = lib.files[f.id];
      if (have?.etag === f.etag && (have.inPinecone || !on.pinecone || have.problem)) continue;
      const entry = {
        name: f.name,
        etag: f.etag,
        chunks: have?.etag === f.etag ? have.chunks : [],
        inPinecone: false,
      };
      try {
        if (!entry.chunks.length) {
          if (have) await forget(have);
          const buf = Buffer.from(
            await (await call('box', `/2.0/files/${f.id}/content`, { method: 'GET' })).arrayBuffer(),
          );
          entry.chunks = chunk(await readFileText(f.name, buf)).map((c, i) => ({
            ...c,
            id: `lib-${f.id}-${f.etag}-${i}`,
            file: f.name,
            url: `https://app.box.com/file/${f.id}`,
          }));
          if (!entry.chunks.length) entry.problem = 'it has no text I can read';
        }
      } catch (e) {
        entry.problem = e.message.slice(0, 160);
        if (e.status) delete entry.etag;
        console.error('[library]', f.name, e.message);
      }
      if (on.pinecone && entry.chunks.length) {
        try {
          await partners.learn(entry.chunks);
          entry.inPinecone = true;
        } catch (e) {
          console.error('[pinecone]', e.message);
        }
      }
      lib.files[f.id] = entry;
      changed = true;
    }
    if (changed) save();
  }

  return {
    async sync(force = false) {
      if (!force && Date.now() - checked < FRESH) return;
      busy ??= refresh()
        .then(
          () => {
            checked = Date.now();
          },
          (e) => console.error('[library]', e.message),
        )
        .finally(() => {
          busy = null;
        });
      await busy;
    },
    async search(query, k = 5, { strict = false } = {}) {
      const chunks = all();
      if (!chunks.length) return [];
      const words = byWords(chunks, query, 8)
        .filter((x) => !strict || x.about)
        .map((x) => x.c);
      let near = [];
      if ((await partners.attached()).pinecone) {
        try {
          const byId = new Map(chunks.map((c) => [c.id, c]));
          near = (await partners.nearest(query, strict ? 3 : 8)).map((id) => byId.get(id)).filter(Boolean);
        } catch (e) {
          console.error('[pinecone]', e.message);
        }
      }
      return merge([words, near], k);
    },
    names: () => Object.values(lib.files).map((f) => ({ name: f.name, problem: f.problem })),
  };
}

export const SAMPLES = [
  'sample-goa-hotel-booking.txt',
  'sample-goa-train-tickets.csv',
  'sample-soldering-workshop.md',
];
let sample = null;

async function sampleChunks() {
  sample ??= Promise.all(
    SAMPLES.map(async (file) =>
      chunk(await readFileText(file, readFileSync(new URL(`../public/${file}`, import.meta.url)))).map(
        (c, i) => ({ ...c, id: `${file}-${i}`, file, url: `/${file}` }),
      ),
    ),
  ).then((x) => x.flat());
  return sample;
}

export const sampleLibrary = {
  async sync() {},
  async search(query, k = 5, { strict = false } = {}) {
    return byWords(await sampleChunks(), query, k)
      .filter((x) => !strict || x.about)
      .map((x) => x.c);
  },
  names: () => SAMPLES.map((name) => ({ name })),
};
