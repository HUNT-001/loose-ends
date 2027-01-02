import http from 'node:http';

export function fakeGateway(reply, library = {}, { extra = [] } = {}) {
  const seen = [];
  const mail = { inboxes: [], inbox: [], sent: [], labels: {} };
  const server = http.createServer(async (req, res) => {
    const parts = [];
    for await (const c of req) parts.push(c);
    const body = Buffer.concat(parts).toString();
    const base = `http://127.0.0.1:${server.address().port}/v1/gateway`;
    seen.push({ url: req.url, headers: req.headers, body });
    const send = (code, v) =>
      res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(v));
    if (req.url === '/v1/gateway/list') {
      return send(200, {
        connected: ['openrouter', 'deepgram', 'box', 'pinecone', ...extra].map((p) => ({
          provider: p,
          gateway_base_url: `${base}/${p}/conn_1`,
        })),
        available: [{ provider: 'slack', setup_url: 'x' }],
      });
    }
    const path = req.url.replace('/v1/gateway', '');
    if (path === '/openrouter/conn_1/chat/completions') return send(404, {});
    if (path === '/tavily/conn_1/search') {
      return send(200, {
        results: [
          {
            url: 'https://www.goascooters.example/rates',
            title: 'Scooter hire rates in Goa',
            content: 'Activa scooter hire in North Goa costs ₹400 per day, helmet included.',
          },
          { url: 'http://insecure.example', title: 'x', content: 'ignored' },
        ],
      });
    }
    const am = /^\/agentmail\/conn_1\/v0(\/.*?)(\?.*)?$/.exec(path);
    if (am) {
      const [, p] = am;
      const j = body ? JSON.parse(body) : {};
      if (p === '/inboxes' && req.method === 'GET') {
        return send(200, { count: mail.inboxes.length, inboxes: mail.inboxes });
      }
      if (p === '/inboxes') {
        const b = {
          inbox_id: `${j.username}@agentmail.to`,
          email: `${j.username}@agentmail.to`,
          client_id: j.client_id,
        };
        mail.inboxes.push(b);
        return send(200, b);
      }
      if (p === '/webhooks') {
        mail.hook = j;
        return send(200, { webhook_id: 'w1' });
      }
      if (/\/messages\/send$/.test(p)) {
        mail.sent.push(j);
        return send(200, { message_id: `sent-${mail.sent.length}`, thread_id: `t${mail.sent.length}` });
      }
      const one = /^\/inboxes\/[^/]+\/messages\/([^/]+)$/.exec(p);
      if (one && req.method === 'PATCH') {
        mail.labels[decodeURIComponent(one[1])] = j.add_labels;
        return send(200, {});
      }
      if (one) {
        return send(
          200,
          mail.inbox.find((m) => m.message_id === decodeURIComponent(one[1])),
        );
      }
      if (/\/messages$/.test(p)) {
        return send(200, { messages: mail.inbox.map(({ text, extracted_text, ...head }) => head).reverse() });
      }
    }
    if (path.startsWith('/openrouter')) {
      return send(200, { model: 'fake', choices: [{ message: { content: reply(JSON.parse(body)) } }] });
    }
    if (path.includes('/v1/listen')) {
      return send(200, {
        results: { channels: [{ alternatives: [{ transcript: "I'll call Sam tomorrow" }] }] },
      });
    }
    if (path.includes('/v1/speak')) return res.writeHead(200, { 'content-type': 'audio/mpeg' }).end('mp3mp3');
    if (path === '/box/conn_1/2.0/folders') return send(409, {});
    if (path.startsWith('/box/conn_1/2.0/folders/0/items')) {
      return send(200, {
        entries: [
          { type: 'folder', name: 'Loose Ends', id: '77' },
          { type: 'folder', name: 'Loose Ends Library', id: '88' },
        ],
      });
    }
    if (path.startsWith('/box/conn_1/2.0/folders/88/items')) {
      return send(200, {
        entries: Object.entries(library).map(([id, f]) => ({
          type: 'file',
          id,
          name: f.name,
          etag: f.etag || '0',
          size: f.data.length,
        })),
      });
    }
    const dl = /^\/box\/conn_1\/2\.0\/files\/(\w+)\/content$/.exec(path);
    if (dl && req.method === 'GET') {
      return library[dl[1]] ? res.writeHead(200).end(library[dl[1]].data) : send(404, {});
    }
    if (path === '/box/conn_1/2.0/files/content') return send(403, { error: 'endpoint is not supported' });
    if (path === '/box/conn_1/upload/files/content') return send(201, { entries: [{ id: '99' }] });
    if (path === '/pinecone/conn_1/indexes' && req.method === 'GET') {
      return send(200, { indexes: [{ name: 'loose-ends', status: { ready: true } }] });
    }
    if (path.endsWith('/embed')) {
      return send(200, { data: JSON.parse(body).inputs.map(() => ({ values: [1, 0] })) });
    }
    if (path.endsWith('/query') && JSON.parse(body).namespace === 'library') {
      return send(200, { matches: [] });
    }
    if (path.endsWith('/query')) {
      return send(200, {
        matches: [
          {
            id: 'old',
            score: 0.95,
            metadata: { what: 'Send Priya notes', who: 'Priya', state: 'dropped', moves: 0, daysLate: 0 },
          },
        ],
      });
    }
    return send(200, {});
  });
  return new Promise((r) =>
    server.listen(0, '127.0.0.1', () =>
      r({
        seen,
        mail,
        close: () => server.close(),
        base: `http://127.0.0.1:${server.address().port}/v1/gateway`,
      }),
    ),
  );
}
