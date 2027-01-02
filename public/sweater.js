const W = 84;
const BAND = 11;
const SLEEVE = 22;
const SX = 6.4;
const SY = 6.1;
const HOUR = 3_600_000;
export const COLORS = [
  ['#d3122b', '#ffe45c'],
  ['#0b7a3e', '#ff9fd0'],
  ['#e0218a', '#c9f24b'],
  ['#f2b705', '#b3131f'],
  ['#0c8f9c', '#ffd9a0'],
  ['#7a2fb8', '#ffcf33'],
  ['#f26a1b', '#134e8e'],
  ['#8a5a1f', '#8ff0d2'],
  ['#1f4fc4', '#ff8a5c'],
  ['#97b81e', '#8a0f5c'],
];
const FILLER = [
  ['#0b7a3e', '#fdf3dc'],
  ['#d3122b', '#fdf3dc'],
];

const FONT = {};
'0:3E5149453E 1:00427F4000 2:4261514946 3:2141454B31 4:1814127F10 5:2745454539 6:3C4A494930 7:0171090503 8:3649494936 9:064949291E A:7E1111117E B:7F49494936 C:3E41414122 D:7F4141221C E:7F49494941 F:7F09090901 G:3E4149497A H:7F0808087F I:00417F4100 J:2040413F01 K:7F08142241 L:7F40404040 M:7F020C027F N:7F0408107F O:3E4141413E P:7F09090906 Q:3E4151215E R:7F09192946 S:4649494931 T:01017F0101 U:3F4040403F V:1F2040201F W:3F4038403F X:6314081463 Y:0708700807 Z:6151494543'
  .split(' ')
  .forEach((g) => {
    FONT[g[0]] = g
      .slice(2)
      .match(/../g)
      .map((h) => parseInt(h, 16));
  });
const MOTIF = {
  tree: '....#....|...###...|..#####..|...###...|..#####..|.#######.|....#....',
  gift: '.##...##.|..#####..|#########|####.####|#########|####.####|####.####',
  snowman: '...###...|..#.#.#..|...###...|..#####..|.###.###.|.#######.|..#####..',
  mug: '..#..#...|...#..#..|.######..|.######.#|.######.#|.########|..####...',
  phone: '..#####..|..#...#..|..#...#..|..#...#..|..#...#..|..##.##..|..#####..',
  coin: '..#####..|.##.#.##.|.#.###.#.|.#.#...#.|.#.###.#.|.##.#.##.|..#####..',
  heart: '.##...##.|####.####|#########|.#######.|..#####..|...###...|....#....',
  star: '....#....|.#..#..#.|..#.#.#..|####.####|..#.#.#..|.#..#..#.|....#....',
  cat: '.#.....#.|.##...##.|.#######.|.#.###.#.|.#######.|..##.##..|...###...',
  laptop: '.#######.|.#.....#.|.#.#.#.#.|.#.....#.|.#######.|#########|.........',
  candy: '...###...|..#...#..|..#...#..|......#..|......#..|......#..|......#..',
};

function bandGrid(p) {
  const g = Array.from({ length: BAND }, () => new Uint8Array(W));
  if (!p) {
    for (let x = 0; x < W; x++) {
      for (const y of [1, 9]) g[y][x] = x % 4 < 2;
      for (let y = 3; y < 8; y++) g[y][x] = (Math.abs(((x + 5) % 10) - 5) + Math.abs(y - 5)) % 5 === 2;
    }
    return g;
  }
  for (let x = 0; x < W; x += 2) g[0][x] = g[10][x + 1] = 1;
  const put = (art, at) =>
    art.split('|').forEach((row, y) =>
      [...row].forEach((c, x) => {
        if (c === '#') g[y + 2][x + at] = 1;
      }),
    );
  put(MOTIF[p.motif] || MOTIF.star, 2);
  put(MOTIF[p.motif] || MOTIF.star, W - 11);
  const s = p.knit.slice(0, 10);
  let x = Math.round((W - s.length * 6 + 1) / 2);
  for (const ch of s) {
    (FONT[ch] || []).forEach((col, i) => {
      for (let y = 0; y < 7; y++) if ((col >> y) & 1) g[y + 2][x + i] = 1;
    });
    x += 6;
  }
  return g;
}

export function frayed(p, now) {
  if (p.state === 'kept') return 0;
  if (p.state === 'dropped') return 1;
  const h = (now - p.due) / HOUR;
  return h < -24 ? 0 : h < 0 ? 0.1 * (1 + h / 24) : Math.min(1, 0.1 + (0.9 * h) / 72);
}

const sprites = new Map();
const hash = (a, b) => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5;
  return n - Math.floor(n);
};

function shade(hex, k) {
  return `rgb(${[1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).join(' ')})`;
}

function stitch(hex, v) {
  const key = hex + v;
  let c = sprites.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = Math.ceil(SX * 2) + 4;
  c.height = Math.ceil(SY * 2) + 8;
  const g = c.getContext('2d');
  g.scale(2, 2);
  g.translate(1, 1);
  g.lineCap = 'round';
  const leg = (x0, x1, col, w, dy = 0) => {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x0, 0.6 + dy);
    g.lineTo(x1, SY + 0.6 + dy);
    g.stroke();
  };
  const k = 0.92 + v * 0.08;
  leg(1.1, SX / 2 - 0.1, shade(hex, k * 0.55), 3.3, 0.5);
  leg(SX - 1.1, SX / 2 + 0.1, shade(hex, k * 0.5), 3.3, 0.5);
  leg(1.1, SX / 2 - 0.3, shade(hex, k), 2.5);
  leg(SX - 1.1, SX / 2 + 0.3, shade(hex, k * 0.88), 2.5);
  leg(1, SX / 2 - 0.7, shade(hex, k * 1.25), 0.7);
  sprites.set(key, c);
  return c;
}

let ac = null;
let muted = false;
try {
  muted = localStorage.getItem('loose-ends-quiet') === '1';
} catch {}
const wake = () => {
  try {
    ac ??= new AudioContext();
    if (ac.state === 'suspended') ac.resume();
  } catch {}
};
addEventListener('pointerdown', wake, { once: false, passive: true });

function note(f, at, len, { type = 'sawtooth', bend = 1, vol = 0.07, wob = 0 } = {}) {
  const o = ac.createOscillator();
  const g = ac.createGain();
  const lp = ac.createBiquadFilter();
  const t = ac.currentTime + at;
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(f * bend, t + len);
  if (wob) {
    const l = ac.createOscillator();
    const lg = ac.createGain();
    l.frequency.value = 6;
    lg.gain.value = f * wob;
    l.connect(lg).connect(o.frequency);
    l.start(t);
    l.stop(t + len);
  }
  lp.type = 'lowpass';
  lp.frequency.value = 1400;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0008, t + len);
  o.connect(lp).connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + len + 0.05);
}

