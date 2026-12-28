// A stand-in for the Sprites gateway: same discovery and paths, canned answers.
import http from 'node:http';
export function fakeGateway(reply, library = {}) {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    const parts = []; for await (const c of req) parts.push(c);
    const body = Buffer.concat(parts).toString(), base = `http://127.0.0.1:${server.address().port}/v1/gateway`;
    seen.push({ url: req.url, headers: req.headers, body });
    const send = (code, v) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(v));
    if (req.url === '/v1/gateway/list') return send(200, { connected: ['openrouter', 'deepgram', 'box', 'pinecone'].map((p) => ({ provider: p, gateway_base_url: `${base}/${p}/conn_1` })), available: [{ provider: 'slack', setup_url: 'x' }] });
    const path = req.url.replace('/v1/gateway', '');
    if (path === '/openrouter/conn_1/chat/completions') return send(404, {});
    if (path.startsWith('/openrouter')) return send(200, { model: 'fake', choices: [{ message: { content: reply(JSON.parse(body)) } }] });
    if (path.includes('/v1/listen')) return send(200, { results: { channels: [{ alternatives: [{ transcript: "I'll call Sam tomorrow" }] }] } });
    if (path.includes('/v1/speak')) return res.writeHead(200, { 'content-type': 'audio/mpeg' }).end('mp3mp3');
    if (path === '/box/conn_1/2.0/folders') return send(409, {});
    if (path.startsWith('/box/conn_1/2.0/folders/0/items')) return send(200, { entries: [{ type: 'folder', name: 'Loose Ends', id: '77' }, { type: 'folder', name: 'Loose Ends Library', id: '88' }] });
    if (path.startsWith('/box/conn_1/2.0/folders/88/items')) return send(200, { entries: Object.entries(library).map(([id, f]) => ({ type: 'file', id, name: f.name, etag: f.etag || '0', size: f.data.length })) });
    const dl = /^\/box\/conn_1\/2\.0\/files\/(\w+)\/content$/.exec(path);
    if (dl && req.method === 'GET') return library[dl[1]] ? res.writeHead(200).end(library[dl[1]].data) : send(404, {});
    if (path === '/box/conn_1/2.0/files/content') return send(403, { error: 'endpoint is not supported' });
    if (path === '/box/conn_1/upload/files/content') return send(201, { entries: [{ id: '99' }] });
    if (path === '/pinecone/conn_1/indexes' && req.method === 'GET') return send(200, { indexes: [{ name: 'loose-ends', status: { ready: true } }] });
    if (path.endsWith('/embed')) return send(200, { data: JSON.parse(body).inputs.map(() => ({ values: [1, 0] })) });
    if (path.endsWith('/query') && JSON.parse(body).namespace === 'library') return send(200, { matches: [] });
    if (path.endsWith('/query')) return send(200, { matches: [{ id: 'old', score: .95, metadata: { what: 'Send Priya notes', who: 'Priya', state: 'dropped', moves: 0, daysLate: 0 } }] });
    return send(200, {});
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ seen, close: () => server.close(), base: `http://127.0.0.1:${server.address().port}/v1/gateway` })));
}
