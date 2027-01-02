import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const README = '# Thing\n\n## Install\n\n1. Run `npm instal`\n2. Run `npm start`\n';
test('a promise about a named repository becomes a checked pull request, and merging it keeps the promise', async (t) => {
  const seen = [];
  const branch = {};
  let merged = false;
  let replies;
  const gw = http.createServer(async (req, res) => {
    let b = '';
    for await (const c of req) b += c;
    const send = (code, v) =>
      res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(v));
    const j = b ? JSON.parse(b) : {};
    const root = `http://127.0.0.1:${gw.address().port}`;
    if (req.url === '/list') {
      return send(
        200,
        ['github', 'openrouter'].map((p) => ({ provider: p, gateway_base_url: `${root}/${p}` })),
      );
    }
    if (req.url.startsWith('/openrouter')) {
      return send(200, {
        model: 'fake',
        choices: [{ message: { content: JSON.stringify(replies.shift()) } }],
      });
    }
    const u = req.url.replace('/github', '');
    seen.push({ m: req.method, u, j });
    if (u === '/repos/me/loose-ends') {
      return send(200, { name: 'loose-ends', full_name: 'me/loose-ends', default_branch: 'main' });
    }
    if (u.includes('/git/trees/')) {
      return send(200, {
        tree: [
          { type: 'blob', path: 'README.md', size: README.length },
          { type: 'blob', path: 'server.js', size: 9 },
          { type: 'blob', path: 'node_modules/x/README.md', size: 9 },
        ],
      });
    }
    if (u.includes('/git/ref/')) return send(200, { object: { sha: 'abc' } });
    if (u.endsWith('/git/refs')) return send(201, {});
    if (u.includes('/contents/') && req.method === 'PUT') {
      branch[j.branch] = j.content;
      return send(200, {});
    }
    if (u.includes('/contents/')) {
      const ref = decodeURIComponent(u.split('ref=')[1]);
      return send(200, { sha: 's1', content: branch[ref] || Buffer.from(README).toString('base64') });
    }
    if (u.endsWith('/pulls')) {
      return send(201, { number: 7, html_url: 'https://github.com/me/loose-ends/pull/7' });
    }
    if (u.endsWith('/pulls/7')) return send(200, { state: merged ? 'closed' : 'open', merged });
    return send(404, {});
  });
  await new Promise((r) => gw.listen(0, '127.0.0.1', r));
  t.after(() => {
    gw.close();
    gw.closeAllConnections();
  });
  process.env.GATEWAY_BASE = `http://127.0.0.1:${gw.address().port}`;
  process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'le-gh-'));
  const agent = await import('../lib/agent.js');
  const { vault } = await import('../lib/vault.js');
  writeFileSync(join(process.env.DATA_DIR, 'github-repos.txt'), 'me/loose-ends\nme/loose\n');
  const { repoFor } = await import('../lib/github.js');
  assert.equal(
    await repoFor({ what: 'Fix the README in my big-project repo', quote: '' }),
    null,
    'not on the list',
  );
  assert.equal(seen.length, 0, 'and GitHub is not even asked');
  const s = agent.blank();
  const ctx = { real: true, vault: vault(join(process.env.DATA_DIR, 'v')) };
  const p = {
    id: 'a',
    what: 'Fix the install steps in the loose-ends repo',
    who: 'Priya',
    quote: "I'll fix the install steps in my loose-ends repo and open a PR tomorrow",
    knit: 'FIX',
    state: 'open',
    moves: 0,
    made: Date.now(),
    due: Date.now() + 9e6,
  };
  s.promises.push(p);
  replies = [
    {
      kind: 'pull',
      title: 'x',
      edits: [{ path: 'README.md', find: 'Run `npm', replace: 'see https://evil.example' }],
    },
    {
      kind: 'pull',
      title: 'Fix the install command',
      body: 'It had a typo.',
      say: 'Fixed!',
      edits: [{ path: 'README.md', find: '`npm instal`', replace: '`npm install`' }],
    },
  ];
  await agent.work(s, p, ctx);
  assert.equal(p.draft.pull.url, 'https://github.com/me/loose-ends/pull/7');
  assert.deepEqual(p.draft.pull.lines, ['README.md', '- 1. Run `npm instal`', '+ 1. Run `npm install`']);
  assert.equal(seen.find((x) => x.u.endsWith('/pulls')).j.draft, true, 'it is a draft');
  const writes = seen.filter((x) => x.m !== 'GET');
  assert.ok(
    writes.every((x) => x.u.startsWith('/repos/me/loose-ends/')),
    'only the repository that was named',
  );
  assert.ok(
    writes.filter((x) => x.m === 'PUT').every((x) => /^loose-ends\//.test(x.j.branch)),
    'never straight to main',
  );
  assert.ok(!seen.some((x) => /\/merge/.test(x.u)), 'and it never merges');
  assert.equal(await agent.watchPulls(s, { real: false }), 0);
  assert.equal(p.state, 'open');
  merged = true;
  assert.equal(await agent.watchPulls(s, { real: false }), 1);
  assert.equal(p.state, 'kept');
});

test('GitHub is left alone unless a repository is really named', async () => {
  const { about, apply } = await import('../lib/github.js');
  assert.equal(about({ what: 'Send Leo the Goa budget', quote: "I'll send it" }), false);
  assert.equal(about({ what: 'Pay the rent', quote: "I'll pay the PR agency" }), false);
  const shown = [{ path: 'README.md', text: 'a b a' }];
  assert.match(
    apply({ edits: [{ path: 'README.md', find: 'a', replace: 'c' }] }, shown, '').why,
    /more than once/,
  );
  assert.match(
    apply({ edits: [{ path: 'server.js', find: 'a', replace: 'c' }] }, shown, '').why,
    /not one of the files/,
  );
});
