// The only file that talks to the outside world. Every call goes through the
// Sprites gateway, which attaches the credential after the request has left
// this machine. There is no API key in this repo, its environment or its disk.
const bases = () => process.env.GATEWAY_BASE
  ? [process.env.GATEWAY_BASE]
  : ['http://sprite.internal/v1/gateway', 'https://api.sprites.dev/v1/gateway'];
const WANTED = ['openrouter', 'deepgram', 'box', 'pinecone', 'agentmail', 'tavily', 'notion', 'github', 'google_workspace'];
const TTL = 5 * 60_000;

let cache = { at: 0, found: {} };
let inflight = null;

// The list's exact shape differs between Sprites versions, so walk it and pick
// up any object that carries a gateway_base_url for a provider we use.
export const unknown = new Set(); // attached, but not one we use
export function parseList(json) {
  const found = {};
  const walk = (node, key) => {
    if (!node || typeof node !== 'object') return;
    const url = node.gateway_base_url;
    if (typeof url === 'string') {
      const fromUrl = url.match(/\/gateway\/([^/]+)\//)?.[1];
      const name = String(node.provider || fromUrl || node.name || key || '').toLowerCase().replace(/[\s-]+/g, '_');
      // A Custom API connector says only "custom" as its provider, so go by the name or address it was given.
      const custom = /custom/.test(name) ? Object.values({ ...node, ...node.provider_info, ...node.metadata }).filter((v) => typeof v === 'string').join(' ').toLowerCase() : '';
      const hit = WANTED.find((w) => name.includes(w) || (custom && custom.replace(url.toLowerCase(), '').includes(w)));
      if (!hit) unknown.add([node.provider, node.name].filter(Boolean).join(' / ') || url);
      if (hit && !found[hit]) found[hit] = url.replace(/\/+$/, '');
    }
    for (const [k, v] of Object.entries(node)) walk(v, Array.isArray(node) ? key : k);
  };
  walk(json);
  return found;
}

async function discover() {
  const found = {};
  for (const p of WANTED) {
    const manual = process.env[`${p.toUpperCase()}_GATEWAY_URL`];
    if (manual) found[p] = manual.replace(/\/+$/, '');
  }
  for (const base of bases()) {
    try {
      const r = await fetch(`${base}/list`, { signal: AbortSignal.timeout(4000) });
      if (!r.ok) continue;
      return { ...parseList(await r.json()), ...found };
    } catch { /* not on this kind of Sprite; try the next base */ }
  }
  return found;
}

export async function connectors(force = false) {
  if (!force && Date.now() - cache.at < TTL) return cache.found;
  inflight ??= discover().then((found) => { cache = { at: Date.now(), found }; })
    .finally(() => { inflight = null; });
  await inflight;
  return cache.found;
}

export async function call(provider, path, { method = 'POST', json, body, headers = {}, timeout = 45_000 } = {}) {
  const base = (await connectors())[provider];
  if (!base) throw new Error(`${provider} connector is not attached`);
  const go = () => fetch(base + path, {
    method,
    headers: json ? { 'content-type': 'application/json', ...headers } : headers,
    body: json ? JSON.stringify(json) : body,
    signal: AbortSignal.timeout(timeout),
  });
  let r = await go();
  // The gateway sometimes has a moment (Box answered "oauth_unreachable").
  // A read is safe to repeat. So is anything the gateway never passed on,
  // which is what these two errors mean.
  if (r.status >= 500) {
    const said = await r.text().catch(() => '');
    if (method === 'GET' || /oauth_unreachable|could not resolve/.test(said)) { await new Promise((ok) => setTimeout(ok, 2000)); r = await go(); }
    else r = new Response(said, { status: r.status });
  }
  if (!r.ok) {
    const err = new Error(`${provider} answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
    err.status = r.status;
    throw err;
  }
  return r;
}
