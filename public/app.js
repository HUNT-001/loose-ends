import { COLORS, mount, sound } from '/sweater.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
const tz = new Date().getTimezoneOffset();
let state = null;
let got = 0;
let open = null;
let moving = null;
let first = true;
let busy = false;
const sweater = mount($('sweater'), (id) => {
  open = open === id ? null : id;
  sweater.light(open);
  paint();
  document.getElementById(`p-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
});

async function api(path, data, raw) {
  const r = await fetch(
    `/api/${path}`,
    data === undefined
      ? {}
      : raw
        ? { method: 'POST', body: data, headers: { 'content-type': data.type } }
        : {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ...data, tz }),
          },
  );
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || 'That did not work. Try again.');
  return out;
}

async function run(button, path, data) {
  if (busy) return;
  busy = true;
  const label = button?.textContent;
  if (button) {
    button.disabled = true;
    button.textContent = 'Working…';
  }
  $('error').textContent = '';
  try {
    take(await api(path, data));
    return true;
  } catch (e) {
    $('error').textContent = e.message;
    $('error').scrollIntoView({ block: 'nearest' });
    return false;
  } finally {
    busy = false;
    if (button) {
      button.disabled = false;
      button.textContent = label;
    }
  }
}

let seen = '';
let asking = null;

function take(s) {
  state = s;
  got = Date.now();
  seen = JSON.stringify({ ...s, now: 0 });
  sweater.set(s.promises, s.now, first);
  first = false;
  paint();
  follow();
}

function follow() {
  if (asking || !(state.busy || Object.keys(state.working).length)) return;
  asking = setTimeout(async () => {
    try {
      const s = await api('state');
      if (!busy && moving === null && JSON.stringify({ ...s, now: 0 }) !== seen) {
        asking = null;
        take(s);
        return;
      }
    } catch {}
    asking = null;
    follow();
  }, 900);
}

const now = () => state.now + Date.now() - got;
const fmt = (ms, o) => new Date(ms).toLocaleString([], o);

function when(p) {
  const d = p.due - now();
  const h = Math.abs(d) / 3.6e6;
  const span = h < 1 ? 'under an hour' : h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`;
  return d < 0
    ? `${span} late`
    : `Due in ${span}, ${fmt(p.due, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`;
}

function button(text, fn, cls) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.onclick = () => fn(b);
  return b;
}

function calendarLink(p) {
  const at = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE',
    text: p.what,
    dates: `${at(p.due - 18e5)}/${at(p.due)}`,
    details: `You said: "${p.quote}"${p.who ? `\nTo: ${p.who}` : ''}\n\nFrom Loose Ends: ${location.origin}`,
  })}`;
}

function row(p) {
  const li = el('li', p.id === open ? 'lit' : '');
  li.id = `p-${p.id}`;
  const what = el('p', 'what');
  const sw = el('i');
  sw.style.background = COLORS[p.color % COLORS.length][0];
  what.append(sw, el('span', '', p.what));
  li.append(what);
  if (p.state !== 'open') {
    li.append(
      el('p', 'due', p.state === 'kept' ? (p.closed > p.due ? 'Kept, a bit late' : 'Kept') : 'Let go'),
    );
    if (state.real && p.draft) li.append(button('Show this to visitors', (b) => show(b, p), 'plain'));
    return li;
  }
  li.append(
    el(
      'p',
      now() > p.due ? 'due late' : 'due',
      `${p.who ? `To ${p.who}. ` : ''}${when(p)}${p.guessed ? '. You never said when, so I picked' : ''}`,
    ),
  );
  if (p.record) li.append(el('p', 'note', p.record));
  if (p.risk) li.append(el('p', 'note risk', `${p.risk} I will start this one a day early.`));
  const at = state.working[p.id];
  const acts = el('div', 'acts');
  const go = (a) => (b) => run(b, `promise/${p.id}/${a}`, {});
  acts.append(button('Kept it', go('keep'), 'main'));
  if (at) {
    const b = button('Working…', () => {});
    b.disabled = true;
    acts.append(b);
  } else {
    acts.append(
      p.draft
        ? button(p.id === open ? 'Hide the work' : 'See the work', () => {
            open = open === p.id ? null : p.id;
            sweater.light(open);
            paint();
          })
        : button('Do it for me', (b) => doWork(b, p)),
    );
  }
  acts.append(
    button('Move it', () => {
      moving = moving === p.id ? null : p.id;
      paint();
    }),
    button('Let it go', go('drop')),
    button('Not a promise', go('remove')),
  );
  if (p.due > now()) {
    const a = el('a', '', 'Add to Google Calendar');
    a.href = calendarLink(p);
    a.target = '_blank';
    a.rel = 'noopener';
    acts.append(a);
  }
  li.append(acts);
  if (moving === p.id) {
    const f = el('form', 'move');
    const i = el('input');
    i.type = 'datetime-local';
    i.required = true;
    i.setAttribute('aria-label', 'New time');
    i.value = new Date(Math.max(p.due, now()) + 864e5 - tz * 6e4).toISOString().slice(0, 16);
    f.append(i, el('button', '', 'Save new time'));
    f.onsubmit = (e) => {
      e.preventDefault();
      const due = new Date(i.value).getTime();
      moving = null;
      run(f.querySelector('button'), `promise/${p.id}/move`, { due });
    };
    li.append(f);
  }
  if (at) {
    const live = el('ol', 'chain live');
    live.setAttribute('aria-live', 'polite');
    live.append(...at.steps.map(link), el('li', 'now', at.line));
    li.append(live);
  } else if (p.draft && p.id === open) li.append(work(p));
  if (p.id === open && p.trail?.length) {
    const h = el('details', 'how');
    const ol = el('ol', 'trail');
    ol.append(
      ...p.trail.map((t) => {
        const x = el('li');
        x.append(
          el('time', '', fmt(t.at, { weekday: 'short', hour: 'numeric', minute: '2-digit' })),
          el('span', '', ` ${t.text}${t.via ? ` (${t.via})` : ''}`),
        );
        return x;
      }),
    );
    h.append(el('summary', '', `Timeline, ${p.trail.length} event${p.trail.length > 1 ? 's' : ''}`), ol);
    li.append(h);
  }
  return li;
}

function link(s) {
  const li = el('li', s.ok ? '' : 'bad');
  li.append(el('b', '', s.name));
  if (s.detail) li.append(' ', el('span', '', s.detail));
  li.append(' ', el('small', '', `${(s.at / 1000).toFixed(1)}s`));
  return li;
}

const toFile = (x) => {
  const a = el('a', '', x.file);
  a.href = x.url;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
};
const KIND = { slides: 'Slides', document: 'Document', spreadsheet: 'Spreadsheet' };

function work(p) {
  const d = el('div', 'draft');
  const f = p.draft.file;
  if (p.draft.replay) {
    d.append(
      el(
        'p',
        'dim',
        `This is a saved copy of a real run from ${fmt(p.draft.replay, { day: 'numeric', month: 'long' })}, so you don\u2019t have to wait for a slow free model. Press Do it again to watch me do it live.`,
      ),
    );
  }
  if (f) {
    const card = fileCard(f, `/api/file/${f.id}`);
    if (p.draft.box) {
      const b = el('a', '', 'Open in Box');
      b.href = p.draft.box;
      b.target = '_blank';
      b.rel = 'noopener';
      card.lastChild.append(b);
    }
    d.append(card);
  }
  if (p.draft.pull) {
    const q = p.draft.pull;
    const card = el('div', 'file');
    const a = el('a', 'download', q.state === 'merged' ? 'See it on GitHub' : 'Review it on GitHub');
    const acts = el('p', 'getit');
    const head = el('p', 'fname');
    head.append(
      el('b', 'tag pr', q.state === 'merged' ? 'MERGED' : 'PULL REQUEST'),
      el('span', '', q.title),
      el('small', '', `${q.repo} #${q.number}, ${q.plus} added, ${q.minus} removed`),
    );
    const code = el('pre', 'diff');
    code.append(
      ...q.lines.map((l) => el('span', l.startsWith('+ ') ? 'add' : l.startsWith('- ') ? 'del' : 'name', l)),
    );
    a.href = q.url;
    a.target = '_blank';
    a.rel = 'noopener';
    acts.append(a);
    card.append(
      head,
      code,
      acts,
      el('p', 'dim', 'I never merge. When you merge it, I mark this promise as kept.'),
    );
    d.append(card);
  }
  if (p.draft.sources?.length) d.append(proof(p.draft.sources));
  else if (p.draft.from?.length) {
    const g = el('p', 'dim', 'Built from ');
    p.draft.from.forEach((x, i) => g.append(i ? ', ' : '', toFile(x)));
    d.append(g);
  }
  return rest(d, p, f);
}

