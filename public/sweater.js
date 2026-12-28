// Draws the sweater. Each promise is one band, 84 stitches by 11, with its
// label knitted in. Overdue bands lose stitches from the right, letter by letter.
const W = 84, BAND = 11, SLEEVE = 22, SX = 6.4, SY = 6.1, HOUR = 3_600_000;
// Clashing on purpose. [band, lettering]
export const COLORS = [['#d3122b', '#ffe45c'], ['#0b7a3e', '#ff9fd0'], ['#e0218a', '#c9f24b'], ['#f2b705', '#b3131f'], ['#0c8f9c', '#ffd9a0'],
  ['#7a2fb8', '#ffcf33'], ['#f26a1b', '#134e8e'], ['#8a5a1f', '#8ff0d2'], ['#1f4fc4', '#ff8a5c'], ['#97b81e', '#8a0f5c']];
const FILLER = [['#0b7a3e', '#fdf3dc'], ['#d3122b', '#fdf3dc']];

const FONT = {};
'0:3E5149453E 1:00427F4000 2:4261514946 3:2141454B31 4:1814127F10 5:2745454539 6:3C4A494930 7:0171090503 8:3649494936 9:064949291E A:7E1111117E B:7F49494936 C:3E41414122 D:7F4141221C E:7F49494941 F:7F09090901 G:3E4149497A H:7F0808087F I:00417F4100 J:2040413F01 K:7F08142241 L:7F40404040 M:7F020C027F N:7F0408107F O:3E4141413E P:7F09090906 Q:3E4151215E R:7F09192946 S:4649494931 T:01017F0101 U:3F4040403F V:1F2040201F W:3F4038403F X:6314081463 Y:0708700807 Z:6151494543'
  .split(' ').forEach((g) => { FONT[g[0]] = g.slice(2).match(/../g).map((h) => parseInt(h, 16)); });
const MOTIF = {
  tree: '....#....|...###...|..#####..|...###...|..#####..|.#######.|....#....', gift: '.##...##.|..#####..|#########|####.####|#########|####.####|####.####',
  snowman: '...###...|..#.#.#..|...###...|..#####..|.###.###.|.#######.|..#####..', mug: '..#..#...|...#..#..|.######..|.######.#|.######.#|.########|..####...',
  phone: '..#####..|..#...#..|..#...#..|..#...#..|..#...#..|..##.##..|..#####..', coin: '..#####..|.##.#.##.|.#.###.#.|.#.#...#.|.#.###.#.|.##.#.##.|..#####..',
  heart: '.##...##.|####.####|#########|.#######.|..#####..|...###...|....#....', star: '....#....|.#..#..#.|..#.#.#..|####.####|..#.#.#..|.#..#..#.|....#....',
  cat: '.#.....#.|.##...##.|.#######.|.#.###.#.|.#######.|..##.##..|...###...', laptop: '.#######.|.#.....#.|.#.#.#.#.|.#.....#.|.#######.|#########|.........',
  candy: '...###...|..#...#..|..#...#..|......#..|......#..|......#..|......#..' };

function bandGrid(p) {
  const g = Array.from({ length: BAND }, () => new Uint8Array(W));
  if (!p) { // plain fair-isle filler
    for (let x = 0; x < W; x++) { for (const y of [1, 9]) g[y][x] = x % 4 < 2; for (let y = 3; y < 8; y++) g[y][x] = (Math.abs(((x + 5) % 10) - 5) + Math.abs(y - 5)) % 5 === 2; }
    return g;
  }
  for (let x = 0; x < W; x += 2) g[0][x] = g[10][x + 1] = 1;
  const put = (art, at) => art.split('|').forEach((row, y) => [...row].forEach((c, x) => { if (c === '#') g[y + 2][x + at] = 1; }));
  put(MOTIF[p.motif] || MOTIF.star, 2); put(MOTIF[p.motif] || MOTIF.star, W - 11);
  const s = p.knit.slice(0, 10); let x = Math.round((W - s.length * 6 + 1) / 2);
  for (const ch of s) { (FONT[ch] || []).forEach((col, i) => { for (let y = 0; y < 7; y++) if (col >> y & 1) g[y + 2][x + i] = 1; }); x += 6; }
  return g;
}

