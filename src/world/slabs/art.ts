import { createNoise, fbm, seeded } from './noise';

/** Every artwork paints a W x H unit canvas; the caller applies the pixel scale. */
export const W = 1000;

export interface TitleStyle {
  color: string;
  anchor: 'top' | 'bottom';
  /** Share of the cover height the lettering may fill. */
  share: number;
}

interface Artwork {
  title: TitleStyle;
  paint(g: CanvasRenderingContext2D, h: number, seed: number): void;
}

const TAU = Math.PI * 2;

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
const mix = (a: string, b: string, t: number): string => {
  const p = rgb(a);
  const q = rgb(b);
  return `rgb(${p.map((v, i) => Math.round(v + (q[i] - v) * t)).join(',')})`;
};
const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));
const ease = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function wash(g: CanvasRenderingContext2D, h: number, stops: string[], angle = Math.PI / 2): void {
  const dx = (Math.cos(angle) * W) / 2;
  const dy = (Math.sin(angle) * h) / 2;
  const grad = g.createLinearGradient(W / 2 - dx, h / 2 - dy, W / 2 + dx, h / 2 + dy);
  stops.forEach((c, i) => grad.addColorStop(i / (stops.length - 1), c));
  g.fillStyle = grad;
  g.fillRect(0, 0, W, h);
}

/** Shadows fall warm: they take more blue and green than red. */
const SHADOW_TINT = [0.55, 1, 1.05];

/** Coral: domain-warped bands stacked like cut paper. */
const contours: Artwork = {
  title: { color: '#fff3e6', anchor: 'bottom', share: 0.5 },
  paint(g, h, seed) {
    const noise = createNoise(seeded(seed));
    const step = 5;
    const gw = Math.ceil(W / step) + 2;
    const gh = Math.ceil(h / step) + 2;
    const field = new Float32Array(gw * gh);
    for (let j = 0; j < gh; j++) {
      for (let i = 0; i < gw; i++) {
        const x = (i * step) / 330;
        const y = (j * step) / 330;
        const ax = fbm(noise, x + 3.1, y + 1.7, 3);
        const ay = fbm(noise, x + 11.4, y + 6.2, 3);
        const bx = fbm(noise, x + 2.6 * ax + 1.2, y + 2.6 * ay, 3);
        field[j * gw + i] = fbm(noise, x + 1.7 * bx, y + 1.7 * ay + bx, 2) * 0.42 + (0.58 * (j * step)) / h;
      }
    }
    // Light and warm at the top, deep teal and ember where the lettering sits.
    const bands = ['#fff0dc', '#ffcf9f', '#ffa275', '#0f7a72', '#ff7d55', '#ff6b4a', '#ffb52e', '#f4502f', '#e8412a', '#0b5a58', '#07403f', '#052e31'].map(rgb);
    const pw = Math.round(W );
    const ph = Math.round(h);
    const image = new ImageData(pw, ph);
    const px = image.data;
    let lo = 1;
    let hi = 0;
    for (const v of field) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const gain = (bands.length - 0.001) / (hi - lo);
    const k = W / pw / step;
    for (let y = 0, o = 0; y < ph; y++) {
      const fy = y * k;
      const j = fy | 0;
      const v = fy - j;
      for (let x = 0; x < pw; x++, o += 4) {
        const fx = x * k;
        const i = fx | 0;
        const u = fx - i;
        const n = j * gw + i;
        const a = field[n];
        const b = field[n + 1];
        const c = field[n + gw];
        const d = field[n + gw + 1];
        const top = a + (b - a) * u;
        const low = c + (d - c) * u;
        const f = (top + (low - top) * v - lo) * gain;
        const slope = (Math.abs(b - a) + Math.abs(low - top)) * k * gain + 1e-5;
        const band = Math.min(bands.length - 1, f | 0);
        const t = f - band;
        const next = bands[Math.min(bands.length - 1, band + 1)];
        const here = bands[band];
        const edge = clamp01(1 - (1 - t) / slope);
        // Each sheet casts a soft shadow on the one below it and catches light on its lip.
        const shadow = 0.42 * Math.exp((-t / slope) * 0.055);
        const lip = 0.3 * Math.exp((-(1 - t) / slope) * 0.4);
        for (let m = 0; m < 3; m++) {
          const base = here[m] * (1 - shadow * SHADOW_TINT[m]);
          px[o + m] = (base + (255 - base) * lip) * (1 - edge) + next[m] * (1 - 0.42 * SHADOW_TINT[m]) * edge;
        }
        px[o + 3] = 255;
      }
    }
    const sheet = document.createElement('canvas');
    sheet.width = pw;
    sheet.height = ph;
    sheet.getContext('2d')?.putImageData(image, 0, 0);
    g.imageSmoothingQuality = 'high';
    g.drawImage(sheet, 0, 0, W, h);
  },
};