function fileCard(f, href) {
  const card = el('div', 'file');
  const head = el('p', 'fname');
  head.append(
    el('b', `tag ${f.ext}`, f.ext.toUpperCase()),
    el('span', '', f.name),
    el('small', '', `${KIND[f.kind]}, ${Math.max(1, Math.round(f.size / 1024))} KB`),
  );
  card.append(head);
  if (f.preview.table) {
    const t = el('table');
    const tr = el('tr');
    const cols = f.preview.table.columns;
    const at = cols.findIndex((c, i) => i > 0 && /^(notes?|details?|comments?|basis.*|working.*)$/i.test(c));
    const extra = (i) => (i > 0 && /^(category|status|type)$/i.test(cols[i]) ? 'extra' : '');
    tr.append(...cols.flatMap((c, i) => (i === at ? [] : [el('th', extra(i), c)])));
    t.append(tr);
    for (const r of f.preview.table.rows) {
      const row = el('tr');
      r.forEach((c, i) => {
        if (i === at) return;
        const td = el(
          'td',
          `${/^\[.*\]$/.test(c) ? 'gap' : /^~/.test(c) ? 'est' : ''} ${extra(i)}`.trim(),
          c,
        );
        if (!i && at > 0 && r[at]) td.append(el('small', '', r[at]));
        row.append(td);
      });
      t.append(row);
    }
    card.append(t);
    if (f.preview.more) card.append(el('p', 'dim', `and ${f.preview.more} more rows`));
    if (f.preview.sum) card.append(el('p', 'sum', f.preview.sum));
  } else {
    const ol = el('ul', 'outline');
    ol.append(...f.preview.lines.map((l) => el('li', '', l)));
    card.append(ol);
    if (f.preview.first) card.append(el('p', 'dim', f.preview.first));
  }
  const acts = el('p', 'getit');
  const a = el('a', 'download', `Download .${f.ext}`);
  a.href = href;
  a.setAttribute('download', f.name);
  acts.append(a);
  card.append(acts);
  return card;
}

