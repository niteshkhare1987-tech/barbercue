import { zlibSync } from 'fflate';
import { rgba } from './css';

/**
 * Draws the website's line icons and small drawings. The installed app has no SVG part, so the
 * shapes are painted here into a small PNG (kept for the whole session).
 */
export interface Shape {
  tag: string;
  a: Record<string, string>;
  /** Already worked out: 'none' or a colour. */
  fill: string;
  stroke: string;
  width: number;
  round: boolean;
  opacity: number;
  dash?: number[];
  move: Matrix;
}
export type Matrix = [number, number, number, number, number, number];
export const SAME: Matrix = [1, 0, 0, 1, 0, 0];
type Line = Array<[number, number]> & { closed?: boolean };

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
export function readTransform(value: string | undefined, up: Matrix): Matrix {
  let out = up;
  for (const [, name, inside] of (value ?? '').matchAll(/(\w+)\(([^)]*)\)/g)) {
    const n = inside.split(/[\s,]+/).filter(Boolean).map(Number);
    const angle = ((n[0] ?? 0) * Math.PI) / 180;
    if (name === 'translate') out = multiply(out, [1, 0, 0, 1, n[0], n[1] ?? 0]);
    else if (name === 'scale') out = multiply(out, [n[0], 0, 0, n[1] ?? n[0], 0, 0]);
    else if (name === 'rotate') {
      const turn: Matrix = [Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0];
      out = n.length > 1 ? multiply(multiply(multiply(out, [1, 0, 0, 1, n[1], n[2]]), turn), [1, 0, 0, 1, -n[1], -n[2]]) : multiply(out, turn);
    } else if (name === 'matrix') out = multiply(out, n as Matrix);
  }
  return out;
}

// ---------- outlines ----------
function curve(line: Line, [x0, y0]: [number, number], x1: number, y1: number, x2: number, y2: number, x: number, y: number, fine: number): void {
  const n = Math.min(24, Math.max(4, Math.ceil((Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x - x2, y - y2)) * fine)));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    line.push([u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y]);
  }
}

function arc(line: Line, [x1, y1]: [number, number], rx: number, ry: number, turn: number, large: boolean, sweep: boolean, x2: number, y2: number, fine: number): void {
  if (!rx || !ry || (x1 === x2 && y1 === y2)) { line.push([x2, y2]); return; }
  const phi = (turn * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const px = cos * dx + sin * dy;
  const py = -sin * dx + cos * dy;
  let a = Math.abs(rx);
  let b = Math.abs(ry);
  const size = (px * px) / (a * a) + (py * py) / (b * b);
  if (size > 1) { a *= Math.sqrt(size); b *= Math.sqrt(size); }
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (a * a * b * b - a * a * py * py - b * b * px * px) / (a * a * py * py + b * b * px * px)));
  const cx = (k * a * py) / b;
  const cy = (-k * b * px) / a;
  const mx = cos * cx - sin * cy + (x1 + x2) / 2;
  const my = sin * cx + cos * cy + (y1 + y2) / 2;
  const from = Math.atan2((py - cy) / b, (px - cx) / a);
  let by = Math.atan2((-py - cy) / b, (-px - cx) / a) - from;
  if (sweep && by < 0) by += 2 * Math.PI;
  if (!sweep && by > 0) by -= 2 * Math.PI;
  const n = Math.min(48, Math.max(3, Math.ceil(Math.abs(by) * Math.max(a, b) * fine)));
  for (let i = 1; i <= n; i++) {
    const t = from + (by * i) / n;
    line.push([mx + a * Math.cos(t) * cos - b * Math.sin(t) * sin, my + a * Math.cos(t) * sin + b * Math.sin(t) * cos]);
  }
}