// 0 = whole, 1 = gone. Frays a little on the last day, then goes over three days.
export function frayed(p, now) {
  if (p.state === 'kept') return 0;
  if (p.state === 'dropped') return 1;
  const h = (now - p.due) / HOUR;
  return h < -24 ? 0 : h < 0 ? .1 * (1 + h / 24) : Math.min(1, .1 + .9 * h / 72);
}

const sprites = new Map();
const hash = (a, b) => { const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5; return n - Math.floor(n); };
function shade(hex, k) { return `rgb(${[1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).join(' ')})`; }
function stitch(hex, v) {
  const key = hex + v; let c = sprites.get(key);
  if (c) return c;
  c = document.createElement('canvas'); c.width = Math.ceil(SX * 2) + 4; c.height = Math.ceil(SY * 2) + 8;
  const g = c.getContext('2d'); g.scale(2, 2); g.translate(1, 1); g.lineCap = 'round';
  const leg = (x0, x1, col, w, dy = 0) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x0, .6 + dy); g.lineTo(x1, SY + .6 + dy); g.stroke(); };
  const k = .92 + v * .08;
  leg(1.1, SX / 2 - .1, shade(hex, k * .55), 3.3, .5); leg(SX - 1.1, SX / 2 + .1, shade(hex, k * .5), 3.3, .5);
  leg(1.1, SX / 2 - .3, shade(hex, k), 2.5); leg(SX - 1.1, SX / 2 + .3, shade(hex, k * .88), 2.5);
  leg(1, SX / 2 - .7, shade(hex, k * 1.25), .7);
  sprites.set(key, c); return c;
}

// Sounds, made on the spot with Web Audio. A wobbly, detuned Jingle Bells
// (1857, public domain) that sags when a band unravels, and a kazoo fanfare
// when one is kept. Silent until the first click, as browsers require.
let ac = null, muted = false;
try { muted = localStorage.getItem('loose-ends-quiet') === '1'; } catch { /* storage can be off */ }
const wake = () => { try { ac ??= new AudioContext(); if (ac.state === 'suspended') ac.resume(); } catch { /* no audio */ } };
addEventListener('pointerdown', wake, { once: false, passive: true });
function note(f, at, len, { type = 'sawtooth', bend = 1, vol = .07, wob = 0 } = {}) {
  const o = ac.createOscillator(), g = ac.createGain(), lp = ac.createBiquadFilter(), t = ac.currentTime + at;
  o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * bend, t + len);
  if (wob) { const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 6; lg.gain.value = f * wob; l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + len); }
  lp.type = 'lowpass'; lp.frequency.value = 1400;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .02); g.gain.exponentialRampToValueAtTime(.0008, t + len);
  o.connect(lp).connect(g).connect(ac.destination); o.start(t); o.stop(t + len + .05);
}
export const sound = {
  get muted() { return muted; },
  toggle() { muted = !muted; try { localStorage.setItem('loose-ends-quiet', muted ? '1' : '0'); } catch { /* fine */ } if (!muted) { wake(); this.play('happy'); } return muted; },
  play(kind) {
    if (muted || !ac || ac.state !== 'running') return;
    if (kind === 'sad') { // E E E, E E E, E G C D E, each a little flatter and slower
      const tune = [330, 330, 330, 0, 330, 330, 330, 0, 330, 392, 262, 294, 330];
      let at = 0; tune.forEach((f, i) => { const sag = 1 - i * .012, len = .16 + i * .018; if (f) note(f * sag, at, len, { bend: .97, wob: .02 }); at += len; });
      note(330 * .85, at, 1.1, { bend: .5, wob: .04, vol: .08 }); // the last note slides away
    } else if (kind === 'happy') {
      [523, 659, 784, 1047].forEach((f, i) => note(f, i * .08, .22, { type: 'square', vol: .045, wob: .015 }));
      note(1568, .34, .5, { type: 'triangle', vol: .05 });
    } else if (kind === 'knit') note(880, 0, .07, { type: 'triangle', vol: .03 });
  },
};

