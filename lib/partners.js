import { call, connectors } from './gateway.js';

// ---- Deepgram: ears and voice -------------------------------------------
export async function listen(audio, type) {
  const r = await call('deepgram', '/v1/listen?model=nova-3&smart_format=true&detect_language=true', { body: audio, headers: { 'content-type': type } });
  return (await r.json()).results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() || '';
}
export async function speak(text) {
  const model = process.env.DEEPGRAM_VOICE || 'aura-2-thalia-en';
  const r = await call('deepgram', `/v1/speak?model=${encodeURIComponent(model)}`, { json: { text } });
  return Buffer.from(await r.arrayBuffer());
}

// ---- Box: where finished work is filed ----------------------------------
const folders = new Map();
export async function boxFolder(name = 'Loose Ends') {
  if (folders.has(name)) return folders.get(name);
  let folder;
  try {
    folder = (await (await call('box', '/2.0/folders', { json: { name, parent: { id: '0' } } })).json()).id;
  } catch (e) {
    if (e.status !== 409) throw e; // already there from last time
    const list = await (await call('box', '/2.0/folders/0/items?fields=id,name,type&limit=1000', { method: 'GET' })).json();
    folder = list.entries?.find((x) => x.type === 'folder' && x.name === name)?.id;
    if (!folder) throw e;
  }
  folders.set(name, folder);
  return folder;
}
// Box serves uploads from a second host. The Fly connector maps it to /upload;
// the usual /2.0 path answers 403. The other is kept in case that changes.
let uploadPath = process.env.BOX_UPLOAD_PATH || null;
export async function fileAway(name, data, type = 'text/markdown') {
  const parent = await boxFolder();
  const paths = uploadPath ? [uploadPath] : ['/upload/files/content', '/api/2.0/files/content'];
  let last;
  for (const path of paths) {
    const form = new FormData();
    form.append('attributes', JSON.stringify({ name, parent: { id: parent } })); // must come first
    form.append('file', new Blob([data], { type }), name);
    try {
      const id = (await (await call('box', path, { body: form })).json()).entries?.[0]?.id;
      if (!id) throw new Error('Box returned no file id');
      uploadPath = path;
      return `https://app.box.com/file/${id}`;
    } catch (e) { last = e; if (![403, 404, 405].includes(e.status)) break; }
  }
  throw last;
}

// ---- Pinecone: the long memory ------------------------------------------
const INDEX = process.env.PINECONE_INDEX || 'loose-ends';
const EMBED = 'multilingual-e5-large'; // 1024 dimensions
// Through the Fly gateway an index can only be addressed once it exists, so list
// first, create if missing, and wait for it to be ready.
const pc = (path, o = {}) => call('pinecone', path, { ...o, headers: { 'X-Pinecone-API-Version': '2025-01', ...(o.headers || {}) } });
let ready = null;
async function pineconeIndex() {
  ready ??= (async () => {
    const find = async () => ((await (await pc('/indexes', { method: 'GET' })).json()).indexes || []).find((i) => i.name === INDEX);
    let idx = await find();
    if (!idx) {
      await pc('/indexes', { json: { name: INDEX, dimension: 1024, metric: 'cosine', spec: { serverless: { cloud: 'aws', region: 'us-east-1' } } } })
        .catch((e) => { if (e.status !== 409) throw e; });
      idx = await find();
    }
    for (let i = 0; i < 30 && !idx?.status?.ready; i++) { await new Promise((r) => setTimeout(r, 2000)); idx = await find(); }
    if (!idx?.status?.ready) throw new Error(`the Pinecone index "${INDEX}" is not ready yet; try again in a minute`);
  })().catch((e) => { ready = null; throw e; });
  return ready;
}
async function embedAll(texts, kind) {
  const r = await pc('/embed', { json: { model: EMBED, parameters: { input_type: kind, truncate: 'END' }, inputs: texts.map((text) => ({ text })) } });
  return (await r.json()).data.map((d) => d.values);
}
const embed = async (text, kind) => (await embedAll([text], kind))[0];
// Passages from the wearer's files, in their own namespace. Only the numbers
// and the id go to Pinecone; the text stays on the Sprite.
const FILES = 'library';
export async function learn(chunks) {
  await pineconeIndex();
  for (let i = 0; i < chunks.length; i += 48) {
    const part = chunks.slice(i, i + 48), vecs = await embedAll(part.map((c) => `${c.file}: ${c.text}`), 'passage');
    await pc(`/indexes/${INDEX}/vectors/upsert`, { json: { namespace: FILES, vectors: part.map((c, j) => ({ id: c.id, values: vecs[j] })) } });
  }
}
export async function unlearn(ids) {
  for (let i = 0; i < ids.length; i += 500) await pc(`/indexes/${INDEX}/vectors/delete`, { json: { namespace: FILES, ids: ids.slice(i, i + 500) } });
}
export async function nearest(text, topK) {
  await pineconeIndex();
  const r = await pc(`/indexes/${INDEX}/query`, { json: { namespace: FILES, vector: await embed(text, 'query'), topK } });
  return ((await r.json()).matches || []).map((m) => m.id);
}
const asText = (p) => `${p.what}${p.who ? ` (to ${p.who})` : ''}`;
export async function remember(p) {
  await pineconeIndex();
  await pc(`/indexes/${INDEX}/vectors/upsert`, { json: { vectors: [{ id: p.id, values: await embed(asText(p), 'passage'),
    metadata: { what: p.what, who: p.who || '', state: p.state, moves: p.moves, daysLate: Math.max(0, Math.round(((p.closed ?? p.due) - p.due) / 86_400_000)) } }] } });
}
export async function recall(p) {
  await pineconeIndex();
  const r = await pc(`/indexes/${INDEX}/query`, { json: { vector: await embed(asText(p), 'query'), topK: 6, includeMetadata: true } });
  return ((await r.json()).matches || []).filter((m) => m.id !== p.id && m.score > 0.82).map((m) => m.metadata);
}
// Without Pinecone, the same question answered by shared words and names.
const words = (p) => new Set(asText(p).toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || []);
export function recallLocally(p, all) {
  const w = words(p);
  return all.filter((q) => q.id !== p.id && ((p.who && q.who.toLowerCase() === p.who.toLowerCase()) || [...words(q)].filter((x) => w.has(x)).length >= 2))
    .map((q) => ({ what: q.what, who: q.who, state: q.state, moves: q.moves, daysLate: Math.max(0, Math.round(((q.closed ?? q.due) - q.due) / 86_400_000)) }));
}
export function trackRecord(past) {
  const kept = past.filter((x) => x.state === 'kept'), late = kept.filter((x) => x.daysLate > 0);
  const dropped = past.filter((x) => x.state === 'dropped'), moved = past.filter((x) => x.moves > 0);
  if (!kept.length && !dropped.length && !moved.length) return '';
  const bits = [];
  if (kept.length) bits.push(`kept ${kept.length}${late.length ? ` (${late.length} late)` : ''}`);
  if (dropped.length) bits.push(`dropped ${dropped.length}`);
  if (moved.length) bits.push(`moved ${moved.length}`);
  return `Similar promises before: ${bits.join(', ')}.`;
}
export async function attached() {
  const c = await connectors();
  return { openrouter: !!c.openrouter, deepgram: !!c.deepgram, box: !!c.box, pinecone: !!c.pinecone, agentmail: !!c.agentmail, tavily: !!c.tavily, notion: !!c.notion, github: !!c.github, calendar: !!c.google_workspace };
}