export function pathLines(d: string, fine: number): Line[] {
  const lines: Line[] = [];
  let line: Line = [];
  let at: [number, number] = [0, 0];
  let start: [number, number] = [0, 0];
  let control: [number, number] | null = null;
  let last = '';
  let i = 0;
  const skip = () => { while (i < d.length && /[\s,]/.test(d[i])) i++; };
  const number = () => { skip(); const m = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(d.slice(i, i + 32)); if (!m) { i = d.length; return 0; } i += m[0].length; return Number(m[0]); };
  const flag = () => { skip(); return d[i++] === '1'; };
  const more = () => { skip(); return i < d.length && /[\d.+-]/.test(d[i]); };
  while (i < d.length) {
    skip();
    if (i >= d.length) break;
    const command = d[i++];
    const c = command.toUpperCase();
    const own = command !== c;
    let first = true;
    if (c === 'Z') {
      line.closed = true;
      if (line.length) lines.push(line);
      line = [];
      at = start;
      last = c;
      continue;
    }
    while (first || more()) {
      const [ox, oy] = own ? at : [0, 0];
      if (c === 'M' && first) {
        if (line.length > 1) lines.push(line);
        at = [number() + ox, number() + oy];
        start = at;
        line = [at];
      } else {
        if (!line.length) line = [at];
        if (c === 'M' || c === 'L') { at = [number() + ox, number() + oy]; line.push(at); } else if (c === 'H') { at = [number() + ox, at[1]]; line.push(at); } else if (c === 'V') { at = [at[0], number() + oy]; line.push(at); } else if (c === 'C' || c === 'S') {
          const mirror: [number, number] = /[CS]/.test(last) && control ? [2 * at[0] - control[0], 2 * at[1] - control[1]] : at;
          const [x1, y1] = c === 'C' ? [number() + ox, number() + oy] : mirror;
          const x2 = number() + ox;
          const y2 = number() + oy;
          const to: [number, number] = [number() + ox, number() + oy];
          curve(line, at, x1, y1, x2, y2, to[0], to[1], fine);
          control = [x2, y2];
          at = to;
        } else if (c === 'Q' || c === 'T') {
          const mirror: [number, number] = /[QT]/.test(last) && control ? [2 * at[0] - control[0], 2 * at[1] - control[1]] : at;
          const q: [number, number] = c === 'Q' ? [number() + ox, number() + oy] : mirror;
          const to: [number, number] = [number() + ox, number() + oy];
          curve(line, at, at[0] + (2 / 3) * (q[0] - at[0]), at[1] + (2 / 3) * (q[1] - at[1]), to[0] + (2 / 3) * (q[0] - to[0]), to[1] + (2 / 3) * (q[1] - to[1]), to[0], to[1], fine);
          control = q;
          at = to;
        } else if (c === 'A') {
          const rx = number();
          const ry = number();
          const turn = number();
          const large = flag();
          const sweep = flag();
          const to: [number, number] = [number() + ox, number() + oy];
          arc(line, at, rx, ry, turn, large, sweep, to[0], to[1], fine);
          at = to;
        } else { i = d.length; }
      }
      last = c;
      first = false;
    }
  }
  if (line.length) lines.push(line);
  return lines;
}