function proof(sources) {
  const g = el('div', 'proof');
  const web = sources.some((x) => x.web);
  const mine = sources.some((x) => !x.web);
  g.append(
    el(
      'b',
      '',
      web && mine ? 'Found in your files and on the web' : web ? 'Found on the web' : 'Found in your files',
    ),
  );
  const ul = el('ul');
  ul.append(
    ...sources.map((x) => {
      const li = el('li');
      const q = el('q', '', x.quote);
      li.append(
        el('b', '', x.value),
        x.name ? ` ${x.name}, from ` : ' from ',
        x.url ? toFile(x) : el('span', '', x.file),
        x.where ? `, ${x.where}: ` : ': ',
        q,
      );
      return li;
    }),
  );
  g.append(ul);
  return g;
}

function rest(d, p, f) {
  if (p.draft.gaps?.length) {
    const g = el('div', 'needs');
    g.append(el('b', '', 'Needs you'));
    const ul = el('ul');
    ul.append(...p.draft.gaps.map((x) => el('li', '', x)));
    g.append(ul, el('p', '', 'Only you know these. They are highlighted in yellow.'));
    d.append(g);
  }
  if (p.draft.checks?.length) {
    const g = el('div', 'needs est');
    g.append(el('b', '', 'My estimates. Check them'));
    const ul = el('ul');
    ul.append(...p.draft.checks.map((x) => el('li', '', x)));
    g.append(ul, el('p', '', 'They are in orange, and already in the totals.'));
    d.append(g);
  }
  if (p.draft.fellBack) {
    d.append(el('p', 'fell', `I could not make a file: ${p.draft.fellBack}. Here is a message instead.`));
  }
  if (p.draft.text) {
    if (f) d.append(el('p', 'dim', 'To send with it:'));
    d.append(el('pre', '', p.draft.text));
  }
  const foot = el('p');
  foot.append(
    el(
      'span',
      '',
      p.draft.by === 'model'
        ? 'Check it before you send it.'
        : 'A plain template. Attach a model and I write the real thing.',
    ),
  );
  if (p.draft.text) {
    foot.append(
      button('Copy', async (b) => {
        await navigator.clipboard.writeText(p.draft.text);
        b.textContent = 'Copied';
      }),
    );
  }
  if (!f && p.draft.box) {
    const a = el('a', '', 'Open in Box');
    a.href = p.draft.box;
    a.target = '_blank';
    a.rel = 'noopener';
    foot.append(a);
  }
  foot.append(button('Do it again', (b) => doWork(b, p)));
  if (state.real) foot.append(button('Show this to visitors', (b) => show(b, p)));
  d.append(foot);
  if (p.draft.steps?.length) {
    const h = el('details', 'how');
    const ol = el('ol', 'chain');
    ol.append(...p.draft.steps.map(link));
    h.append(el('summary', '', 'How I did this'), ol);
    d.append(h);
  }
  return d;
}