/** Teal: a rolling sea in halftone under a coral sun. */
const halftone: Artwork = {
  title: { color: '#eafff8', anchor: 'top', share: 0.46 },
  paint(g, h, seed) {
    const random = seeded(seed);
    const shift = random() * TAU;
    wash(g, h, ['#0b7d78', '#12a596', '#2fc9b4']);
    const sun = g.createLinearGradient(0, h * 0.2, 0, h * 0.95);
    sun.addColorStop(0, '#ffb07a');
    sun.addColorStop(0.6, '#ff6b4a');
    sun.addColorStop(1, '#f0452a');
    g.fillStyle = sun;
    g.beginPath();
    g.arc(W * 0.7, h * 0.62, h * 0.36, 0, TAU);
    g.fill();
    const rows = 34;
    for (let r = 0; r < rows; r++) {
      const t = r / (rows - 1);
      const depth = 0.42 + 0.58 * t ** 1.25;
      const gap = 8 + 16 * depth;
      const base = h * (0.5 + 0.64 * t ** 1.35);
      const offset = r % 2 ? gap / 2 : 0;
      for (let x = -gap; x < W + gap; x += gap) {
        const u = (x + offset - W / 2) / depth / 175;
        const v = t * 7;
        const swell = Math.sin(u * 1.5 + v * 0.7 + shift) * 0.6 + Math.sin(u * 0.7 - v * 1.1 + 1.3) * 0.55;
        const y = base - swell * 44 * depth;
        const light = clamp01(0.5 + 0.5 * Math.cos(u * 1.5 + v * 0.7 + shift + 0.5) + swell * 0.12);
        const radius = gap * (0.16 + 0.3 * light);
        g.fillStyle = light < 0.5 ? mix('#04353b', '#0f8f86', light * 2) : mix('#25c4b0', '#e6fff6', (light - 0.5) * 2);
        g.beginPath();
        g.arc(x + offset, y, radius, 0, TAU);
        g.fill();
      }
    }
  },
};