function outlines(shape: Shape, fine: number): Line[] {
  const n = (name: string, other = 0) => (shape.a[name] === undefined ? other : parseFloat(shape.a[name]));
  const closed = (line: Line): Line => { line.closed = true; return line; };
  switch (shape.tag) {
    case 'path': return pathLines(shape.a.d ?? '', fine);
    case 'line': return [[[n('x1'), n('y1')], [n('x2'), n('y2')]]];
    case 'polyline': case 'polygon': {
      const v = (shape.a.points ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
      const line: Line = [];
      for (let i = 0; i + 1 < v.length; i += 2) line.push([v[i], v[i + 1]]);
      return [shape.tag === 'polygon' ? closed(line) : line];
    }
    case 'circle': case 'ellipse': {
      const rx = shape.tag === 'circle' ? n('r') : n('rx');
      const ry = shape.tag === 'circle' ? n('r') : n('ry');
      const count = Math.min(72, Math.max(12, Math.ceil(2 * Math.PI * Math.max(rx, ry) * fine)));
      return [closed(Array.from({ length: count }, (_, i) => [n('cx') + rx * Math.cos((2 * Math.PI * i) / count), n('cy') + ry * Math.sin((2 * Math.PI * i) / count)] as [number, number]))];
    }
    case 'rect': {
      const [x, y, w, h] = [n('x'), n('y'), n('width'), n('height')];
      const rx = Math.min(n('rx', n('ry')), w / 2);
      const ry = Math.min(n('ry', rx), h / 2);
      if (!rx) return [closed([[x, y], [x + w, y], [x + w, y + h], [x, y + h]])];
      return pathLines(`M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`, fine);
    }
    default: return [];
  }
}

function dashed(line: Line, dash: number[]): Line[] {
  const out: Line[] = [];
  const points = line.closed ? [...line, line[0]] : line;
  const pattern = dash.length % 2 ? [...dash, ...dash] : dash;
  let k = 0;
  let left = pattern[0];
  let piece: Line = [points[0]];
  for (let i = 1; i < points.length; i++) {
    let [x, y] = points[i - 1];
    const [tx, ty] = points[i];
    let length = Math.hypot(tx - x, ty - y);
    while (length > left && out.length < 400) {
      x += ((tx - x) * left) / length;
      y += ((ty - y) * left) / length;
      length -= left;
      if (k % 2 === 0) out.push([...piece, [x, y]]);
      piece = [[x, y]];
      k = (k + 1) % pattern.length;
      left = pattern[k] || 0.01;
    }
    left -= length;
    piece.push([tx, ty]);
  }
  if (k % 2 === 0 && piece.length > 1) out.push(piece);
  return out;
}

// ---------- painting ----------
function fillCoverage(lines: Line[], w: number, h: number, evenOdd: boolean): Float32Array {
  const cover = new Float32Array(w * h);
  const edges: Array<[number, number, number, number, number]> = [];
  for (const line of lines) for (let i = 0; i < line.length; i++) {
    const [x0, y0] = line[i];
    const [x1, y1] = line[(i + 1) % line.length];
    if (y0 !== y1) edges.push(y0 < y1 ? [x0, y0, x1, y1, 1] : [x1, y1, x0, y0, -1]);
  }
  const SUB = 4;
  for (let row = 0; row < h; row++) for (let sub = 0; sub < SUB; sub++) {
    const y = row + (sub + 0.5) / SUB;
    const hits: Array<[number, number]> = [];
    for (const [x0, y0, x1, y1, way] of edges) if (y >= y0 && y < y1) hits.push([x0 + ((x1 - x0) * (y - y0)) / (y1 - y0), way]);
    if (hits.length < 2) continue;
    hits.sort((a, b) => a[0] - b[0]);
    let wind = 0;
    for (let i = 0; i + 1 < hits.length; i++) {
      wind += evenOdd ? 1 : hits[i][1];
      if (evenOdd ? wind % 2 === 0 : wind === 0) continue;
      const from = Math.max(0, hits[i][0]);
      const to = Math.min(w, hits[i + 1][0]);
      for (let x = Math.floor(from); x < to; x++) cover[row * w + x] += Math.max(0, Math.min(to, x + 1) - Math.max(from, x)) / SUB;
    }
  }
  return cover;
}

function strokeCoverage(lines: Line[], w: number, h: number, half: number, round: boolean): Float32Array {
  const far = new Float32Array(w * h).fill(1e6);
  const reach = half + 1;
  for (const line of lines) {
    const count = line.closed ? line.length : line.length - 1;
    if (line.length === 1 && round) line.push(line[0]);
    for (let i = 0; i < Math.max(count, line.length === 2 ? 1 : 0); i++) {
      const [x0, y0] = line[i];
      const [x1, y1] = line[(i + 1) % line.length];
      const dx = x1 - x0;
      const dy = y1 - y0;
      const length = dx * dx + dy * dy;
      const flatStart = !round && !line.closed && i === 0;
      const flatEnd = !round && !line.closed && i === count - 1;
      const left = Math.max(0, Math.floor(Math.min(x0, x1) - reach));
      const right = Math.min(w - 1, Math.ceil(Math.max(x0, x1) + reach));
      const top = Math.max(0, Math.floor(Math.min(y0, y1) - reach));
      const bottom = Math.min(h - 1, Math.ceil(Math.max(y0, y1) + reach));
      for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
        const px = x + 0.5 - x0;
        const py = y + 0.5 - y0;
        const t = length ? (px * dx + py * dy) / length : 0;
        const k = t < 0 ? 0 : t > 1 ? 1 : t;
        let d = Math.hypot(px - k * dx, py - k * dy);
        if (flatStart && t < 0) d = half - t * Math.sqrt(length);
        else if (flatEnd && t > 1) d = half + (t - 1) * Math.sqrt(length);
        const at = y * w + x;
        if (d < far[at]) far[at] = d;
      }
    }
  }
  for (let i = 0; i < far.length; i++) far[i] = Math.min(1, Math.max(0, half + 0.5 - far[i]));
  return far;
}