export function mount(canvas, onPick) {
  const ctx = canvas.getContext('2d'), calm = matchMedia('(prefers-reduced-motion: reduce)');
  let bands = [], now = 0, shown = new Map(), knitted = new Map(), body = null, bodyKey = '', yarns = new Map(), lit = null, view = null, mouse = [0, 0], blink = 0;
  // Ugliness: stitches that fall off and pile up, moths, a wince, confetti.
  let bits = [], wince = 0, was = new Map();
  const rows = () => Math.max(5, bands.length) * BAND;

  function set(promises, t, instant) {
    now = t;
    bands = promises.filter((p) => p.state !== 'dropped' || t - p.closed < 48 * HOUR).slice(-8);
    for (const p of bands) if (!shown.has(p.id)) { shown.set(p.id, instant ? frayed(p, now) : 0); knitted.set(p.id, instant ? 1 : 0); if (!instant) sound.play('knit'); }
    // What changed since last time decides the noise it makes.
    let sad = false, happy = false;
    for (const p of promises) {
      const before = was.get(p.id), f = frayed(p, now);
      if (before && !instant) {
        if (p.state === 'kept' && before.state !== 'kept') { happy = true; confetti(p); }
        else if (f > before.f + .04) sad = true;
      }
      was.set(p.id, { state: p.state, f });
    }
    if (sad) { wince = performance.now(); sound.play('sad'); } else if (happy) sound.play('happy');
    for (const id of [...yarns.keys()]) if (!bands.some((p) => p.id === id)) yarns.delete(id);
    bodyKey = '';
    canvas.setAttribute('aria-label', `A knitted sweater. ${bands.map((p) => `${p.knit}: ${p.state === 'kept' ? 'kept, lit up' : frayed(p, now) > .1 ? 'unravelling' : 'intact'}`).join('. ')}`);
  }

  const holes = (p) => Math.floor((shown.get(p.id) ?? 0) * W * BAND);
  function drawBand(g, i, rowTop) {
    const p = bands[i], grid = bandGrid(p), [bg, fg] = p ? COLORS[p.color % COLORS.length] : FILLER[i % 2];
    const gone = p ? holes(p) : 0, made = p ? Math.floor((knitted.get(p.id) ?? 1) * W) : W;
    if (gone || made < W) { // bare ladders where stitches were
      g.strokeStyle = shade(bg, .75); g.lineWidth = .8;
      const from = Math.min(made, W - Math.ceil(gone / BAND));
      for (let y = 0; y < BAND; y++) { g.beginPath(); for (let x = from; x <= W; x++) g.lineTo(x * SX, (rowTop + y + .5) * SY + (x % 2 ? 1.1 : -1.1)); g.stroke(); }
    }
    for (let x = 0; x < Math.min(W, made); x++) for (let y = 0; y < BAND; y++) {
      const col = W - 1 - x, order = col * BAND + (col % 2 ? y : BAND - 1 - y);
      if (order < gone) continue;
      g.drawImage(stitch(grid[y][x] ? fg : bg, Math.floor(hash(x, y + rowTop) * 3)), x * SX - 1, (rowTop + y) * SY - 1, Math.ceil(SX * 2) / 2 + 2, Math.ceil(SY * 2) / 2 + 4);
    }
    if (p?.moves) for (let m = 0; m < Math.min(3, p.moves); m++) { // darning patches
      const px = (6 + m * 5) * SX, py = (rowTop + 6.5) * SY; g.save(); g.translate(px, py); g.rotate(-.12 + m * .2);
      g.fillStyle = '#c98a4b'; g.fillRect(-13, -13, 27, 27); g.strokeStyle = 'rgb(90 40 10 / .35)'; g.lineWidth = 1;
      for (let k = -10; k < 14; k += 5) { g.beginPath(); g.moveTo(k, -13); g.lineTo(k, 14); g.moveTo(-13, k); g.lineTo(14, k); g.stroke(); }
      g.strokeStyle = '#fff6df'; g.lineWidth = 1.8; g.setLineDash([4, 3]); g.strokeRect(-11, -11, 23, 23); g.restore();
    }
  }
  function ribs(g, top, n, w, a, b) { for (let y = 0; y < n; y++) for (let x = 0; x < w; x++) g.drawImage(stitch(x % 4 < 2 ? a : b, 1), x * SX - 1, (top + y) * SY - 1, 9, 11); }

  function redraw() {
    const R = rows(), w = W * SX, h = (R + 10) * SY, sl = Math.min(R, 62);
    body ??= {};
    const make = (cw, ch) => { const c = document.createElement('canvas'); c.width = cw * 2; c.height = ch * 2; const g = c.getContext('2d'); g.scale(2, 2); return [c, g]; };
    let g;
    [body.main, g] = make(w + 4, h + 6); body.w = w; body.h = h;
    ribs(g, 0, 5, W, '#f2b705', '#e0218a');
    for (let i = 0; i < R / BAND; i++) drawBand(g, i, 5 + i * BAND);
    ribs(g, 5 + R, 5, W, '#e0218a', '#f2b705');
    // Cut the neckline and slope the shoulders.
    g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.ellipse(w / 2, -4, 74, 40, 0, 0, 7); g.fill();
    for (const s of [0, 1]) { g.beginPath(); const X = (v) => s ? w + 4 - v : v; g.moveTo(X(0), 0); g.lineTo(X(w / 2 - 74), 0); g.lineTo(X(0), 24); g.fill(); }
    g.globalCompositeOperation = 'source-over';
    [body.sleeve, g] = make(SLEEVE * SX + 4, (sl + 7) * SY + 6);
    for (let y = 0; y < sl; y++) {
      const i = Math.floor(y / BAND), p = bands[i], [bg, fg] = p ? COLORS[p.color % COLORS.length] : FILLER[i % 2], inset = Math.floor(y / sl * 4);
      for (let x = inset; x < SLEEVE - inset; x++) {
        const yy = y % BAND, dot = yy === 0 || yy === 10 ? (x + yy) % 2 : (Math.abs((x % 11) - 5) + Math.abs(yy - 5)) % 5 === 2;
        g.drawImage(stitch(dot ? fg : bg, Math.floor(hash(x, y) * 3)), x * SX - 1, y * SY - 1, 9, 11);
      }
    }
    g.save(); g.translate(4 * SX, 0); ribs(g, sl, 6, SLEEVE - 8, '#e0218a', '#f2b705'); g.restore();
    body.sh = (sl + 7) * SY;
  }

  // Christmas, laid on thick. Snow positions come from hash() so nothing is stored.
  const disc = (x, y, r, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };
  function pine(x, y, size, t, k) {
    ctx.fillStyle = '#5a3418'; ctx.fillRect(x - size * .07, y - size * .12, size * .14, size * .14);
    for (let i = 0; i < 3; i++) {
      const base = y - size * .1 - i * size * .24, half = size * (.36 - i * .08), top = base - size * .42;
      ctx.fillStyle = ['#0b5a30', '#0d6b39', '#0f7a42'][i]; ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x + half, base); ctx.lineTo(x - half, base); ctx.fill();
      for (let n = 0; n < 4 - i; n++) { const on = calm.matches || Math.sin(t / 420 + n * 2 + i + k) > -.3; disc(x + (n - (3 - i) / 2) * half * .5, base - size * .06 - (n % 2) * size * .05, 3, on ? ['#ff3b3b', '#ffe45c', '#4ac6ff', '#ff6ad5'][(n + i + k) % 4] : '#3b4a3f'); }
    }
    ctx.fillStyle = '#ffe45c'; ctx.beginPath(); for (let n = 0; n < 10; n++) { const a = -Math.PI / 2 + n * Math.PI / 5, r = size * (n % 2 ? .035 : .085); ctx.lineTo(x + Math.cos(a) * r, y - size + Math.sin(a) * r); } ctx.fill();
  }
  function backdrop(w, h, t) {
    const g = ctx.createRadialGradient(w / 2, h * .45, 30, w / 2, h * .5, Math.max(w, h) * .75);
    g.addColorStop(0, '#2f5aa8'); g.addColorStop(.5, '#1b2a6b'); g.addColorStop(1, '#0b0f33'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    for (let k = 0; k < 60; k++) { ctx.globalAlpha = calm.matches ? .6 : .35 + .45 * Math.abs(Math.sin(t / 900 + k)); disc(hash(k, 1) * w, hash(1, k) * h * .6, 1 + hash(k, k), '#fff'); }
    ctx.globalAlpha = 1;
    const floor = h - Math.min(110, h * .14);
    ctx.fillStyle = '#dfeaff'; ctx.beginPath(); ctx.moveTo(0, h); ctx.lineTo(0, floor + 18);
    ctx.quadraticCurveTo(w * .25, floor - 28, w * .52, floor + 14); ctx.quadraticCurveTo(w * .8, floor + 44, w, floor - 8); ctx.lineTo(w, h); ctx.fill();
    const size = Math.max(70, Math.min(170, w * .2));
    pine(size * .42, floor + 30, size, t, 0); pine(w - size * .38, floor + 26, size * .85, t, 3);
    if (w > 620) pine(size * 1.05, floor + 16, size * .55, t, 1);
  }
  function garland(w, t) { // lights strung along the top
    const n = Math.max(3, Math.round(w / 190)), span = w / n;
    ctx.strokeStyle = '#123d22'; ctx.lineWidth = 2;
    for (let i = 0; i < n; i++) {
      ctx.beginPath(); ctx.moveTo(i * span, 2); ctx.quadraticCurveTo((i + .5) * span, 26, (i + 1) * span, 2); ctx.stroke();
      for (let k = 1; k < 6; k++) { const u = k / 6; bulb((i + u) * span, 2 + 48 * u * (1 - u) + 5, k + i * 5, t); }
    }
  }
  function snowfall(w, h, t) {
    const at = calm.matches ? 0 : t / 1000;
    for (let k = 0; k < Math.min(130, w / 6); k++) {
      const r = 1.2 + hash(k, 3) * 2.4, y = (hash(3, k) * h + at * (14 + r * 9)) % h, x = (hash(k, 7) * w + Math.sin(at * .8 + k) * 14 + w) % w;
      ctx.globalAlpha = .45 + hash(7, k) * .5; disc(x, y, r, '#fff');
    }
    ctx.globalAlpha = 1;
  }
  function santaHat(x, y, t) {
    const sway = calm.matches ? 0 : Math.sin(t / 700) * 6;
    ctx.fillStyle = '#d3122b'; ctx.strokeStyle = '#7d0a18'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x - 50, y); ctx.bezierCurveTo(x - 34, y - 56, x + 26, y - 74, x + 76 + sway, y - 20); ctx.quadraticCurveTo(x + 46, y - 36, x + 50, y); ctx.closePath(); ctx.fill(); ctx.stroke();
    for (let k = 0; k <= 10; k++) disc(x - 52 + k * 10.4, y + Math.sin(k * 2.3) * 1.5, 9, k % 2 ? '#fff' : '#eef3ff');
    pom(x + 77 + sway, y - 17, 14, '#f4f7ff', 41);
  }
  function holly(x, y) {
    for (const s of [-1, 1]) {
      ctx.save(); ctx.translate(x, y); ctx.scale(s, 1); ctx.rotate(-.25);
      ctx.fillStyle = '#128a46'; ctx.strokeStyle = '#06471f'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, 0);
      for (const [cx, cy, px, py] of [[8, -3, 10, -12], [16, -6, 22, -10], [26, -8, 34, -14], [31, -4, 36, 0], [31, 3, 30, 11], [23, 5, 19, 10], [13, 6, 10, 10], [7, 4, 0, 0]]) ctx.quadraticCurveTo(cx, cy, px, py);
      ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(3, 0); ctx.lineTo(29, -3); ctx.stroke(); ctx.restore();
    }
    for (const [dx, dy] of [[-6, 2], [6, 3], [0, -6]]) { disc(x + dx, y + dy, 6, '#d3122b'); disc(x + dx - 2, y + dy - 2, 1.6, '#fff'); }
  }

  function yarn(p, i, floor) {
    const gone = holes(p); if (!gone) { yarns.delete(p.id); return; }
    const col = Math.floor(gone / BAND), ax = (W - col) * SX, ay = (5 + i * BAND + BAND / 2) * SY;
    let y = yarns.get(p.id);
    if (!y) { y = Array.from({ length: 26 }, (_, k) => ({ x: ax + k, y: ay + k * 2, px: ax + k, py: ay + k * 2 })); yarns.set(p.id, y); }
    const seg = 4 + 22 * (gone / (W * BAND)), t = performance.now() / 900;
    for (let k = 1; k < y.length; k++) { const q = y[k], vx = (q.x - q.px) * .96, vy = (q.y - q.py) * .96; q.px = q.x; q.py = q.y; q.x += vx + Math.sin(t + k * .3 + i) * .05; q.y += vy + .5; if (q.y > floor) { q.y = floor + Math.sin(k * 1.7) * 3; q.x += Math.cos(k * 2.1) * 1.2; } }
    for (let n = 0; n < 6; n++) { y[0].x = ax; y[0].y = ay; for (let k = 1; k < y.length; k++) { const a = y[k - 1], b = y[k], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, f = (d - seg) / d / (k === 1 ? 1 : 2); if (d > seg) { b.x -= dx * f; b.y -= dy * f; if (k > 1) { a.x += dx * f; a.y += dy * f; } } } }
    const c = COLORS[p.color % COLORS.length][0];
    for (const [lw, s, o] of [[5, shade(c, .45), 1.2], [3.6, c, 0], [1, shade(c, 1.35), -.8]]) {
      ctx.strokeStyle = s; ctx.lineWidth = lw; ctx.lineJoin = ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(y[0].x, y[0].y + o);
      for (let k = 1; k < y.length - 1; k++) ctx.quadraticCurveTo(y[k].x, y[k].y + o, (y[k].x + y[k + 1].x) / 2, (y[k].y + y[k + 1].y) / 2 + o); ctx.stroke();
    }
  }
  const bulb = (x, y, k, t) => { const on = calm.matches || Math.sin(t / 260 + k * 2.1) > -.2, c = ['#ff3b3b', '#ffe45c', '#46ff7a', '#4ac6ff', '#ff6ad5'][k % 5];
    if (on) { const g = ctx.createRadialGradient(x, y, 1, x, y, 13); g.addColorStop(0, c); g.addColorStop(1, 'transparent'); ctx.globalAlpha = .7; ctx.fillStyle = g; ctx.fillRect(x - 13, y - 13, 26, 26); ctx.globalAlpha = 1; }
    ctx.fillStyle = on ? c : shade(c, .4); ctx.beginPath(); ctx.ellipse(x, y, 3.4, 4.6, 0, 0, 7); ctx.fill(); if (on) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x - 1, y - 1.5, 1.1, 0, 7); ctx.fill(); } };
  function pom(x, y, r, c, s) { for (let k = 0; k < 70; k++) { const a = hash(k, s) * 6.3, d = Math.sqrt(hash(s, k)) * r; ctx.strokeStyle = shade(c, .6 + hash(k, k) * .6); ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * d * .4, y + Math.sin(a) * d * .4); ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); ctx.stroke(); } }

  function frame(t) {
    requestAnimationFrame(frame);
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    let busy = !bodyKey;
    for (const p of bands) {
      const goal = frayed(p, now), at = shown.get(p.id), k = knitted.get(p.id);
      if (Math.abs(goal - at) > .001) {
        const next = calm.matches ? goal : Math.abs(goal - at) < .008 ? goal : at + Math.sign(goal - at) * Math.max(.007, Math.abs(goal - at) * .05);
        if (next > at && !calm.matches && body) drop(p, bands.indexOf(p), Math.min(6, Math.ceil((next - at) * W * BAND / 3)));
        shown.set(p.id, next); busy = true;
      }
      if (k < 1) { knitted.set(p.id, calm.matches ? 1 : Math.min(1, k + .014)); busy = true; }
    }
    if (busy) { redraw(); bodyKey = 'ok'; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); backdrop(w, h, t); garland(w, t);
    const shake = calm.matches ? 0 : Math.max(0, 1 - (t - wince) / 900);
    const small = w < 620, padT = small ? 150 : 128, padB = small ? 66 : 78, armW = 168;
    const s = Math.min((w - 20) / (body.w + armW * 2), (h - padT - padB) / (body.h + 102)), ox = (w - body.w * s) / 2, oy = padT + 84 * s + Math.max(0, (h - padT - padB - (body.h + 102) * s) / 2);
    view = { s, ox, oy };
    ctx.translate(ox + Math.sin(t / 28) * 7 * shake, oy); ctx.rotate(Math.sin(t / 45) * .012 * shake); ctx.scale(s, s);
    ctx.fillStyle = 'rgb(8 3 30 / .45)'; ctx.beginPath(); ctx.ellipse(body.w / 2, body.h + 20, body.w * .62, 15, 0, 0, 7); ctx.fill();
    const breathe = calm.matches ? 0 : Math.sin(t / 1400) * .012;
    for (const side of [-1, 1]) { ctx.save(); ctx.translate(side < 0 ? 20 : body.w - 20, 22); ctx.scale(side, 1); ctx.rotate(-.27 - breathe); ctx.drawImage(body.sleeve, -10, -4, SLEEVE * SX + 4, body.sh); pom(SLEEVE * SX / 2 - 10, body.sh + 3, 15, '#2ff3e0', side + 5); ctx.restore(); }
    ctx.fillStyle = '#4b0f3f'; ctx.beginPath(); ctx.ellipse(body.w / 2, 4, 76, 36, 0, 0, 7); ctx.fill(); // inside of the collar
    // Two googly eyes peer out of the neck.
    const mx = (mouse[0] - ox) / s - body.w / 2, my = (mouse[1] - oy) / s, shut = !calm.matches && (t % 4700) < 130;
    for (const e of [-1, 1]) { const ex = body.w / 2 + e * 27, ey = -8 + (e > 0 ? 3 : 0), a = Math.atan2(my - ey, mx - e * 27), r = e > 0 ? 27 : 24;
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#2a1633'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.ellipse(ex, ey, r, shut ? 2 : r, 0, 0, 7); ctx.fill(); ctx.stroke();
      if (!shut) { ctx.fillStyle = '#1a0d20'; ctx.beginPath(); ctx.arc(ex + Math.cos(a) * 10, ey + Math.sin(a) * 10, 11.5, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(ex + Math.cos(a) * 10 - 4, ey + Math.sin(a) * 10 - 4, 3.2, 0, 7); ctx.fill(); } }
    ctx.drawImage(body.main, 0, 0, body.w + 4, body.h + 6);
    santaHat(body.w / 2, -30, t); holly(body.w / 2, 46);
    for (let k = 0; k <= 16; k++) { const a = Math.PI * k / 16; bulb(body.w / 2 + Math.cos(a) * 86, -2 + Math.sin(a) * 47, k, t); }
    for (let k = 0; k < 9; k++) pom(20 + k * (body.w - 40) / 8, body.h + 5, 13, ['#e0218a', '#46d36a', '#ffe45c'][k % 3], k);
    bands.forEach((p, i) => {
      const y = (5 + i * BAND) * SY;
      if (p.state === 'kept') for (let k = 0; k < 14; k++) for (const e of [0, 1]) bulb(18 + k * (body.w - 36) / 13, y + (e ? BAND * SY - 2 : 2), k + e * 2 + i, t);
      if (p.id === lit) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.setLineDash([9, 6]); ctx.strokeRect(-3, y - 1, body.w + 7, BAND * SY + 2); ctx.setLineDash([]); }
    });
    bands.forEach((p, i) => yarn(p, i, body.h + 24));
    fall(body.h + 24);
    bands.forEach((p, i) => { if (p.state === 'open' && frayed(p, now) > .3) moth(p, i, t); });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); snowfall(w, h, t);
  }

  // A stitch that came loose falls, bounces once and lies on the floor.
  function drop(p, i, n) {
    const col = Math.floor(holes(p) / BAND), [bg, fg] = COLORS[p.color % COLORS.length];
    for (let k = 0; k < n; k++) bits.push({ x: (W - col) * SX + (Math.random() - .5) * 8, y: (5 + i * BAND + Math.random() * BAND) * SY, vx: (Math.random() - .3) * 2.2, vy: -Math.random() * 2, c: Math.random() < .25 ? fg : bg, r: Math.random() * 6, vr: (Math.random() - .5) * .3, rest: 0 });
    if (bits.length > 260) bits.splice(0, bits.length - 260);
  }
  function confetti(p) {
    const i = bands.indexOf(p); if (i < 0 || calm.matches) return;
    const cols = ['#ff3b3b', '#ffe45c', '#46ff7a', '#4ac6ff', '#ff6ad5', '#fff'];
    for (let k = 0; k < 70; k++) bits.push({ x: Math.random() * W * SX, y: (5 + i * BAND + BAND / 2) * SY, vx: (Math.random() - .5) * 6, vy: -3 - Math.random() * 5, c: cols[k % cols.length], r: Math.random() * 6, vr: (Math.random() - .5) * .5, rest: 0, paper: true });
  }
  function fall(floor) {
    for (const b of bits) {
      if (b.rest > 0) { b.rest++; continue; }
      b.vy += b.paper ? .12 : .35; b.vx *= b.paper ? .97 : .99; b.x += b.vx + (b.paper ? Math.sin(b.y / 9) * .6 : 0); b.y += b.vy; b.r += b.vr;
      if (b.y > floor - 2) { b.y = floor - 2 - Math.random() * 3; if (Math.abs(b.vy) > 3 && !b.bounced) { b.vy *= -.35; b.bounced = true; } else b.rest = 1; }
    }
    bits = bits.filter((b) => !b.paper || b.rest < 200);
    for (const b of bits) {
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.r); ctx.globalAlpha = b.paper && b.rest ? Math.max(0, 1 - b.rest / 200) : 1;
      if (b.paper) { ctx.fillStyle = b.c; ctx.fillRect(-3, -1.5, 6, 3); }
      else { ctx.strokeStyle = shade(b.c, .55); ctx.lineWidth = 3.4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-2.5, -3); ctx.lineTo(0, 3); ctx.lineTo(2.5, -3); ctx.stroke();
        ctx.strokeStyle = b.c; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(-2.5, -3); ctx.lineTo(0, 3); ctx.lineTo(2.5, -3); ctx.stroke(); }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  // A moth that has found a late band and is eating it.
  function moth(p, i, t) {
    const col = Math.floor(holes(p) / BAND), k = p.color + i, hx = (W - col) * SX, hy = (5 + i * BAND + BAND / 2) * SY;
    const x = hx + Math.sin(t / 470 + k) * 34 + Math.sin(t / 130 + k) * 4, y = hy + Math.cos(t / 360 + k * 2) * 18, flap = calm.matches ? 1 : .25 + Math.abs(Math.sin(t / 45 + k));
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(t / 300 + k) * .4); ctx.scale(1.7, 1.7);
    for (const side of [-1, 1]) { ctx.save(); ctx.scale(side, flap); ctx.fillStyle = '#b9a588'; ctx.strokeStyle = '#5c4a35'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(8, -3, 9, 6, -.5, 0, 7); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.ellipse(6, 5, 6, 4, .5, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#5c4a35'; ctx.beginPath(); ctx.arc(9, -3, 1.6, 0, 7); ctx.fill(); ctx.restore(); }
    ctx.fillStyle = '#4a3a29'; ctx.beginPath(); ctx.ellipse(0, 1, 2.6, 8, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#4a3a29'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-1, -6); ctx.quadraticCurveTo(-5, -12, -8, -11); ctx.moveTo(1, -6); ctx.quadraticCurveTo(5, -12, 8, -11); ctx.stroke();
    ctx.restore();
  }
  const at = (e) => { const r = canvas.getBoundingClientRect(), y = ((e.clientY - r.top - view.oy) / view.s) / SY - 5, x = (e.clientX - r.left - view.ox) / view.s; return x > 0 && x < body.w ? bands[Math.floor(y / BAND)] : null; };
  addEventListener('pointermove', (e) => { const r = canvas.getBoundingClientRect(); mouse = [e.clientX - r.left, e.clientY - r.top]; });
  canvas.addEventListener('click', (e) => { const p = view && at(e); if (p) onPick(p.id); });
  requestAnimationFrame(frame);
  return { set, light: (id) => { lit = id; } };
}