/** Gold: thousands of strokes combed along a noise field. */
const flow: Artwork = {
  title: { color: '#062f34', anchor: 'bottom', share: 0.44 },
  paint(g, h, seed) {
    const random = seeded(seed);
    const noise = createNoise(random);
    wash(g, h, ['#ffcf5e', '#ffb52e', '#ffc24a'], 0.9);
    const inks = ['#fff4d6', '#ff6b4a', '#0b5c5a', '#ffe08a', '#ff8f3d', '#083e42', '#fff4d6', '#2fc9b4'];
    const vortex = { x: W * 0.66, y: h * 0.34 };
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (let i = 0; i < 1500; i++) {
      let x = random() * W * 1.2 - W * 0.1;
      let y = random() * h * 1.2 - h * 0.1;
      // Strokes thin out where the lettering sits.
      const quiet = ease(h * 0.42, h * 0.56, y);
      if (random() < quiet * 0.93) continue;
      const zone = noise(x / 190 + 7, y / 190 + 3);
      g.strokeStyle = inks[Math.floor((zone * 1.7 + random() * 0.32) * inks.length) % inks.length];
      g.globalAlpha = quiet > 0.4 ? 0.35 : 0.94;
      g.lineWidth = 1.4 + random() ** 3 * 11;
      const length = 24 + random() * 50;
      const floor = h * (0.47 + random() ** 2 * 0.16);
      g.beginPath();
      g.moveTo(x, y);
      for (let s = 0; s < length; s++) {
        const dx = x - vortex.x;
        const dy = y - vortex.y;
        const pull = Math.exp(-(dx * dx + dy * dy) / 52000);
        const wander = (fbm(noise, x / 300, y / 300, 2) - 0.5) * 7.5 - 0.35;
        const spin = Math.atan2(dx, -dy) + 0.12;
        const cx = Math.cos(wander) * (1 - pull) + Math.cos(spin) * pull;
        const cy = Math.sin(wander) * (1 - pull) + Math.sin(spin) * pull;
        const len = Math.hypot(cx, cy) || 1;
        x += (cx / len) * 5;
        y += (cy / len) * 5;
        if (y > floor) break;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    g.globalAlpha = 1;
  },
};

/** Blue: an isometric city catching low sun. */
const city: Artwork = {
  title: { color: '#f2fbff', anchor: 'top', share: 0.42 },
  paint(g, h, seed) {
    const random = seeded(seed);
    const noise = createNoise(random);
    wash(g, h, ['#1458a8', '#3a8fe0', '#8ed6f2', '#ffe3b0']);
    const tile = 34;
    const n = 26;
    const ox = W * 0.5;
    const oy = h * 0.47;
    const point = (i: number, j: number, z: number): [number, number] => [ox + (i - j) * tile, oy + (i + j) * tile * 0.5 - z];
    const quad = (pts: [number, number][], fill: string): void => {
      g.fillStyle = fill;
      g.strokeStyle = fill;
      g.lineWidth = 0.8;
      g.beginPath();
      pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.fill();
      g.stroke();
    };
    for (let s = 0; s < n * 2 - 1; s++) {
      for (let i = Math.max(0, s - n + 1); i <= Math.min(n - 1, s); i++) {
        const j = s - i;
        const [sx, sy] = point(i, j, 0);
        if (sx < -80 || sx > W + 80 || sy > h + 260) continue;
        const mass = noise(i * 0.31 + 4, j * 0.31 + 8);
        const street = i % 5 === 4 || j % 5 === 4;
        const tall = street ? 3 : 14 + mass ** 2.2 * 190 + random() * 34;
        const warm = random();
        const inset = street ? 0 : 0.07;
        const a = i + inset;
        const b = j + inset;
        const c = i + 1 - inset;
        const e = j + 1 - inset;
        const haze = clamp01(1 - (sy - oy) / (h * 0.55));
        const roof = street ? '#0f4c92' : warm > 0.9 ? '#ffb52e' : warm > 0.8 ? '#ff7d55' : mix('#7fd3ee', '#eefcff', random());
        const left = street ? '#0f4c92' : mix('#2674c8', '#8ed0ee', haze * 0.75);
        const right = street ? '#0f4c92' : mix('#0a3568', '#4b9ede', haze * 0.75);
        quad([point(a, e, tall), point(c, e, tall), point(c, e, 0), point(a, e, 0)], left);
        quad([point(c, b, tall), point(c, e, tall), point(c, e, 0), point(c, b, 0)], right);
        quad([point(a, b, tall), point(c, b, tall), point(c, e, tall), point(a, e, tall)], roof);
        if (street || tall < 46) continue;
        // Lit windows on both faces.
        for (let z = tall - 12; z > 10; z -= 13) {
          for (let w = 0; w < 3; w++) {
            const u = 0.17 + w * 0.26;
            if (random() > 0.42) {
              const lamp = random() > 0.3 ? '#ffe2a0' : '#b9f3ff';
              quad([point(a + u, e, z), point(a + u + 0.14, e, z), point(a + u + 0.14, e, z - 6), point(a + u, e, z - 6)], lamp);
            }
            if (random() > 0.62) {
              quad([point(c, b + u, z), point(c, b + u + 0.14, z), point(c, b + u + 0.14, z - 6), point(c, b + u, z - 6)], '#ffc45c');
            }
          }
        }
      }
    }
  },
};

/** Lime: ribbons woven over and under. */
const weave: Artwork = {
  title: { color: '#eaffd0', anchor: 'bottom', share: 0.46 },
  paint(g, h, seed) {
    const random = seeded(seed);
    const cell = 40;
    const cols = Math.ceil(W / cell) + 1;
    const rows = Math.ceil(h / cell) + 1;
    const warm = ['#9fdc5c', '#9fdc5c', '#f6ffe4', '#1f7a4c', '#9fdc5c', '#ffc93c', '#c9f08c', '#0f5a45'];
    const cool = ['#c9f08c', '#17694a', '#9fdc5c', '#2fc9b4', '#f6ffe4', '#9fdc5c', '#ff7d55', '#6cc04a'];
    const down = Array.from({ length: cols }, (_, i) => warm[(i + Math.floor(random() * 2)) % warm.length]);
    const across = Array.from({ length: rows }, (_, i) => cool[(i * 3 + Math.floor(random() * 2)) % cool.length]);
    g.fillStyle = '#062c22';
    g.fillRect(0, 0, W, h);
    const ribbon = (x: number, y: number, w: number, t: number, color: string, vertical: boolean): void => {
      g.fillStyle = color;
      g.fillRect(x, y, w, t);
      const along = vertical ? g.createLinearGradient(0, y, 0, y + t) : g.createLinearGradient(x, 0, x + w, 0);
      along.addColorStop(0, 'rgba(2,32,26,.55)');
      along.addColorStop(0.2, 'rgba(2,32,26,0)');
      along.addColorStop(0.5, 'rgba(255,255,240,.26)');
      along.addColorStop(0.8, 'rgba(2,32,26,0)');
      along.addColorStop(1, 'rgba(2,32,26,.55)');
      g.fillStyle = along;
      g.fillRect(x, y, w, t);
      g.fillStyle = 'rgba(2,40,30,.16)';
      for (let k = 1; k < 5; k++) {
        if (vertical) g.fillRect(x + (w * k) / 5, y, 1.4, t);
        else g.fillRect(x, y + (t * k) / 5, w, 1.4);
      }
    };
    const thin = cell * 0.88;
    const pad = (cell - thin) / 2;
    const ground = (color: string, y: number, column: number): string => {
      // The cloth deepens to green beneath the lettering along a stepped, woven edge.
      const edge = h * 0.47 + ((column * 7) % 3) * cell * 0.5;
      return y > edge ? mix(color, (column + Math.round(y / cell)) % 2 ? '#0c4a38' : '#0f5540', 0.93) : color;
    };
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = c * cell - 10;
        const y = r * cell - 8;
        const over = (c + r) % 4 < 2;
        const v = (): void => ribbon(x + pad, y - 3, thin, cell + 6, ground(down[c], y, c), true);
        const u = (): void => ribbon(x - 3, y + pad, cell + 6, thin, ground(across[r], y, c), false);
        if (over) {
          u();
          v();
        } else {
          v();
          u();
        }
      }
    }
  },
};

