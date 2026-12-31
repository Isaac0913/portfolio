import { projects, projectTitle, type Project } from '../../data/projects';
import { ARTWORKS, W, type TitleStyle } from './art';
import { hashString, seeded } from './noise';
import { COVER_ASPECT } from './shape';

const FAMILY = '"Anybody Variable", "Arial Black", sans-serif';
const WIDTHS = ['ultra-condensed', 'extra-condensed', 'condensed', 'normal', 'expanded', 'extra-expanded'] as const;

/** Resolves once the display face can be used on a canvas, or after it fails. */
const coverFontReady: Promise<void> =
  typeof document === 'undefined' || !document.fonts
    ? Promise.resolve()
    : Promise.all(WIDTHS.map((w) => document.fonts.load(`800 ${w} 80px "Anybody Variable"`, 'Project')))
        .then(() => undefined)
        .catch(() => undefined);

const pictures = new Map<string, HTMLImageElement>();

/** Resolves once the lettering and the pictures of all covers can be drawn. A picture that fails leaves the drawn cover. */
export const coversReady: Promise<unknown> = Promise.all([
  coverFontReady,
  ...projects.flatMap(({ image }) => {
    if (!image) return [];
    const picture = new Image();
    picture.src = `${import.meta.env.BASE_URL}${image}`;
    return picture.decode().then(() => pictures.set(image, picture)).catch(() => undefined);
  }),
]);

/** Split into at most three lines of similar length. */
function breakLines(text: string): string[] {
  const words = text.toUpperCase().split(/\s+/).filter(Boolean);
  const count = Math.min(words.length, words.length > 3 || text.length > 22 ? 3 : 2);
  if (count <= 1) return words;
  let best: string[] = [words.join(' ')];
  let bestScore = Infinity;
  const visit = (from: number, lines: string[]): void => {
    if (lines.length === count - 1) {
      const all = [...lines, words.slice(from).join(' ')];
      const score = Math.max(...all.map((l) => l.length));
      if (score < bestScore) {
        bestScore = score;
        best = all;
      }
      return;
    }
    for (let i = from + 1; i <= words.length - (count - 1 - lines.length); i++) visit(i, [...lines, words.slice(from, i).join(' ')]);
  };
  visit(0, []);
  return best;
}

interface Line {
  text: string;
  font: (scale: number) => string;
  cap: number;
  left: number;
}

/**
 * Sets every line to the full measure by picking the width of the face as well
 * as its size: long lines condense, short ones stretch.
 */
function drawTitle(g: CanvasRenderingContext2D, text: string, style: TitleStyle, h: number): void {
  const margin = 46;
  const measure = W - margin * 2;
  const room = h * style.share;
  const texts = breakLines(text);
  const gap = 20;
  const target = (room - gap * (texts.length - 1)) / texts.length;
  const lines = texts.map((line): Line => {
    let pick: Line | null = null;
    let miss = Infinity;
    for (const stretch of WIDTHS) {
      g.font = `800 ${stretch} 100px ${FAMILY}`;
      const m = g.measureText(line);
      const inkWidth = m.actualBoundingBoxLeft + m.actualBoundingBoxRight || 1;
      const size = (measure / inkWidth) * 100;
      const cap = (m.actualBoundingBoxAscent * size) / 100;
      const off = Math.abs(Math.log(cap / target));
      if (off < miss) {
        miss = off;
        pick = {
          text: line,
          font: (scale) => `800 ${stretch} ${size * scale}px ${FAMILY}`,
          cap,
          left: (m.actualBoundingBoxLeft * size) / 100,
        };
      }
    }
    return pick as unknown as Line;
  });
  const natural = lines.reduce((sum, l) => sum + l.cap, 0);
  const scale = Math.min(1, (room - gap * (lines.length - 1)) / natural);
  const total = natural * scale + gap * (lines.length - 1);
  let y = style.anchor === 'top' ? margin : h - margin - total;
  g.fillStyle = style.color;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  for (const line of lines) {
    y += line.cap * scale;
    g.font = line.font(scale);
    g.fillText(line.text, margin + line.left * scale, y);
    y += gap;
  }
}

/** Fills the cover with a picture. It carries no title: that stands right beside the slab. */
function drawPicture(g: CanvasRenderingContext2D, picture: HTMLImageElement, h: number): void {
  const scale = Math.max(W / picture.naturalWidth, h / picture.naturalHeight);
  const pw = picture.naturalWidth * scale;
  const ph = picture.naturalHeight * scale;
  g.drawImage(picture, (W - pw) / 2, (h - ph) / 2, pw, ph);
}

let grainTile: HTMLCanvasElement | null = null;

function grain(g: CanvasRenderingContext2D, width: number, height: number): void {
  if (!grainTile) {
    grainTile = document.createElement('canvas');
    grainTile.width = grainTile.height = 160;
    const t = grainTile.getContext('2d');
    if (!t) return;
    const image = t.createImageData(160, 160);
    const random = seeded(7);
    for (let i = 0; i < image.data.length; i += 4) {
      image.data.fill(random() > 0.5 ? 255 : 0, i, i + 3);
      image.data[i + 3] = random() * 17;
    }
    t.putImageData(image, 0, 0);
  }
  const pattern = g.createPattern(grainTile, 'repeat');
  if (!pattern) return;
  g.fillStyle = pattern;
  g.fillRect(0, 0, width, height);
}

/** Paints a project's cover, `size` pixels wide, at the proportions of the glass slab. */
export function drawCover(project: Project, index: number, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(size);
  canvas.height = Math.round(size / COVER_ASPECT);
  const g = canvas.getContext('2d');
  if (!g) return canvas;
  const art = ARTWORKS[((index % ARTWORKS.length) + ARTWORKS.length) % ARTWORKS.length];
  const h = W / COVER_ASPECT;
  const k = canvas.width / W;
  g.scale(k, k);
  const picture = project.image && pictures.get(project.image);
  if (picture) {
    drawPicture(g, picture, h);
    return canvas;
  }
  g.save();
  art.paint(g, h, hashString(project.id) + index);
  g.restore();
  drawTitle(g, projectTitle(project), art.title, h);
  g.setTransform(1, 0, 0, 1, 0, 0);
  grain(g, canvas.width, canvas.height);
  return canvas;
}