function show(b, p) {
  if (
    !confirm(
      `Anyone visiting your sweater will be able to see and download the work for "${p.what}", including what was quoted from your files. Email addresses and Box links are removed. Show it?`,
    )
  ) {
    return;
  }
  run(b, 'tour', { id: p.id });
}

let playing_tour = 0;

async function watch() {
  const t = await api('tour');
  const box = $('replay');
  const body = $('replaybody');
  const run_ = ++playing_tour;
  if (!t.what) return;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  body.replaceChildren();
  box.showModal();
  const add = async (node, pause = 650) => {
    if (run_ !== playing_tour || !box.open) throw 0;
    body.append(node);
    if (!calm) {
      node.classList.add('knitin');
      node.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      await new Promise((r) => setTimeout(r, pause));
    }
  };
  try {
    await add(
      el(
        'p',
        'dim',
        `A recording of a real run on ${fmt(t.trail.at(-1)?.at || t.at, { day: 'numeric', month: 'long' })}. The timings are the real ones; the replay is faster.`,
      ),
    );
    await add(el('h3', '', `${t.what}${t.who ? ` (for ${t.who})` : ''}`));
    if (t.quote) await add(el('q', 'said', t.quote), 900);
    const used = [
      'Sprite',
      'AgentMail',
      'OpenRouter',
      'Box',
      'Pinecone',
      'Tavily',
      'Notion',
      'GitHub',
      'Pushover',
    ].filter((n) => t.trail.some((x) => x.via?.includes(n)));
    if (t.auto) {
      await add(
        el(
          'p',
          'alone',
          `${t.auto === 'email' ? 'It started with one email.' : 'I woke up on my own schedule.'} Nobody pressed a button after that. I used ${used.join(', ')}.`,
        ),
        900,
      );
    }
    const trail = el('ol', 'trail');
    await add(trail, 0);
    for (const x of t.trail) {
      const li = el('li');
      li.append(
        el('time', '', fmt(x.at, { weekday: 'short', hour: 'numeric', minute: '2-digit' })),
        el('span', '', ` ${x.text}${x.via ? ` (${x.via})` : ''}`),
      );
      trail.append(li);
      if (!calm) await new Promise((r) => setTimeout(r, 450));
    }
    if (t.steps.length) {
      await add(el('h3', '', 'How it did the work'), 300);
      const ol = el('ol', 'chain');
      await add(ol, 0);
      for (const x of t.steps) {
        if (run_ !== playing_tour || !box.open) return;
        ol.append(link(x));
        ol.lastChild.scrollIntoView({ block: 'nearest' });
        if (!calm) await new Promise((r) => setTimeout(r, 700));
      }
    }
    if (t.file) await add(fileCard(t.file, '/api/tour/file'));
    if (t.sources.length) await add(proof(t.sources));
    if (t.gaps.length) {
      const g = el('div', 'needs');
      const ul = el('ul');
      ul.append(...t.gaps.map((x) => el('li', '', x)));
      g.append(el('b', '', 'Left for the human'), ul);
      await add(g);
    }
    if (t.text) await add(el('pre', '', t.text), 0);
    if (state.real) {
      await add(
        button(
          'Stop showing this',
          async (b) => {
            box.close();
            await run(b, 'tour', {});
          },
          'plain',
        ),
        0,
      );
    }
  } catch (e) {
    if (e) throw e;
  }
}