export const sound = {
  get muted() {
    return muted;
  },
  toggle() {
    muted = !muted;
    try {
      localStorage.setItem('loose-ends-quiet', muted ? '1' : '0');
    } catch {}
    if (!muted) {
      wake();
      this.play('happy');
    }
    return muted;
  },
  play(kind) {
    if (muted || !ac || ac.state !== 'running') return;
    if (kind === 'sad') {
      const tune = [330, 330, 330, 0, 330, 330, 330, 0, 330, 392, 262, 294, 330];
      let at = 0;
      tune.forEach((f, i) => {
        const sag = 1 - i * 0.012;
        const len = 0.16 + i * 0.018;
        if (f) note(f * sag, at, len, { bend: 0.97, wob: 0.02 });
        at += len;
      });
      note(330 * 0.85, at, 1.1, { bend: 0.5, wob: 0.04, vol: 0.08 });
    } else if (kind === 'happy') {
      [523, 659, 784, 1047].forEach((f, i) =>
        note(f, i * 0.08, 0.22, { type: 'square', vol: 0.045, wob: 0.015 }),
      );
      note(1568, 0.34, 0.5, { type: 'triangle', vol: 0.05 });
    } else if (kind === 'knit') note(880, 0, 0.07, { type: 'triangle', vol: 0.03 });
  },
};