/** Apricot: arcs circling a bright core. */
const orbits: Artwork = {
  title: { color: '#07343a', anchor: 'top', share: 0.44 },
  paint(g, h, seed) {
    const random = seeded(seed);
    wash(g, h, ['#ffd2b0', '#ffad80', '#ff8a5c'], 0.8);
    const cx = W * 0.72;
    const cy = h * 0.98;
    const inks = ['#07343a', '#fff1e2', '#e8472a', '#0f6f6b', '#ffcb52', '#ff6b4a', '#fff1e2', '#2fc9b4'];
    const overLettering = (from: number, sweep: number, radius: number, width: number): boolean => {
      for (let a = 0; a <= 1; a += 0.125) {
        const x = cx + Math.cos(from + sweep * a) * radius;
        const y = cy + Math.sin(from + sweep * a) * radius;
        if (y < h * 0.5 + width && x < W * 0.76 + width) return true;
      }
      return false;
    };
    g.lineCap = 'round';
    let radius = 96;
    for (let i = 0; radius < W * 0.92; i++) {
      const width = 7 + random() ** 1.6 * 34;
      radius += width / 2;
      g.globalAlpha = 0.2;
      g.strokeStyle = '#c23a1c';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(cx, cy, radius, 0, TAU);
      g.stroke();
      let start = Math.PI * (0.94 + random() * 0.32);
      for (let k = 0; start < TAU; k++) {
        let sweep = 0.22 + random() * 0.8;
        const color = inks[(i * 3 + k) % inks.length];
        // Stay clear of the upper left where the lettering sits: shorten, then fade.
        let crosses = overLettering(start, sweep, radius, width);
        for (let n = 0; crosses && n < 3; n++) {
          sweep *= 0.55;
          crosses = overLettering(start, sweep, radius, width);
        }
        g.globalAlpha = crosses ? 0.14 : 1;
        g.strokeStyle = color;
        g.lineWidth = width;
        g.beginPath();
        g.arc(cx, cy, radius, start, start + sweep);
        g.stroke();
        if (random() > 0.55 && !crosses) {
          g.fillStyle = inks[(i * 3 + k + 3) % inks.length];
          g.beginPath();
          g.arc(cx + Math.cos(start + sweep) * radius, cy + Math.sin(start + sweep) * radius, width * 0.3, 0, TAU);
          g.fill();
        }
        start += sweep + 0.1 + random() ** 2 * 0.7;
      }
      radius += width / 2 + 5 + random() * 6;
    }
    g.globalAlpha = 1;
    const core = g.createRadialGradient(cx - 24, cy - 30, 4, cx, cy, 88);
    core.addColorStop(0, '#fff8ea');
    core.addColorStop(0.55, '#ffcb52');
    core.addColorStop(1, '#ff6b4a');
    g.fillStyle = core;
    g.beginPath();
    g.arc(cx, cy, 86, 0, TAU);
    g.fill();
  },
};

export const ARTWORKS: readonly Artwork[] = [contours, halftone, flow, city, weave, orbits];