async function doWork(b, p) {
  open = p.id;
  sweater.light(open);
  await run(b, `promise/${p.id}/work`, {});
}

function paint() {
  const s = state;
  const live = s.promises.filter((p) => p.state === 'open').sort((a, b) => a.due - b.due);
  const done = s.promises.filter((p) => p.state !== 'open').reverse();
  const late = live.filter((p) => p.due < now()).length;
  $('say').textContent =
    Object.values(s.working)[0]?.line || s.say || 'I am only plain wool. Tell me something you promised.';
  $('speak').hidden = !s.say;
  $('count').textContent = live.length
    ? `${live.length} promise${live.length > 1 ? 's' : ''} to keep${late ? `, ${late} unravelling` : ''}`
    : 'No promises to keep right now';
  $('list').replaceChildren(...live.map(row));
  $('settled').hidden = !done.length;
  $('settled').querySelector('summary').textContent = `${done.length} finished`;
  $('settled')
    .querySelector('ol')
    .replaceChildren(...done.map(row));
  $('log').replaceChildren(
    ...s.log.map((l) => {
      const li = el('li');
      const t = el('time', '', fmt(l.at, { weekday: 'short', hour: 'numeric', minute: '2-digit' }));
      const d = el('div', '', l.text);
      if (l.via) d.append(' ', el('span', '', `(${l.via})`));
      li.append(t, d);
      return li;
    }),
  );
  $('wool').replaceChildren(
    ...[
      ['Brain', 'openrouter', 'OpenRouter', 'pattern matching'],
      ['Ears and voice', 'deepgram', 'Deepgram', 'typing, browser voice'],
      ['Filing', 'box', 'Box', 'kept on this Sprite'],
      ['Long memory', 'pinecone', 'Pinecone', 'matching names'],
    ].map(([job, k, on, off]) => {
      const li = el('li');
      li.append(
        el('span', '', job),
        el(
          'b',
          s.connectors[k] ? '' : 'off',
          s.connectors[k]
            ? s.real || k === 'openrouter' || k === 'deepgram'
              ? `${on}, via connector`
              : `${on}, owner only`
            : off,
        ),
      );
      return li;
    }),
  );
  {
    const li = el('li');
    const n = s.library.length;
    const box = el('b', n ? '' : 'off');
    if (s.real) {
      box.textContent = !s.connectors.box
        ? 'needs Box'
        : n
          ? `${n} in Loose Ends Library`
          : 'add some to Loose Ends Library';
    } else {
      s.library.forEach((f, i) =>
        box.append(
          i ? ', ' : '',
          toFile({ file: f.name.replace(/^sample-|\.\w+$/g, '').replace(/-/g, ' '), url: `/${f.name}` }),
        ),
      );
    }
    li.append(el('span', '', s.real ? 'Your files, in Box' : 'Sample files'), box);
    if (!s.real) li.className = 'wide';
    $('wool').append(li);
  }
  {
    const li = el('li');
    li.append(
      el('span', '', 'Web facts'),
      el(
        'b',
        s.connectors.tavily ? '' : 'off',
        s.connectors.tavily ? 'Tavily, quoted with links' : 'files only',
      ),
    );
    $('wool').append(li);
  }
  {
    const li = el('li', 'wide');
    const b = el('b', s.connectors.agentmail && (!s.real || s.mail?.address) ? '' : 'off');
    b.textContent = !s.connectors.agentmail
      ? 'off'
      : !s.real
        ? 'AgentMail, owner only'
        : !s.mail?.address
          ? 'AgentMail, setting up'
          : `${s.mail.address}${s.mail.email ? '' : ' (add your email below)'}`;
    li.append(el('span', '', 'Its own inbox'), b);
    $('wool').append(li);
  }
  if (s.connectors.notion) {
    const li = el('li');
    const b = el('b');
    if (s.board) {
      const a = el('a', '', 'Open in Notion');
      a.href = s.board;
      a.target = '_blank';
      a.rel = 'noopener';
      b.append(a);
    } else b.textContent = s.real ? 'Notion, setting up' : 'Notion, owner only';
    li.append(el('span', '', 'Promise board'), b);
    $('wool').append(li);
  }
  if (s.connectors.github) {
    const li = el('li');
    li.append(
      el('span', '', 'Code'),
      el('b', '', s.real ? 'GitHub, pull requests only' : 'GitHub, owner only'),
    );
    $('wool').append(li);
  }
  if (s.connectors.pushover) {
    const li = el('li');
    li.append(
      el('span', '', 'Phone alerts'),
      el(
        'b',
        '',
        !s.real
          ? 'Pushover, owner only'
          : s.phone
            ? 'Pushover, when it matters'
            : 'Pushover, needs your user key',
      ),
    );
    $('wool').append(li);
  }
  $('mailme').hidden = !(s.real && s.connectors.agentmail);
  $('morning').hidden = !(s.real && s.connectors.agentmail && s.mail?.email);
  $('watch').hidden = !s.tour;
  $('watch').textContent = `Watch it work: ${s.tour}`;
  $('record').hidden = !s.insights.length;
  $('record')
    .querySelector('ul')
    .replaceChildren(...s.insights.map((x) => el('li', '', x)));
  $('record').querySelector('h2').textContent = s.real
    ? 'Your track record'
    : 'Track record (made-up history)';
  if (s.real && document.activeElement !== $('email')) $('email').value = s.mail?.email || '';
  $('mode').textContent = s.real
    ? 'This is your own sweater. 100% guilt. Do not tumble dry.'
    : 'This is a sample to play with. Please do not type anything private.';
  $('mic').hidden = !(s.connectors.deepgram && navigator.mediaDevices && window.MediaRecorder);
  $('time').hidden = s.real;
  $('login').hidden = s.real;
  $('logout').hidden = !s.real;
  $('clock').textContent = fmt(now(), { weekday: 'long', day: 'numeric', month: 'short' });
  if (document.activeElement !== $('me') && s.me) $('me').value = s.me;
  guide();
}