/** @returns a data: address of a PNG of `width` x `height` device pixels. */
export function paint(shapes: Shape[], box: [number, number, number, number], width: number, height: number): string {
  const pixels = new Uint8Array(width * height * 4);
  const scale = Math.min(width / box[2], height / box[3]);
  const fit: Matrix = [scale, 0, 0, scale, (width - box[2] * scale) / 2 - box[0] * scale, (height - box[3] * scale) / 2 - box[1] * scale];
  const blend = (cover: Float32Array, color: string, opacity: number) => {
    const c = rgba(color);
    if (!c) return;
    for (let i = 0; i < cover.length; i++) {
      const a = Math.min(1, cover[i]) * c[3] * opacity;
      if (a <= 0.002) continue;
      const at = i * 4;
      const under = pixels[at + 3] / 255;
      const all = a + under * (1 - a);
      for (let k = 0; k < 3; k++) pixels[at + k] = Math.round((c[k] * a + pixels[at + k] * under * (1 - a)) / all);
      pixels[at + 3] = Math.round(all * 255);
    }
  };
  for (const shape of shapes) {
    const m = multiply(fit, shape.move);
    const grow = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
    const lines = outlines(shape, grow / 2.5).map((line) => Object.assign(line.map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]] as [number, number]), { closed: line.closed }) as Line);
    if (shape.fill !== 'none' && shape.tag !== 'line') blend(fillCoverage(lines, width, height, shape.a['fill-rule'] === 'evenodd'), shape.fill, shape.opacity);
    if (shape.stroke !== 'none' && shape.width > 0) blend(strokeCoverage(shape.dash ? lines.flatMap((l) => dashed(l, shape.dash!.map((d) => d * grow))) : lines, width, height, (shape.width * grow) / 2, shape.round), shape.stroke, shape.opacity);
  }
  return `data:image/png;base64,${base64(png(pixels, width, height))}`;
}

// ---------- PNG ----------
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function png(pixels: Uint8Array, width: number, height: number): Uint8Array {
  const raw = new Uint8Array((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) raw.set(pixels.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  const number = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (name: string, data: ArrayLike<number>) => {
    const body = new Uint8Array(data.length + 4);
    for (let i = 0; i < 4; i++) body[i] = name.charCodeAt(i);
    body.set(data, 4);
    let c = 0xffffffff;
    for (const b of body) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
    return [number(data.length), body, number((c ^ 0xffffffff) >>> 0)];
  };
  const parts = [[137, 80, 78, 71, 13, 10, 26, 10], ...chunk('IHDR', [...number(width), ...number(height), 8, 6, 0, 0, 0]), ...chunk('IDAT', zlibSync(raw, { level: 6 })), ...chunk('IEND', [])];
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function base64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += LETTERS[n >> 18] + LETTERS[(n >> 12) & 63] + (i + 1 < bytes.length ? LETTERS[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? LETTERS[n & 63] : '=');
  }
  return out;
}