export function mount(canvas, onPick) {
  const ctx = canvas.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let bands = [];
  let now = 0;
  let shown = new Map();
  let knitted = new Map();
  let body = null;
  let bodyKey = '';
  let yarns = new Map();
  let lit = null;
  let view = null;
  let mouse = [0, 0];
  let bits = [];
  let wince = 0;
  let was = new Map();
  const rows = () => Math.max(5, bands.length) * BAND;

  function set(promises, t, instant) {
    now = t;
    bands = promises.filter((p) => p.state !== 'dropped' || t - p.closed < 48 * HOUR).slice(-8);
    for (const p of bands) {
      if (!shown.has(p.id)) {
        shown.set(p.id, instant ? frayed(p, now) : 0);
        knitted.set(p.id, instant ? 1 : 0);
        if (!instant) sound.play('knit');
      }
    }
    let sad = false;
    let happy = false;
    for (const p of promises) {
      const before = was.get(p.id);
      const f = frayed(p, now);
      if (before && !instant) {
        if (p.state === 'kept' && before.state !== 'kept') {
          happy = true;
          confetti(p);
        } else if (f > before.f + 0.04) sad = true;
      }
      was.set(p.id, { state: p.state, f });
    }
    if (sad) {
      wince = performance.now();
      sound.play('sad');
    } else if (happy) sound.play('happy');
    for (const id of [...yarns.keys()]) if (!bands.some((p) => p.id === id)) yarns.delete(id);
    bodyKey = '';
    canvas.setAttribute(
      'aria-label',
      `A knitted sweater. ${bands.map((p) => `${p.knit}: ${p.state === 'kept' ? 'kept, lit up' : frayed(p, now) > 0.1 ? 'unravelling' : 'intact'}`).join('. ')}`,
    );
  }

  const holes = (p) => Math.floor((shown.get(p.id) ?? 0) * W * BAND);

  function drawBand(g, i, rowTop) {
    const p = bands[i];
    const grid = bandGrid(p);
    const [bg, fg] = p ? COLORS[p.color % COLORS.length] : FILLER[i % 2];
    const gone = p ? holes(p) : 0;
    const made = p ? Math.floor((knitted.get(p.id) ?? 1) * W) : W;
    if (gone || made < W) {
      g.strokeStyle = shade(bg, 0.75);
      g.lineWidth = 0.8;
      const from = Math.min(made, W - Math.ceil(gone / BAND));
      for (let y = 0; y < BAND; y++) {
        g.beginPath();
        for (let x = from; x <= W; x++) g.lineTo(x * SX, (rowTop + y + 0.5) * SY + (x % 2 ? 1.1 : -1.1));
        g.stroke();
      }
    }
    for (let x = 0; x < Math.min(W, made); x++) {
      for (let y = 0; y < BAND; y++) {
        const col = W - 1 - x;
        const order = col * BAND + (col % 2 ? y : BAND - 1 - y);
        if (order < gone) continue;
        g.drawImage(
          stitch(grid[y][x] ? fg : bg, Math.floor(hash(x, y + rowTop) * 3)),
          x * SX - 1,
          (rowTop + y) * SY - 1,
          Math.ceil(SX * 2) / 2 + 2,
          Math.ceil(SY * 2) / 2 + 4,
        );
      }
    }
    if (p?.moves) {
      for (let m = 0; m < Math.min(3, p.moves); m++) {
        const px = (6 + m * 5) * SX;
        const py = (rowTop + 6.5) * SY;
        g.save();
        g.translate(px, py);
        g.rotate(-0.12 + m * 0.2);
        g.fillStyle = '#c98a4b';
        g.fillRect(-13, -13, 27, 27);
        g.strokeStyle = 'rgb(90 40 10 / .35)';
        g.lineWidth = 1;
        for (let k = -10; k < 14; k += 5) {
          g.beginPath();
          g.moveTo(k, -13);
          g.lineTo(k, 14);
          g.moveTo(-13, k);
          g.lineTo(14, k);
          g.stroke();
        }
        g.strokeStyle = '#fff6df';
        g.lineWidth = 1.8;
        g.setLineDash([4, 3]);
        g.strokeRect(-11, -11, 23, 23);
        g.restore();
      }
    }
  }

  function ribs(g, top, n, w, a, b) {
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < w; x++) {
        g.drawImage(stitch(x % 4 < 2 ? a : b, 1), x * SX - 1, (top + y) * SY - 1, 9, 11);
      }
    }
  }

  function redraw() {
    const R = rows();
    const w = W * SX;
    const h = (R + 10) * SY;
    const sl = Math.min(R, 62);
    body ??= {};
    const make = (cw, ch) => {
      const c = document.createElement('canvas');
      c.width = cw * 2;
      c.height = ch * 2;
      const g = c.getContext('2d');
      g.scale(2, 2);
      return [c, g];
    };
    let g;
    [body.main, g] = make(w + 4, h + 6);
    body.w = w;
    body.h = h;
    ribs(g, 0, 5, W, '#f2b705', '#e0218a');
    for (let i = 0; i < R / BAND; i++) drawBand(g, i, 5 + i * BAND);
    ribs(g, 5 + R, 5, W, '#e0218a', '#f2b705');
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    g.ellipse(w / 2, -4, 74, 40, 0, 0, 7);
    g.fill();
    for (const s of [0, 1]) {
      g.beginPath();
      const X = (v) => (s ? w + 4 - v : v);
      g.moveTo(X(0), 0);
      g.lineTo(X(w / 2 - 74), 0);
      g.lineTo(X(0), 24);
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    [body.sleeve, g] = make(SLEEVE * SX + 4, (sl + 7) * SY + 6);
    for (let y = 0; y < sl; y++) {
      const i = Math.floor(y / BAND);
      const p = bands[i];
      const [bg, fg] = p ? COLORS[p.color % COLORS.length] : FILLER[i % 2];
      const inset = Math.floor((y / sl) * 4);
      for (let x = inset; x < SLEEVE - inset; x++) {
        const yy = y % BAND;
        const dot =
          yy === 0 || yy === 10 ? (x + yy) % 2 : (Math.abs((x % 11) - 5) + Math.abs(yy - 5)) % 5 === 2;
        g.drawImage(stitch(dot ? fg : bg, Math.floor(hash(x, y) * 3)), x * SX - 1, y * SY - 1, 9, 11);
      }
    }
    g.save();
    g.translate(4 * SX, 0);
    ribs(g, sl, 6, SLEEVE - 8, '#e0218a', '#f2b705');
    g.restore();
    body.sh = (sl + 7) * SY;
  }

  const lin = (x0, y0, x1, y1, ...cs) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    cs.forEach((c, i) => g.addColorStop(i / (cs.length - 1), c));
    return g;
  };
  const box = (x, y, w, h, r, c) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  };
  const line = (c, lw, ...pts) => {
    ctx.strokeStyle = c;
    ctx.lineWidth = lw;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  };
  const shadow = (x, y, rx, ry) => {
    ctx.fillStyle = 'rgb(40 60 120 / .22)';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, 7);
    ctx.fill();
  };

  function drift(x0, x1, y, th, seed) {
    const n = Math.max(3, Math.round((x1 - x0) / (th * 1.5)));
    const step = (x1 - x0) / n;
    ctx.fillStyle = lin(0, y - th, 0, y + th, '#ffffff', '#cfdcf7');
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.bezierCurveTo(x0 + step * 0.2, y - th * 1.2, x1 - step * 0.2, y - th * 1.2, x1, y);
    for (let k = n; k > 0; k--) {
      const d = th * (0.35 + hash(k, seed) * 0.75);
      ctx.quadraticCurveTo(x0 + step * (k - 0.5), y + d * 1.5, x0 + step * (k - 1), y);
    }
    ctx.fill();
  }

  const disc = (x, y, r, c) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.fill();
  };

  function pine(x, y, size, t, k) {
    ctx.fillStyle = '#5a3418';
    ctx.fillRect(x - size * 0.07, y - size * 0.12, size * 0.14, size * 0.14);
    for (let i = 0; i < 3; i++) {
      const base = y - size * 0.1 - i * size * 0.24;
      const half = size * (0.36 - i * 0.08);
      const top = base - size * 0.42;
      ctx.fillStyle = ['#0b5a30', '#0d6b39', '#0f7a42'][i];
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x + half, base);
      ctx.lineTo(x - half, base);
      ctx.fill();
      for (let n = 0; n < 4 - i; n++) {
        const on = calm.matches || Math.sin(t / 420 + n * 2 + i + k) > -0.3;
        disc(
          x + (n - (3 - i) / 2) * half * 0.5,
          base - size * 0.06 - (n % 2) * size * 0.05,
          3,
          on ? ['#ff3b3b', '#ffe45c', '#4ac6ff', '#ff6ad5'][(n + i + k) % 4] : '#3b4a3f',
        );
      }
    }
    ctx.fillStyle = '#ffe45c';
    ctx.beginPath();
    for (let n = 0; n < 10; n++) {
      const a = -Math.PI / 2 + (n * Math.PI) / 5;
      const r = size * (n % 2 ? 0.035 : 0.085);
      ctx.lineTo(x + Math.cos(a) * r, y - size + Math.sin(a) * r);
    }
    ctx.fill();
  }

  function snowman(x, y, u, t) {
    const wave = calm.matches ? 0 : Math.sin(t / 420) * u * 0.025;
    shadow(x + u * 0.06, y, u * 0.36, u * 0.055);
    const ball = (cy, r) => {
      const g = ctx.createRadialGradient(x - r * 0.4, cy - r * 0.45, r * 0.1, x, cy, r * 1.08);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.6, '#eaf1ff');
      g.addColorStop(1, '#a9bce6');
      disc(x, cy, r, g);
      for (let k = 0; k < 22; k++) {
        const a = hash(k, r) * 6.3;
        const d = Math.sqrt(hash(r, k)) * r * 0.85;
        disc(x + Math.cos(a) * d, cy + Math.sin(a) * d, u * 0.006, k % 3 ? '#ffffff' : '#c4d3f2');
      }
    };
    const arm = (dir, ex, ey) => {
      const sx = x + dir * u * 0.16;
      const sy = y - u * 0.5;
      line('#4a2a12', u * 0.028, [sx, sy], [(sx + ex) / 2, (sy + ey) / 2 + u * 0.02], [ex, ey]);
      line('#4a2a12', u * 0.016, [ex - dir * u * 0.07, ey + u * 0.03], [ex - dir * u * 0.02, ey - u * 0.07]);
      line('#4a2a12', u * 0.016, [ex, ey], [ex + dir * u * 0.07, ey - u * 0.02]);
      line('#6d431f', u * 0.009, [sx, sy - u * 0.008], [(sx + ex) / 2, (sy + ey) / 2 + u * 0.012]);
    };
    arm(-1, x - u * 0.46, y - u * 0.62 + wave);
    arm(1, x + u * 0.45, y - u * 0.42);
    ball(y - u * 0.23, u * 0.26);
    ball(y - u * 0.56, u * 0.19);
    ball(y - u * 0.81, u * 0.145);
    drift(x - u * 0.3, x + u * 0.3, y - u * 0.02, u * 0.05, 3);
    for (let k = 0; k < 3; k++) {
      const by = y - u * (0.6 - k * 0.085);
      disc(x + u * 0.01, by, u * 0.022, '#1d2233');
      disc(x + u * 0.004, by - u * 0.007, u * 0.007, '#8d97b5');
    }
    for (const e of [-1, 1]) {
      disc(x + e * u * 0.05, y - u * 0.845, u * 0.022, '#171b2a');
      disc(x + e * u * 0.05 - u * 0.007, y - u * 0.852, u * 0.007, '#fff');
      disc(x + e * u * 0.085, y - u * 0.79, u * 0.022, 'rgb(255 120 130 / .35)');
    }
    for (let k = -2; k <= 2; k++) {
      disc(x + k * u * 0.028, y - u * 0.748 - k * k * u * 0.0045, u * 0.009, '#262b3d');
    }
    ctx.fillStyle = lin(0, y - u * 0.83, 0, y - u * 0.77, '#ffa23c', '#d9560c');
    ctx.beginPath();
    ctx.moveTo(x - u * 0.005, y - u * 0.826);
    ctx.quadraticCurveTo(x + u * 0.09, y - u * 0.815, x + u * 0.17, y - u * 0.778);
    ctx.quadraticCurveTo(x + u * 0.08, y - u * 0.775, x, y - u * 0.782);
    ctx.fill();
    for (const k of [0.035, 0.075, 0.11]) {
      line(
        '#b8480a',
        u * 0.006,
        [x + u * k, y - u * 0.81 + u * k * 0.15],
        [x + u * (k + 0.008), y - u * 0.788 + u * k * 0.08],
      );
    }
    const band = lin(x - u * 0.16, 0, x + u * 0.16, 0, '#8f0c1d', '#e0253c', '#9a0f22');
    box(x - u * 0.15, y - u * 0.71, u * 0.3, u * 0.065, u * 0.03, band);
    ctx.save();
    ctx.translate(x + u * 0.075, y - u * 0.665);
    ctx.rotate(-0.12 + wave / u);
    box(0, 0, u * 0.085, u * 0.22, u * 0.015, band);
    for (const k of [0.06, 0.13]) box(0, u * k, u * 0.085, u * 0.022, 0, '#fdf3dc');
    for (let k = 0; k < 5; k++) {
      line('#c81d33', u * 0.008, [u * (0.01 + k * 0.016), u * 0.215], [u * (0.006 + k * 0.018), u * 0.255]);
    }
    ctx.restore();
    for (let k = -4; k <= 4; k++) {
      line(
        'rgb(255 255 255 / .2)',
        u * 0.007,
        [x + k * u * 0.032, y - u * 0.7],
        [x + k * u * 0.032 + u * 0.012, y - u * 0.655],
      );
    }
    ctx.fillStyle = lin(x - u * 0.14, 0, x + u * 0.14, 0, '#8f0c1d', '#e0253c', '#8a0b1b');
    ctx.beginPath();
    ctx.moveTo(x - u * 0.135, y - u * 0.915);
    ctx.bezierCurveTo(x - u * 0.12, y - u * 1.07, x + u * 0.1, y - u * 1.09, x + u * 0.135, y - u * 0.915);
    ctx.fill();
    box(x - u * 0.148, y - u * 0.935, u * 0.296, u * 0.05, u * 0.022, '#fdf3dc');
    for (let k = -4; k <= 4; k++) {
      line('#d8c9a4', u * 0.006, [x + k * u * 0.03, y - u * 0.928], [x + k * u * 0.03, y - u * 0.892]);
    }
    pom(x, y - u * 1.055, u * 0.048, '#fdf6e6', 17);
  }

  function gift(x, y, w, h, c, ribbon) {
    ctx.fillStyle = c;
    ctx.fillRect(x, y - h, w, h);
    ctx.fillStyle = shade(c, 0.75);
    ctx.fillRect(x - 2, y - h - 5, w + 4, 7);
    ctx.fillStyle = ribbon;
    ctx.fillRect(x + w / 2 - 3, y - h - 5, 6, h + 5);
    ctx.strokeStyle = ribbon;
    ctx.lineWidth = 3;
    for (const e of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(x + w / 2 + e * 7, y - h - 9, 7, 4, e * -0.5, 0, 7);
      ctx.stroke();
    }
  }

  function sign(x, y) {
    const w = 156;
    const h = 58;
    const top = y - 90;
    const left = x - w / 2;
    shadow(x + 6, y, 34, 6);
    box(x - 6, y - 52, 12, 52, 2, lin(x - 6, 0, x + 6, 0, '#7a4a25', '#54300f'));
    for (const k of [-2, 2]) line('rgb(30 14 0 / .45)', 1, [x + k, y - 34], [x + k - 1, y - 6]);
    drift(x - 26, x + 26, y - 1, 6, 8);
    ctx.save();
    ctx.translate(x, top + h / 2);
    ctx.rotate(-0.025);
    ctx.translate(-x, -top - h / 2);
    box(left + 3, top + 4, w, h, 6, 'rgb(0 0 0 / .3)');
    for (let p = 0; p < 2; p++) {
      const py = top + (p * h) / 2;
      box(
        left,
        py,
        w,
        h / 2 - 1,
        5,
        lin(0, py, 0, py + h / 2, p ? '#a96b36' : '#c2824a', p ? '#80491f' : '#9b5f2e'),
      );
      for (let k = 0; k < 4; k++) {
        const gy = py + 5 + k * 6 + hash(k, p) * 3;
        ctx.strokeStyle = 'rgb(60 28 6 / .35)';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(left + 5, gy);
        ctx.bezierCurveTo(
          left + w * 0.3,
          gy - 3 + hash(p, k) * 6,
          left + w * 0.65,
          gy + 3 - hash(k, k) * 6,
          left + w - 5,
          gy,
        );
        ctx.stroke();
      }
      line('rgb(255 225 180 / .45)', 1.2, [left + 5, py + 1.5], [left + w - 5, py + 1.5]);
    }
    for (const nx of [left + 9, left + w - 9]) {
      for (const ny of [top + 14, top + h - 15]) {
        disc(nx, ny, 3, '#3c3a42');
        disc(nx - 1, ny - 1, 1.1, '#d5d8e4');
      }
    }
    ctx.font = '700 14px "Atkinson Hyperlegible", system-ui';
    ctx.textAlign = 'center';
    for (const [text, ty] of [
      ['A little chaos.', top + 25],
      ['A lot of Christmas.', top + 45],
    ]) {
      ctx.fillStyle = 'rgb(45 18 0 / .65)';
      ctx.fillText(text, x + 1, ty + 1.5);
      ctx.fillStyle = '#fff0cd';
      ctx.fillText(text, x, ty);
    }
    ctx.textAlign = 'start';
    drift(left - 5, left + w + 5, top + 1, 9, 21);
    ctx.restore();
    holly(left + 12, top - 4);
  }

  function hanger() {
    const m = body.w / 2;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = '#c9d2e3';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(m, -30);
    ctx.lineTo(m, -92);
    ctx.arc(m - 17, -92, 17, 0, -Math.PI, true);
    ctx.stroke();
    for (const [lw, c] of [
      [18, '#5a3418'],
      [13, '#b9793f'],
      [3, '#dca468'],
    ]) {
      ctx.strokeStyle = c;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(-6, 20);
      ctx.quadraticCurveTo(m * 0.45, -4, m, -30);
      ctx.quadraticCurveTo(m * 1.55, -4, body.w + 6, 20);
      ctx.stroke();
    }
  }

  function foreground(w, h, t) {
    const narrow = w < 620;
    const y = h - (narrow ? 62 : 80);
    const u = narrow ? 62 : Math.max(84, Math.min(118, w * 0.14));
    snowman(u * 0.62, y, u, t);
    const k = u / 110;
    const gx = w - 120 * k - 8;
    gift(gx, y, 52 * k, 44 * k, '#d3122b', '#ffe45c');
    gift(gx + 62 * k, y + 4, 40 * k, 32 * k, '#0b7a3e', '#ff9fd0');
    if (!narrow) sign(w / 2 - 12, y + 6);
  }

  const poly = (pts, c) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.fill();
  };

  function moon(x, y, r) {
    const g = ctx.createRadialGradient(x, y, r, x, y, r * 3);
    g.addColorStop(0, 'rgb(255 244 200 / .35)');
    g.addColorStop(1, 'transparent');
    ctx.fillStyle = g;
    ctx.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
    disc(x, y, r, '#fff1c4');
    for (const [dx, dy, k] of [
      [-0.35, -0.2, 0.2],
      [0.3, 0.25, 0.26],
      [0.15, -0.45, 0.12],
    ]) {
      disc(x + dx * r, y + dy * r, k * r, '#f0dca0');
    }
  }

  function sleigh(w, y, t) {
    const x = calm.matches ? w * 0.64 : ((t / 28) % (w + 520)) - 260;
    const bob = calm.matches ? 0 : Math.sin(t / 260) * 3;
    ctx.save();
    ctx.translate(x, y + bob - (x / w) * 30);
    ctx.fillStyle = ctx.strokeStyle = '#0a0d28';
    ctx.lineWidth = 2;
    for (let n = 0; n < 3; n++) {
      const rx = 62 + n * 34;
      const ry = Math.sin(t / 120 + n * 2) * 2;
      ctx.beginPath();
      ctx.ellipse(rx, ry, 11, 5, -0.1, 0, 7);
      ctx.ellipse(rx + 11, ry - 7, 4, 4, 0, 0, 7);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(rx - 7, ry + 3);
      ctx.lineTo(rx - 13, ry + 12);
      ctx.moveTo(rx + 6, ry + 3);
      ctx.lineTo(rx + 13, ry + 10);
      ctx.moveTo(rx + 11, ry - 10);
      ctx.lineTo(rx + 7, ry - 18);
      ctx.moveTo(rx + 12, ry - 10);
      ctx.lineTo(rx + 18, ry - 17);
      ctx.stroke();
    }
    disc(62 + 68 + 16, -7, 2.4, '#ff3b3b');
    ctx.strokeStyle = '#0a0d28';
    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.lineTo(130, -2);
    ctx.moveTo(-26, 14);
    ctx.quadraticCurveTo(12, 16, 26, 6);
    ctx.stroke();
    ctx.fillStyle = '#0a0d28';
    ctx.beginPath();
    ctx.moveTo(-26, -8);
    ctx.quadraticCurveTo(-10, 2, 14, -4);
    ctx.quadraticCurveTo(22, 6, 12, 10);
    ctx.lineTo(-20, 10);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-12, -10, 8, 0, 7);
    ctx.arc(-4, -16, 5, 0, 7);
    ctx.fill();
    ctx.restore();
  }

  function mountains(w, floor, high) {
    for (const [x, k, half, c] of [
      [0.12, 0.8, 0.24, '#3d4f9c'],
      [0.48, 1, 0.3, '#354690'],
      [0.86, 0.86, 0.26, '#3d4f9c'],
    ]) {
      const px = x * w;
      const py = floor - high * k;
      const hw = half * w;
      poly(
        [
          [px - hw, floor + 40],
          [px, py],
          [px + hw, floor + 40],
        ],
        c,
      );
      poly(
        [
          [px, py],
          [px + hw, floor + 40],
          [px + hw * 0.18, floor + 40],
        ],
        'rgb(10 14 60 / .28)',
      );
      const c1 = 0.28;
      const dy = (floor + 40 - py) * c1;
      poly(
        [
          [px - hw * c1, py + dy],
          [px, py],
          [px + hw * c1, py + dy],
          [px + hw * 0.12, py + dy * 0.76],
          [px + hw * 0.03, py + dy * 1.08],
          [px - hw * 0.1, py + dy * 0.8],
        ],
        '#cbd8fa',
      );
    }
  }

  function forest(w, floor, tall, c, step, seed) {
    for (let k = 0, x = -10; x < w + step; k++, x += step * (0.6 + hash(k, seed) * 0.7)) {
      const h = tall * (0.55 + hash(seed, k) * 0.6);
      const half = h * 0.26;
      const y = floor + 26;
      poly(
        [
          [x - half, y],
          [x, y - h * 0.7],
          [x + half, y],
        ],
        c,
      );
      poly(
        [
          [x - half * 0.75, y - h * 0.38],
          [x, y - h],
          [x + half * 0.75, y - h * 0.38],
        ],
        c,
      );
    }
  }

  function cabin(x, y, u, t) {
    const h = u * 0.56;
    const eave = y - h;
    const peak = eave - u * 0.44;
    const mid = x + u / 2;
    const glow = ctx.createRadialGradient(mid, y, 2, mid, y, u * 0.8);
    glow.addColorStop(0, 'rgb(255 196 90 / .45)');
    glow.addColorStop(1, 'transparent');
    const cx = x + u * 0.7;
    const ct = peak + u * 0.04;
    box(cx, ct, u * 0.15, u * 0.34, 1, '#6c6a78');
    for (let r = 0; r < 6; r++) {
      for (let k = 0; k < 2; k++) {
        box(
          cx + u * (0.006 + k * 0.072 + (r % 2) * 0.018),
          ct + u * r * 0.052,
          u * 0.062,
          u * 0.042,
          2,
          ['#8b8896', '#a09daa', '#777484'][(r + k) % 3],
        );
      }
    }
    drift(cx - u * 0.025, cx + u * 0.175, ct, u * 0.035, 31);
    for (let k = 0; k < 6; k++) {
      const a = calm.matches ? k / 6 : (t / 3600 + k / 6) % 1;
      ctx.globalAlpha = 0.38 * (1 - a);
      disc(
        cx + u * 0.075 + Math.sin(a * 4 + k) * u * 0.08 + a * u * 0.18,
        ct - u * 0.06 - a * u * 0.62,
        u * (0.04 + a * 0.09),
        '#dfe6fb',
      );
    }
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, eave);
    ctx.lineTo(mid, peak + u * 0.08);
    ctx.lineTo(x + u, eave);
    ctx.lineTo(x + u, y);
    ctx.clip();
    const lh = u * 0.08;
    for (let ly = y - lh, k = 0; ly > peak - lh; ly -= lh, k++) {
      box(x, ly, u, lh, lh / 2, lin(0, ly, 0, ly + lh, '#b4763f', k % 2 ? '#7d4a22' : '#86502a', '#43240e'));
    }
    ctx.fillStyle = lin(0, eave, 0, eave + u * 0.14, 'rgb(20 8 0 / .55)', 'transparent');
    ctx.fillRect(x, eave, u, u * 0.14);
    ctx.restore();
    for (let ly = y - u * 0.04; ly > eave; ly -= u * 0.08) {
      for (const ex of [x, x + u]) {
        disc(ex, ly, u * 0.033, '#8a5429');
        disc(ex, ly, u * 0.019, '#c89259');
        disc(ex, ly, u * 0.007, '#8a5429');
      }
    }
    for (const s of [-1, 1]) {
      const ex = mid + s * u * 0.66;
      const ey = eave + u * 0.05;
      line('#5c1620', u * 0.085, [mid, peak + u * 0.035], [ex, ey]);
      for (let k = 1; k < 7; k++) {
        const a = k / 7;
        const ix = mid + (ex - mid) * a;
        const iy = peak + u * 0.075 + (ey - peak - u * 0.035) * a;
        poly(
          [
            [ix - u * 0.012, iy],
            [ix + u * 0.012, iy],
            [ix, iy + u * (0.04 + hash(k, s) * 0.07)],
          ],
          '#cfe4ff',
        );
      }
      ctx.fillStyle = lin(0, peak - u * 0.05, 0, ey, '#ffffff', '#c9d8f6');
      ctx.beginPath();
      ctx.moveTo(mid, peak - u * 0.065);
      ctx.lineTo(ex + s * u * 0.015, ey - u * 0.055);
      ctx.quadraticCurveTo(ex + s * u * 0.05, ey + u * 0.02, ex - s * u * 0.04, ey + u * 0.025);
      for (let k = 5; k > 0; k--) {
        const a = k / 6;
        const b = (k - 1) / 6;
        ctx.quadraticCurveTo(
          mid + ((ex - mid) * (a + b)) / 2,
          peak + ((ey - peak) * (a + b)) / 2 + u * (0.065 + hash(s, k) * 0.04),
          mid + (ex - mid) * b,
          peak + u * 0.015 + (ey - peak) * b,
        );
      }
      ctx.fill();
    }
    disc(mid, eave - u * 0.1, u * 0.068, '#3a1f0c');
    disc(mid, eave - u * 0.1, u * 0.05, '#ffd36b');
    line('#3a1f0c', u * 0.012, [mid - u * 0.05, eave - u * 0.1], [mid + u * 0.05, eave - u * 0.1]);
    line('#3a1f0c', u * 0.012, [mid, eave - u * 0.15], [mid, eave - u * 0.05]);
    for (const e of [0.09, 0.67]) {
      const wx = x + u * e;
      const wy = y - h * 0.76;
      const ww = u * 0.24;
      const wh = u * 0.22;
      const lit = calm.matches ? 1 : 0.93 + Math.sin(t / 310 + e * 9) * 0.07;
      const g = ctx.createRadialGradient(wx + ww / 2, wy + wh / 2, 2, wx + ww / 2, wy + wh / 2, ww);
      g.addColorStop(0, 'rgb(255 205 100 / .5)');
      g.addColorStop(1, 'transparent');
      ctx.fillStyle = g;
      ctx.fillRect(wx - ww / 2, wy - wh / 2, ww * 2, wh * 2);
      for (const sx of [wx - u * 0.05, wx + ww + u * 0.008]) box(sx, wy - 1, u * 0.042, wh + 2, 1, '#1d6b43');
      box(wx - 2, wy - 2, ww + 4, wh + 4, 2, '#3a1f0c');
      ctx.globalAlpha = lit;
      box(wx + 1, wy + 1, ww - 2, wh - 2, 1, lin(0, wy, 0, wy + wh, '#fff0b0', '#ffab3d'));
      ctx.globalAlpha = 1;
      poly(
        [
          [wx + 1, wy + 1],
          [wx + ww * 0.3, wy + 1],
          [wx + 1, wy + wh * 0.75],
        ],
        'rgb(180 40 40 / .55)',
      );
      poly(
        [
          [wx + ww - 1, wy + 1],
          [wx + ww * 0.7, wy + 1],
          [wx + ww - 1, wy + wh * 0.75],
        ],
        'rgb(180 40 40 / .55)',
      );
      line('#3a1f0c', u * 0.014, [wx + ww / 2, wy], [wx + ww / 2, wy + wh]);
      line('#3a1f0c', u * 0.014, [wx, wy + wh / 2], [wx + ww, wy + wh / 2]);
      drift(wx - 4, wx + ww + 4, wy + wh + 3, u * 0.028, e * 40);
    }
    const dx = x + u * 0.405;
    const dw = u * 0.19;
    const dh = h * 0.66;
    box(dx - 2, y - dh - 2, dw + 4, dh + 2, [dw / 2, dw / 2, 0, 0], '#2c1608');
    box(dx, y - dh, dw, dh, [dw / 2, dw / 2, 0, 0], lin(dx, 0, dx + dw, 0, '#7c2f1c', '#57200f'));
    for (const k of [0.33, 0.66]) {
      line('rgb(20 8 0 / .5)', 1, [dx + dw * k, y - dh + 6], [dx + dw * k, y - 2]);
    }
    ctx.strokeStyle = '#1f7a45';
    ctx.lineWidth = u * 0.028;
    ctx.beginPath();
    ctx.arc(mid, y - dh * 0.66, u * 0.042, 0, 7);
    ctx.stroke();
    disc(mid, y - dh * 0.66 + u * 0.042, u * 0.016, '#e0253c');
    disc(dx + dw * 0.8, y - dh * 0.34, u * 0.012, '#ffd36b');
    ctx.fillStyle = glow;
    ctx.fillRect(x - u * 0.3, y - u * 0.2, u * 1.6, u * 0.5);
    drift(x - u * 0.12, dx, y, u * 0.045, 41);
    drift(dx + dw, x + u * 1.12, y, u * 0.045, 42);
  }

  function backdrop(w, h, t) {
    const g = ctx.createRadialGradient(w / 2, h * 0.45, 30, w / 2, h * 0.5, Math.max(w, h) * 0.75);
    g.addColorStop(0, '#2f5aa8');
    g.addColorStop(0.5, '#1b2a6b');
    g.addColorStop(1, '#0b0f33');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (let k = 0; k < 60; k++) {
      ctx.globalAlpha = calm.matches ? 0.6 : 0.35 + 0.45 * Math.abs(Math.sin(t / 900 + k));
      disc(hash(k, 1) * w, hash(1, k) * h * 0.6, 1 + hash(k, k), '#fff');
    }
    ctx.globalAlpha = 1;
    const floor = h - Math.min(110, h * 0.14);
    const narrow = w < 620;
    const sky = Math.min(1, w / 760);
    moon(w * (narrow ? 0.5 : 0.45), narrow ? 215 : 92, 30 * sky + 4);
    sleigh(w, narrow ? 215 : 240, t);
    mountains(w, floor, h * 0.42);
    forest(w, floor - 14, h * 0.17, '#17245a', 34, 5);
    forest(w, floor + 2, h * 0.11, '#0f3040', 46, 9);
    ctx.fillStyle = '#dfeaff';
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, floor + 18);
    ctx.quadraticCurveTo(w * 0.25, floor - 28, w * 0.52, floor + 14);
    ctx.quadraticCurveTo(w * 0.8, floor + 44, w, floor - 8);
    ctx.lineTo(w, h);
    ctx.fill();
    const size = Math.max(70, Math.min(170, w * 0.2));
    cabin(size * 0.92, floor + 8, size * 0.66, t);
    cabin(w - size * 1.8, floor + 12, size * 0.72, t + 900);
    pine(size * 0.42, floor + 30, size, t, 0);
    pine(w - size * 0.38, floor + 26, size * 0.85, t, 3);
  }

  function garland(w, t) {
    const n = Math.max(3, Math.round(w / 190));
    const span = w / n;
    ctx.strokeStyle = '#123d22';
    ctx.lineWidth = 2;
    for (let i = 0; i < n; i++) {
      ctx.beginPath();
      ctx.moveTo(i * span, 2);
      ctx.quadraticCurveTo((i + 0.5) * span, 26, (i + 1) * span, 2);
      ctx.stroke();
      for (let k = 1; k < 6; k++) {
        const u = k / 6;
        bulb((i + u) * span, 2 + 48 * u * (1 - u) + 5, k + i * 5, t);
      }
    }
  }

  function snowfall(w, h, t) {
    const at = calm.matches ? 0 : t / 1000;
    for (let k = 0; k < Math.min(130, w / 6); k++) {
      const r = 1.2 + hash(k, 3) * 2.4;
      const y = (hash(3, k) * h + at * (14 + r * 9)) % h;
      const x = (hash(k, 7) * w + Math.sin(at * 0.8 + k) * 14 + w) % w;
      ctx.globalAlpha = 0.45 + hash(7, k) * 0.5;
      disc(x, y, r, '#fff');
    }
    ctx.globalAlpha = 1;
  }

  function santaHat(x, y, t) {
    const sway = calm.matches ? 0 : Math.sin(t / 700) * 6;
    ctx.fillStyle = '#d3122b';
    ctx.strokeStyle = '#7d0a18';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 50, y);
    ctx.bezierCurveTo(x - 34, y - 56, x + 26, y - 74, x + 76 + sway, y - 20);
    ctx.quadraticCurveTo(x + 46, y - 36, x + 50, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    for (let k = 0; k <= 10; k++) {
      disc(x - 52 + k * 10.4, y + Math.sin(k * 2.3) * 1.5, 9, k % 2 ? '#fff' : '#eef3ff');
    }
    pom(x + 77 + sway, y - 17, 14, '#f4f7ff', 41);
  }

  function holly(x, y) {
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(s, 1);
      ctx.rotate(-0.25);
      ctx.fillStyle = '#128a46';
      ctx.strokeStyle = '#06471f';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      for (const [cx, cy, px, py] of [
        [8, -3, 10, -12],
        [16, -6, 22, -10],
        [26, -8, 34, -14],
        [31, -4, 36, 0],
        [31, 3, 30, 11],
        [23, 5, 19, 10],
        [13, 6, 10, 10],
        [7, 4, 0, 0],
      ]) {
        ctx.quadraticCurveTo(cx, cy, px, py);
      }
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(3, 0);
      ctx.lineTo(29, -3);
      ctx.stroke();
      ctx.restore();
    }
    for (const [dx, dy] of [
      [-6, 2],
      [6, 3],
      [0, -6],
    ]) {
      disc(x + dx, y + dy, 6, '#d3122b');
      disc(x + dx - 2, y + dy - 2, 1.6, '#fff');
    }
  }

  function yarn(p, i, floor) {
    const gone = holes(p);
    if (!gone) {
      yarns.delete(p.id);
      return;
    }
    const col = Math.floor(gone / BAND);
    const ax = (W - col) * SX;
    const ay = (5 + i * BAND + BAND / 2) * SY;
    let y = yarns.get(p.id);
    if (!y) {
      y = Array.from({ length: 26 }, (_, k) => ({ x: ax + k, y: ay + k * 2, px: ax + k, py: ay + k * 2 }));
      yarns.set(p.id, y);
    }
    const seg = 4 + 22 * (gone / (W * BAND));
    const t = performance.now() / 900;
    for (let k = 1; k < y.length; k++) {
      const q = y[k];
      const vx = (q.x - q.px) * 0.96;
      const vy = (q.y - q.py) * 0.96;
      q.px = q.x;
      q.py = q.y;
      q.x += vx + Math.sin(t + k * 0.3 + i) * 0.05;
      q.y += vy + 0.5;
      if (q.y > floor) {
        q.y = floor + Math.sin(k * 1.7) * 3;
        q.x += Math.cos(k * 2.1) * 1.2;
      }
    }
    for (let n = 0; n < 6; n++) {
      y[0].x = ax;
      y[0].y = ay;
      for (let k = 1; k < y.length; k++) {
        const a = y[k - 1];
        const b = y[k];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        const f = (d - seg) / d / (k === 1 ? 1 : 2);
        if (d > seg) {
          b.x -= dx * f;
          b.y -= dy * f;
          if (k > 1) {
            a.x += dx * f;
            a.y += dy * f;
          }
        }
      }
    }
    const c = COLORS[p.color % COLORS.length][0];
    for (const [lw, s, o] of [
      [5, shade(c, 0.45), 1.2],
      [3.6, c, 0],
      [1, shade(c, 1.35), -0.8],
    ]) {
      ctx.strokeStyle = s;
      ctx.lineWidth = lw;
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(y[0].x, y[0].y + o);
      for (let k = 1; k < y.length - 1; k++) {
        ctx.quadraticCurveTo(y[k].x, y[k].y + o, (y[k].x + y[k + 1].x) / 2, (y[k].y + y[k + 1].y) / 2 + o);
      }
      ctx.stroke();
    }
  }

  const bulb = (x, y, k, t) => {
    const on = calm.matches || Math.sin(t / 260 + k * 2.1) > -0.2;
    const c = ['#ff3b3b', '#ffe45c', '#46ff7a', '#4ac6ff', '#ff6ad5'][k % 5];
    if (on) {
      const g = ctx.createRadialGradient(x, y, 1, x, y, 13);
      g.addColorStop(0, c);
      g.addColorStop(1, 'transparent');
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = g;
      ctx.fillRect(x - 13, y - 13, 26, 26);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = on ? c : shade(c, 0.4);
    ctx.beginPath();
    ctx.ellipse(x, y, 3.4, 4.6, 0, 0, 7);
    ctx.fill();
    if (on) {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x - 1, y - 1.5, 1.1, 0, 7);
      ctx.fill();
    }
  };

  function pom(x, y, r, c, s) {
    for (let k = 0; k < 70; k++) {
      const a = hash(k, s) * 6.3;
      const d = Math.sqrt(hash(s, k)) * r;
      ctx.strokeStyle = shade(c, 0.6 + hash(k, k) * 0.6);
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * d * 0.4, y + Math.sin(a) * d * 0.4);
      ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
      ctx.stroke();
    }
  }

  function frame(t) {
    requestAnimationFrame(frame);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    let busy = !bodyKey;
    for (const p of bands) {
      const goal = frayed(p, now);
      const at = shown.get(p.id);
      const k = knitted.get(p.id);
      if (Math.abs(goal - at) > 0.001) {
        const next = calm.matches
          ? goal
          : Math.abs(goal - at) < 0.008
            ? goal
            : at + Math.sign(goal - at) * Math.max(0.007, Math.abs(goal - at) * 0.05);
        if (next > at && !calm.matches && body) {
          drop(p, bands.indexOf(p), Math.min(6, Math.ceil(((next - at) * W * BAND) / 3)));
        }
        shown.set(p.id, next);
        busy = true;
      }
      if (k < 1) {
        knitted.set(p.id, calm.matches ? 1 : Math.min(1, k + 0.014));
        busy = true;
      }
    }
    if (busy) {
      redraw();
      bodyKey = 'ok';
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    backdrop(w, h, t);
    garland(w, t);
    const shake = calm.matches ? 0 : Math.max(0, 1 - (t - wince) / 900);
    const small = w < 620;
    const padT = small ? 150 : 128;
    const padB = small ? 108 : 178;
    const armW = 168;
    const s = Math.min((w - 20) / (body.w + armW * 2), (h - padT - padB) / (body.h + 134));
    const ox = (w - body.w * s) / 2;
    const oy = padT + 116 * s + Math.max(0, (h - padT - padB - (body.h + 134) * s) / 2);
    view = { s, ox, oy };
    ctx.translate(ox + Math.sin(t / 28) * 7 * shake, oy);
    ctx.rotate(Math.sin(t / 45) * 0.012 * shake);
    ctx.scale(s, s);
    const breathe = calm.matches ? 0 : Math.sin(t / 1400) * 0.012;
    hanger();
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side < 0 ? 20 : body.w - 20, 22);
      ctx.scale(side, 1);
      ctx.rotate(-0.27 - breathe);
      ctx.drawImage(body.sleeve, -10, -4, SLEEVE * SX + 4, body.sh);
      pom((SLEEVE * SX) / 2 - 10, body.sh + 3, 15, '#2ff3e0', side + 5);
      ctx.restore();
    }
    ctx.fillStyle = '#4b0f3f';
    ctx.beginPath();
    ctx.ellipse(body.w / 2, 4, 76, 36, 0, 0, 7);
    ctx.fill();
    const mx = (mouse[0] - ox) / s - body.w / 2;
    const my = (mouse[1] - oy) / s;
    const shut = !calm.matches && t % 4700 < 130;
    for (const e of [-1, 1]) {
      const ex = body.w / 2 + e * 27;
      const ey = -8 + (e > 0 ? 3 : 0);
      const a = Math.atan2(my - ey, mx - e * 27);
      const r = e > 0 ? 27 : 24;
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#2a1633';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(ex, ey, r, shut ? 2 : r, 0, 0, 7);
      ctx.fill();
      ctx.stroke();
      if (!shut) {
        ctx.fillStyle = '#1a0d20';
        ctx.beginPath();
        ctx.arc(ex + Math.cos(a) * 10, ey + Math.sin(a) * 10, 11.5, 0, 7);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(ex + Math.cos(a) * 10 - 4, ey + Math.sin(a) * 10 - 4, 3.2, 0, 7);
        ctx.fill();
      }
    }
    ctx.drawImage(body.main, 0, 0, body.w + 4, body.h + 6);
    santaHat(body.w / 2, -30, t);
    holly(body.w / 2, 46);
    for (let k = 0; k <= 16; k++) {
      const a = (Math.PI * k) / 16;
      bulb(body.w / 2 + Math.cos(a) * 86, -2 + Math.sin(a) * 47, k, t);
    }
    for (let k = 0; k < 9; k++) {
      pom(20 + (k * (body.w - 40)) / 8, body.h + 5, 13, ['#e0218a', '#46d36a', '#ffe45c'][k % 3], k);
    }
    bands.forEach((p, i) => {
      const y = (5 + i * BAND) * SY;
      if (p.state === 'kept') {
        for (let k = 0; k < 14; k++) {
          for (const e of [0, 1]) {
            bulb(18 + (k * (body.w - 36)) / 13, y + (e ? BAND * SY - 2 : 2), k + e * 2 + i, t);
          }
        }
      }
      if (p.id === lit) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 3;
        ctx.setLineDash([9, 6]);
        ctx.strokeRect(-3, y - 1, body.w + 7, BAND * SY + 2);
        ctx.setLineDash([]);
      }
    });
    bands.forEach((p, i) => yarn(p, i, body.h + 24));
    fall(body.h + 24);
    bands.forEach((p, i) => {
      if (p.state === 'open' && frayed(p, now) > 0.3) moth(p, i, t);
    });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    foreground(w, h, t);
    snowfall(w, h, t);
  }

  function drop(p, i, n) {
    const col = Math.floor(holes(p) / BAND);
    const [bg, fg] = COLORS[p.color % COLORS.length];
    for (let k = 0; k < n; k++) {
      bits.push({
        x: (W - col) * SX + (Math.random() - 0.5) * 8,
        y: (5 + i * BAND + Math.random() * BAND) * SY,
        vx: (Math.random() - 0.3) * 2.2,
        vy: -Math.random() * 2,
        c: Math.random() < 0.25 ? fg : bg,
        r: Math.random() * 6,
        vr: (Math.random() - 0.5) * 0.3,
        rest: 0,
      });
    }
    if (bits.length > 260) bits.splice(0, bits.length - 260);
  }

  function confetti(p) {
    const i = bands.indexOf(p);
    if (i < 0 || calm.matches) return;
    const cols = ['#ff3b3b', '#ffe45c', '#46ff7a', '#4ac6ff', '#ff6ad5', '#fff'];
    for (let k = 0; k < 70; k++) {
      bits.push({
        x: Math.random() * W * SX,
        y: (5 + i * BAND + BAND / 2) * SY,
        vx: (Math.random() - 0.5) * 6,
        vy: -3 - Math.random() * 5,
        c: cols[k % cols.length],
        r: Math.random() * 6,
        vr: (Math.random() - 0.5) * 0.5,
        rest: 0,
        paper: true,
      });
    }
  }

  function fall(floor) {
    for (const b of bits) {
      if (b.rest > 0) {
        b.rest++;
        continue;
      }
      b.vy += b.paper ? 0.12 : 0.35;
      b.vx *= b.paper ? 0.97 : 0.99;
      b.x += b.vx + (b.paper ? Math.sin(b.y / 9) * 0.6 : 0);
      b.y += b.vy;
      b.r += b.vr;
      if (b.y > floor - 2) {
        b.y = floor - 2 - Math.random() * 3;
        if (Math.abs(b.vy) > 3 && !b.bounced) {
          b.vy *= -0.35;
          b.bounced = true;
        } else b.rest = 1;
      }
    }
    bits = bits.filter((b) => !b.paper || b.rest < 200);
    for (const b of bits) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.r);
      ctx.globalAlpha = b.paper && b.rest ? Math.max(0, 1 - b.rest / 200) : 1;
      if (b.paper) {
        ctx.fillStyle = b.c;
        ctx.fillRect(-3, -1.5, 6, 3);
      } else {
        ctx.strokeStyle = shade(b.c, 0.55);
        ctx.lineWidth = 3.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-2.5, -3);
        ctx.lineTo(0, 3);
        ctx.lineTo(2.5, -3);
        ctx.stroke();
        ctx.strokeStyle = b.c;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-2.5, -3);
        ctx.lineTo(0, 3);
        ctx.lineTo(2.5, -3);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function moth(p, i, t) {
    const col = Math.floor(holes(p) / BAND);
    const k = p.color + i;
    const hx = (W - col) * SX;
    const hy = (5 + i * BAND + BAND / 2) * SY;
    const x = hx + Math.sin(t / 470 + k) * 34 + Math.sin(t / 130 + k) * 4;
    const y = hy + Math.cos(t / 360 + k * 2) * 18;
    const flap = calm.matches ? 1 : 0.25 + Math.abs(Math.sin(t / 45 + k));
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.sin(t / 300 + k) * 0.4);
    ctx.scale(1.7, 1.7);
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, flap);
      ctx.fillStyle = '#b9a588';
      ctx.strokeStyle = '#5c4a35';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(8, -3, 9, 6, -0.5, 0, 7);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(6, 5, 6, 4, 0.5, 0, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#5c4a35';
      ctx.beginPath();
      ctx.arc(9, -3, 1.6, 0, 7);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#4a3a29';
    ctx.beginPath();
    ctx.ellipse(0, 1, 2.6, 8, 0, 0, 7);
    ctx.fill();
    ctx.strokeStyle = '#4a3a29';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-1, -6);
    ctx.quadraticCurveTo(-5, -12, -8, -11);
    ctx.moveTo(1, -6);
    ctx.quadraticCurveTo(5, -12, 8, -11);
    ctx.stroke();
    ctx.restore();
  }

  const at = (e) => {
    const r = canvas.getBoundingClientRect();
    const y = (e.clientY - r.top - view.oy) / view.s / SY - 5;
    const x = (e.clientX - r.left - view.ox) / view.s;
    return x > 0 && x < body.w ? bands[Math.floor(y / BAND)] : null;
  };
  addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    mouse = [e.clientX - r.left, e.clientY - r.top];
  });
  canvas.addEventListener('click', (e) => {
    const p = view && at(e);
    if (p) onPick(p.id);
  });
  requestAnimationFrame(frame);
  return {
    set,
    light: (id) => {
      lit = id;
    },
  };
}