$('tell').onsubmit = async (e) => {
  e.preventDefault();
  if (await run($('knit'), 'tell', { text: $('text').value, me: $('me').value })) $('text').value = '';
};
$('text').onkeydown = (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('tell').requestSubmit();
};
$('skip').onclick = () => run($('skip'), 'skip', {});
$('reset').onclick = () => {
  skipped = watched = false;
  first = true;
  open = null;
  sweater.light(null);
  run(null, 'reset', {});
};
$('login').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api('login', { key: $('key').value });
    location.reload();
  } catch (x) {
    $('error').textContent = x.message;
    $('error').scrollIntoView({ block: 'center' });
  }
};
const tune = () => {
  $('sound').textContent = sound.muted ? 'Sound off' : 'Sound on';
  $('sound').setAttribute('aria-pressed', String(!sound.muted));
};
tune();
$('sound').onclick = () => {
  sound.toggle();
  tune();
};
$('mailme').onsubmit = (e) => {
  e.preventDefault();
  run($('mailme').querySelector('button'), 'email', { email: $('email').value });
};
$('watch').onclick = () =>
  watch().catch((e) => {
    $('error').textContent = e.message;
  });
$('morning').onclick = () => run($('morning'), 'morning', {});
$('logout').onclick = async () => {
  await api('logout', {});
  location.reload();
};

const SAMPLE = "I'll send Meera the budget for our Goa trip by Friday";
let skipped = false;
let watched = false;
let hidden = false;
try {
  hidden = localStorage.getItem('guide') === 'off';
} catch {}
const sample = () => state.promises.find((p) => p.state === 'open' && /goa/i.test(p.what));

function guide() {
  $('guide').hidden = state.real || hidden;
  $('showguide').hidden = state.real || !hidden;
  if (state.real || hidden) return;
  const p = sample();
  const steps = [
    {
      done: !!p,
      text: `Make a promise: \u201c${SAMPLE}\u201d`,
      go: 'Try this promise',
      act: async (b) => {
        if (await run(b, 'tell', { text: SAMPLE, me: $('me').value })) {
          open = sample()?.id ?? open;
          sweater.light(open);
          paint();
        }
      },
    },
    {
      done: !!p?.draft,
      text: 'Let me do the work, using the sample hotel booking and train tickets.',
      go: p && state.working[p.id] ? 'Working…' : 'Do it for me',
      off: !p || !!state.working[p.id],
      act: async (b) => {
        const x = sample();
        await doWork(b, x);
        document.getElementById(`p-${x.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      },
    },
    {
      done: skipped,
      text: 'Now ignore your promises. Skip a day and watch a row unravel.',
      go: 'Skip a day',
      act: async (b) => {
        if (await run(b, 'skip', {})) {
          skipped = true;
          paint();
          $('sweater').scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      },
    },
  ];
  if (state.tour) {
    steps.push({
      done: watched,
      text: 'See a replay of a real run on the owner\u2019s sweater.',
      go: 'Watch it work',
      act: () => {
        watched = true;
        paint();
        $('watch').click();
      },
    });
  }
  $('guide')
    .querySelector('ol')
    .replaceChildren(
      ...steps.map((s) => {
        const li = el('li', s.done ? 'done' : '');
        li.append(el('span', '', s.text));
        if (s.done) li.append(el('b', '', 'Done'));
        else {
          const b = button(s.go, s.act);
          b.disabled = !!s.off;
          li.append(b);
        }
        return li;
      }),
    );
}

$('hideguide').onclick = () => {
  hidden = true;
  try {
    localStorage.setItem('guide', 'off');
  } catch {}
  guide();
};
$('showguide').onclick = () => {
  hidden = false;
  try {
    localStorage.removeItem('guide');
  } catch {}
  guide();
};

let playing = null;
$('speak').onclick = async () => {
  playing?.pause();
  speechSynthesis?.cancel();
  if (state.connectors.deepgram) {
    try {
      const r = await fetch('/api/say');
      if (r.ok) {
        playing = new Audio(URL.createObjectURL(await r.blob()));
        await playing.play();
        return;
      }
    } catch {}
  }
  const u = new SpeechSynthesisUtterance(state.say);
  u.pitch = 0.5;
  u.rate = 0.95;
  speechSynthesis.speak(u);
};
let rec = null;
$('mic').onclick = async () => {
  if (rec) {
    rec.stop();
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    $('error').textContent = 'Your browser would not let me use the microphone.';
    return;
  }
  const bits = [];
  rec = new MediaRecorder(stream);
  rec.ondataavailable = (e) => bits.push(e.data);
  const stop = setTimeout(() => rec?.stop(), 60_000);
  rec.onstop = async () => {
    clearTimeout(stop);
    stream.getTracks().forEach((t) => t.stop());
    const type = rec.mimeType.split(';')[0] || 'audio/webm';
    rec = null;
    $('mic').textContent = 'Listening back…';
    $('mic').setAttribute('aria-pressed', 'false');
    try {
      $('text').value = (await api('voice', new Blob(bits, { type }), true)).text;
      $('tell').requestSubmit();
    } catch (e) {
      $('error').textContent = e.message;
    }
    $('mic').textContent = 'Say it';
  };
  rec.start();
  $('mic').textContent = 'Stop';
  $('mic').setAttribute('aria-pressed', 'true');
};
const refresh = () => {
  if (!busy && moving === null && !document.hidden) {
    api('state')
      .then(take)
      .catch(() => {});
  }
};
setInterval(refresh, 300_000);
document.addEventListener('visibilitychange', refresh);
api('state')
  .then(take)
  .catch((e) => {
    $('error').textContent = e.message;
  });
