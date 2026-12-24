import { expand, RESETS, split } from './css-expand';

/**
 * The website's CSS on the phone. Each style file registers its rules here (site/tools/css.js makes
 * them from the website's own files); `resolve()` answers what an element of a page looks like: the
 * matching rules in cascade order, variables and inheritance included, as a browser does it.
 *
 * Results are kept per parent, so the 2nd to 200th salon card costs one map lookup per element.
 */
export type Theme = 'designed' | 'light' | 'dark';
export interface Env {
  width: number;
  height: number;
  theme: Theme;
  lang: 'EN' | 'HI' | 'HINGLISH';
  /** Variables set by the page's own code. */
  vars?: Record<string, string>;
  /** Width of the nearest "container-type" box. */
  box?: number;
}

interface Compound {
  t?: string;
  c?: string[];
  a?: Array<[string, string?, string?]>;
  p?: Array<[string, string?]>;
  n?: Selector[];
  h?: Selector[];
  e?: string;
}
type Selector = Array<Compound | string>;
interface Range { min?: number; max?: number; minH?: number; maxH?: number }
type Condition = { m?: Range[]; c?: Range[] };
type RawRule = [Selector, number, string[], Condition[]];
interface Rule { selector: Selector; weight: number; order: number; decls: string[]; when: Condition[] }

/** Where an element stands among its brothers (for :first-child, "a + b" and so on). */
export interface Place {
  index: number;
  count: number;
  typeIndex: number;
  typeCount: number;
  before: ReadonlyArray<{ tag: string; classes: string[] } | null>;
}

export interface TextState {
  color: string;
  size: number;
  weight: number;
  face: 'display' | 'body' | 'system' | 'mono' | 'serif';
  italic: boolean;
  /** Line height: a factor of the size, px, or the font's own. */
  line: { ratio: number } | { px: number } | null;
  spacing: number;
  align: 'left' | 'right' | 'center' | 'justify';
  transform: string;
  decoration: string;
  space: string;
  tabular: boolean;
  bullets: string;
  hidden: boolean;
}

export interface Node {
  tag: string;
  classes: string[];
  attrs: Record<string, string>;
  place: Place | null;
  pseudo: string;
  parent: Node | null;
  css: Record<string, string>;
  vars: Record<string, string | null>;
  text: TextState;
  env: Env;
  kids: Map<string, Node>;
  /** Filled in by layout.ts / element.tsx on first use. */
  memo: Record<string, unknown>;
}

const byClass = new Map<string, Rule[]>();
const byTag = new Map<string, Rule[]>();
const anywhere: Rule[] = [];
const attributes = new Set<string>();
const placed = new Set<string>();
/** Classes and tags with a ":has()" rule, and what those rules look for. */
const looksInside = new Map<string, Selector[]>();
const hasKey = (s: Selector) => `:has ${JSON.stringify(s)}`;
/** Classes and tags with a ::before or ::after of their own. */
const decorated = new Set<string>();
let anyPlaced = false;
let order = 0;

const PLACE = /^(first|last|only|nth)-/;

function scan(selector: Selector): void {
  selector.forEach((part, i) => {
    if (typeof part === 'string') return;
    for (const [name] of part.a ?? []) attributes.add(name);
    for (const inner of [...(part.n ?? []), ...(part.h ?? [])]) scan(inner);
    const sought = [...(part.h ?? []), ...(part.n ?? []).flatMap((s) => (s[0] as Compound).h ?? [])];
    const name = part.c?.[0] ?? part.t;
    if (sought.length && name) looksInside.set(name, [...(looksInside.get(name) ?? []), ...sought]);
    const next = selector[i + 1];
    if (part.p?.some(([name]) => PLACE.test(name)) || next === '+' || next === '~') {
      if (part.c) placed.add(part.c[0]);
      else if (part.t) placed.add(part.t);
      else anyPlaced = true;
    }
  });
}

export function register(rules: RawRule[]): void {
  for (const [selector, weight, decls, when] of rules) {
    const rule: Rule = { selector, weight, order: order++, decls, when };
    scan(selector);
    const subject = selector[0] as Compound;
    if (subject.e === 'before' || subject.e === 'after') decorated.add(subject.c?.[0] ?? subject.t ?? '*');
    const [map, key] = subject.c ? [byClass, subject.c[0]] : subject.t ? [byTag, subject.t] : [null, ''];
    if (!map) anywhere.push(rule);
    else if (map.has(key)) map.get(key)!.push(rule);
    else map.set(key, [rule]);
  }
}

/** Attribute names some rule looks at; the others need not be compared. */
export const isStyledAttribute = (name: string): boolean => attributes.has(name);
export const needsPlace = (tag: string, classes: string[]): boolean => anyPlaced || placed.has(tag) || classes.some((c) => placed.has(c));

// ---------- matching ----------
function nth(formula: string, position: number): boolean {
  if (formula === 'odd') return position % 2 === 1;
  if (formula === 'even') return position % 2 === 0;
  const m = /^([+-]?\d*)n([+-]\d+)?$/.exec(formula);
  if (!m) return Number(formula) === position;
  const a = m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : Number(m[1]);
  const b = Number(m[2] ?? 0);
  return a === 0 ? position === b : (position - b) % a === 0 && (position - b) / a >= 0;
}

export type Subject = Pick<Node, 'tag' | 'classes' | 'attrs' | 'place' | 'pseudo' | 'parent'>;

function pseudoHolds([name, argument]: [string, string?], n: Subject): boolean {
  const at = n.place;
  switch (name) {
    case 'first-child': return !at || at.index === 0;
    case 'last-child': return !at || at.index === at.count - 1;
    case 'only-child': return !at || at.count === 1;
    case 'nth-child': return nth(argument!, (at?.index ?? 0) + 1);
    case 'nth-last-child': return nth(argument!, at ? at.count - at.index : 1);
    case 'first-of-type': return !at || at.typeIndex === 0;
    case 'last-of-type': return !at || at.typeIndex === at.typeCount - 1;
    case 'nth-of-type': return nth(argument!, (at?.typeIndex ?? 0) + 1);
    case 'root': return n.tag === 'html';
    case 'disabled': return 'disabled' in n.attrs;
    case 'enabled': return !('disabled' in n.attrs);
    case 'checked': return 'checked' in n.attrs;
    case 'empty': return 'data-empty' in n.attrs;
    case 'link': case 'any-link': return n.tag === 'a';
    case 'placeholder-shown': return 'data-placeholder' in n.attrs;
    case 'open': return 'open' in n.attrs;
    default: return false;
  }
}

function attributeHolds([name, op, wanted]: [string, string?, string?], n: Subject): boolean {
  const value = name === 'class' ? n.classes.join(' ') : n.attrs[name];
  if (value === undefined) return false;
  switch (op) {
    case undefined: return true;
    case '=': return value === wanted;
    case '~=': return value.split(' ').includes(wanted!);
    case '|=': return value === wanted || value.startsWith(`${wanted}-`);
    case '^=': return value.startsWith(wanted!);
    case '$=': return value.endsWith(wanted!);
    default: return value.includes(wanted!);
  }
}

function holds(c: Compound, n: Subject): boolean {
  if ((c.e ?? '') !== n.pseudo) return false;
  if (c.t && c.t !== n.tag) return false;
  if (c.c) for (const name of c.c) if (!n.classes.includes(name)) return false;
  if (c.a) for (const a of c.a) if (!attributeHolds(a, n)) return false;
  if (c.p) for (const p of c.p) if (!pseudoHolds(p, n)) return false;
  if (c.n) for (const inner of c.n) if (matches(inner, n)) return false;
  return !c.h || c.h.some((s) => hasKey(s) in n.attrs);
}

/** A brother written as an own component is unknown here; it counts as "one like me", the usual ".row + .row". */
function brother(c: Compound, known: { tag: string; classes: string[] } | null, n: Subject): boolean {
  const like = known ?? { tag: n.tag, classes: n.classes };
  return holds(c, { ...like, attrs: {}, place: null, pseudo: '', parent: n.parent });
}

function matches(selector: Selector, node: Subject, from = 0): boolean {
  if (!holds(selector[from] as Compound, node)) return false;
  if (from === selector.length - 1) return true;
  const combinator = selector[from + 1] as string;
  if (combinator === '+' || combinator === '~') {
    const before = node.place?.before ?? [];
    const candidates = combinator === '+' ? before.slice(-1) : before;
    const next = selector[from + 2] as Compound;
    if (!candidates.some((b) => brother(next, b, node))) return false;
    if (from + 2 === selector.length - 1) return true;
    // ".list > .a + .b": go on from the common parent.
    if (!node.parent) return false;
    return selector[from + 3] === '>' ? matches(selector, node.parent, from + 4) : climb(selector, node.parent, from + 4);
  }
  if (!node.parent) return false;
  return combinator === '>' ? matches(selector, node.parent, from + 2) : climb(selector, node.parent, from + 2);
}

function climb(selector: Selector, node: Subject | null, from: number): boolean {
  for (let n = node; n; n = n.parent) if (matches(selector, n, from)) return true;
  return false;
}

const inRange = (r: Range, width: number, height: number) =>
  (r.min === undefined || width >= r.min) && (r.max === undefined || width <= r.max) && (r.minH === undefined || height >= r.minH) && (r.maxH === undefined || height <= r.maxH);

function applies(rule: Rule, env: Env): boolean {
  return rule.when.every(({ m, c }) => (m ? m.some((r) => inRange(r, env.width, env.height)) : c!.some((r) => inRange(r, env.box ?? env.width - 32, env.height))));
}

// ---------- variables ----------
export function substitute(value: string, vars: Record<string, string | null>, depth = 0): string | null {
  let start = value.indexOf('var(');
  if (start === -1 || depth > 24) return value;
  let out = value;
  while (start !== -1) {
    let level = 0;
    let end = start + 3;
    for (; end < out.length; end++) {
      if (out[end] === '(') level++;
      if (out[end] === ')' && --level === 0) break;
    }
    const inner = out.slice(start + 4, end);
    const comma = inner.indexOf(',');
    const name = (comma === -1 ? inner : inner.slice(0, comma)).trim();
    const own = vars[name];
    const found = own ?? (comma === -1 ? null : substitute(inner.slice(comma + 1).trim(), vars, depth + 1));
    if (found === null || found === undefined) return null;
    out = out.slice(0, start) + found + out.slice(end + 1);
    start = out.indexOf('var(', start + found.length);
  }
  return out.trim();
}

// ---------- colours ----------
const NAMED: Record<string, [number, number, number, number]> = {
  transparent: [0, 0, 0, 0], white: [255, 255, 255, 1], black: [0, 0, 0, 1], red: [255, 0, 0, 1], green: [0, 128, 0, 1], gray: [128, 128, 128, 1], grey: [128, 128, 128, 1], silver: [192, 192, 192, 1],
};
export function rgba(color: string): [number, number, number, number] | null {
  const c = color.trim().toLowerCase();
  if (NAMED[c]) return NAMED[c];
  let m = /^#([0-9a-f]{3,8})$/.exec(c);
  if (m) {
    const h = m[1].length <= 4 ? [...m[1]].map((x) => x + x).join('') : m[1];
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  m = /^rgba?\(([^)]+)\)$/.exec(c);
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map((v) => (v.endsWith('%') ? parseFloat(v) / 100 : parseFloat(v)));
    return [p[0], p[1], p[2], p[3] ?? 1];
  }
  return null;
}
export const cssColor = ([r, g, b, a]: number[]): string => `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Math.round(a * 1000) / 1000})`;

/** color-mix(in srgb, A 40%, B): the phone has no such function. */
function mixColors(value: string): string {
  let at = value.indexOf('color-mix(');
  let out = value;
  while (at !== -1) {
    let level = 0;
    let end = at + 9;
    for (; end < out.length; end++) {
      if (out[end] === '(') level++;
      if (out[end] === ')' && --level === 0) break;
    }
    const [, first, second] = split(out.slice(at + 10, end), ',');
    const part = (text: string) => {
      const m = /^([\s\S]*?)\s*([\d.]+)%$/.exec(text.trim());
      return { color: rgba(m ? m[1] : text), share: m ? Number(m[2]) / 100 : null };
    };
    const a = part(first ?? '');
    const b = part(second ?? '');
    const share = a.share ?? (b.share === null ? 0.5 : 1 - b.share);
    let mixed = 'transparent';
    if (a.color && b.color) {
      const alpha = a.color[3] * share + b.color[3] * (1 - share);
      const channel = (i: number) => (alpha === 0 ? 0 : (a.color![i] * a.color![3] * share + b.color![i] * b.color![3] * (1 - share)) / alpha);
      mixed = cssColor([channel(0), channel(1), channel(2), alpha]);
    }
    out = out.slice(0, at) + mixed + out.slice(end + 1);
    at = out.indexOf('color-mix(', at + mixed.length);
  }
  return out;
}

export const isColor = (v: string): boolean => /^(#|rgba?\(|hsla?\()/i.test(v) || v.toLowerCase() in NAMED || v.toLowerCase() === 'currentcolor';

// ---------- lengths ----------
/** px + percent: what "calc(100% - 32px)" is made of. */
export interface Length { px: number; pct: number }
type Parsed = Length | { fn: 'min' | 'max'; args: Parsed[] };
export const isPlain = (v: Parsed): v is Length => 'px' in v;

export function parseLength(value: string, em: number, env: Env): Parsed | null {
  const v = value.trim();
  if (/^[+-]?0+(\.0+)?$/.test(v)) return { px: 0, pct: 0 };
  const m = /^([+-]?[\d.]+)(px|rem|em|vw|vh|dvh|svh|lvh|vmin|vmax|cqw|cqi|cqh|ch|pt|%)$/i.exec(v);
  if (m) {
    const n = Number(m[1]);
    const unit = m[2].toLowerCase();
    if (unit === '%') return { px: 0, pct: n };
    const scale: Record<string, number> = {
      px: 1, rem: 16, em, vw: env.width / 100, vh: env.height / 100, dvh: env.height / 100, svh: env.height / 100, lvh: env.height / 100,
      vmin: Math.min(env.width, env.height) / 100, vmax: Math.max(env.width, env.height) / 100,
      // Until its container is known: as wide as the page inside its margins.
      cqw: (env.box ?? env.width - 32) / 100, cqi: (env.box ?? env.width - 32) / 100, cqh: env.height / 100, ch: em * 0.58, pt: 4 / 3,
    };
    return { px: n * scale[unit], pct: 0 };
  }
  const f = /^(calc|min|max|clamp|env)\(([\s\S]*)\)$/.exec(v);
  if (f) {
    if (f[1] === 'env') return { px: 0, pct: 0 };
    if (f[1] === 'calc') return sum(f[2], em, env);
    const args = split(f[2], ',').map((a) => sum(a, em, env));
    if (args.some((a) => a === null)) return null;
    const list = args as Parsed[];
    if (list.every((a) => isPlain(a) && a.pct === 0)) {
      const n = list.map((a) => (a as Length).px);
      return { px: f[1] === 'min' ? Math.min(...n) : f[1] === 'max' ? Math.max(...n) : Math.min(Math.max(n[1], n[0]), n[2]), pct: 0 };
    }
    if (f[1] === 'clamp') return { fn: 'max', args: [list[0], { fn: 'min', args: [list[1], list[2]] }] };
    return { fn: f[1] as 'min' | 'max', args: list };
  }
  return null;
}

/** "100% - 2 * 16px" */
function sum(text: string, em: number, env: Env): Parsed | null {
  const t = text.trim();
  const terms: Array<{ sign: number; text: string }> = [];
  let depth = 0;
  let current = '';
  let sign = 1;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (depth === 0 && (ch === '+' || ch === '-') && /\s/.test(t[i - 1] ?? '') && /\s/.test(t[i + 1] ?? '')) {
      terms.push({ sign, text: current });
      current = '';
      sign = ch === '-' ? -1 : 1;
    } else current += ch;
  }
  terms.push({ sign, text: current });
  if (terms.length === 1) return product(terms[0].text, em, env);
  const total: Length = { px: 0, pct: 0 };
  for (const term of terms) {
    const v = product(term.text, em, env);
    if (!v || !isPlain(v)) return null;
    total.px += term.sign * v.px;
    total.pct += term.sign * v.pct;
  }
  return total;
}
function product(text: string, em: number, env: Env): Parsed | null {
  const factors: string[] = [];
  const ops: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of text.trim()) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (depth === 0 && (ch === '*' || ch === '/')) { factors.push(current); ops.push(ch); current = ''; } else current += ch;
  }
  factors.push(current);
  const read = (s: string): Parsed | number | null => {
    const v = s.trim();
    if (/^[+-]?[\d.]+$/.test(v)) return Number(v);
    if (/^\([\s\S]*\)$/.test(v)) return sum(v.slice(1, -1), em, env);
    return parseLength(v, em, env);
  };
  if (factors.length === 1) {
    const only = read(factors[0]);
    return typeof only === 'number' ? { px: only, pct: 0 } : only;
  }
  let value: Length | null = null;
  let scale = 1;
  for (let i = 0; i < factors.length; i++) {
    const f = read(factors[i]);
    if (f === null) return null;
    if (typeof f === 'number') scale = i > 0 && ops[i - 1] === '/' ? scale / f : scale * f;
    else if (isPlain(f) && !value) value = f;
    else return null;
  }
  return value ? { px: value.px * scale, pct: value.pct * scale } : { px: scale, pct: 0 };
}

/** In px; percentages count against `base` when it is given. */
export function toPx(value: string | undefined, em: number, env: Env, base?: number): number | undefined {
  if (value === undefined) return undefined;
  const parsed = parseLength(value, em, env);
  const read = (v: Parsed): number | undefined => {
    if (isPlain(v)) return v.pct === 0 ? v.px : base === undefined ? undefined : v.px + (v.pct * base) / 100;
    const args = v.args.map(read);
    if (args.includes(undefined)) return undefined;
    return (v.fn === 'min' ? Math.min : Math.max)(...(args as number[]));
  };
  const n = parsed && read(parsed);
  return n === undefined || n === null || Number.isNaN(n) ? undefined : Math.round(n * 100) / 100;
}

// ---------- the browser's own defaults ----------
const CONTROL = { 'font-size': '13.333px', 'font-weight': '400', 'font-family': 'system', 'line-height': 'normal', 'letter-spacing': 'normal', 'text-transform': 'none' };
function outline(line: string) { return Object.fromEntries(['top', 'right', 'bottom', 'left'].map((side) => [`border-${side}`, line])); }
const FIELD = { ...outline('1px solid #767676'), 'text-align': 'left', color: '#000000', 'background-color': '#ffffff' };
const DEFAULTS: Record<string, Record<string, string>> = {
  strong: { 'font-weight': '700' }, b: { 'font-weight': '700' }, em: { 'font-style': 'italic' }, i: { 'font-style': 'italic' }, cite: { 'font-style': 'italic' }, address: { 'font-style': 'italic' },
  small: { 'font-size': '0.8333em' }, sup: { 'font-size': '0.8333em' }, sub: { 'font-size': '0.8333em' },
  h1: { 'font-size': '2em', 'font-weight': '700' }, h2: { 'font-size': '1.5em', 'font-weight': '700' }, h3: { 'font-size': '1.17em', 'font-weight': '700' },
  h4: { 'font-weight': '700' }, h5: { 'font-size': '0.83em', 'font-weight': '700' }, h6: { 'font-size': '0.67em', 'font-weight': '700' },
  u: { 'text-decoration': 'underline' }, ins: { 'text-decoration': 'underline' }, s: { 'text-decoration': 'line-through' }, del: { 'text-decoration': 'line-through' },
  code: { 'font-family': 'monospace', 'font-size': '13px' }, pre: { 'font-family': 'monospace', 'font-size': '13px', 'white-space': 'pre' }, kbd: { 'font-family': 'monospace' },
  th: { 'font-weight': '700', 'text-align': 'center' }, mark: { 'background-color': '#ffff00', color: '#000000' },
  button: {
    ...CONTROL, ...outline('2px solid #767676'), 'text-align': 'center', color: '#000000', 'background-color': '#efefef',
  },
  input: { ...CONTROL, ...FIELD }, select: { ...CONTROL, ...FIELD },
  textarea: { ...CONTROL, ...FIELD, 'font-family': 'monospace', 'white-space': 'pre-wrap' },
  hr: { 'border-top': '1px solid #808080' }, fieldset: { ...outline('2px solid #c0c0c0') },
  option: { 'font-weight': '400' }, summary: { 'list-style-type': 'disclosure' },
};

const START: TextState = {
  color: '#000000', size: 16, weight: 400, face: 'body', italic: false, line: null, spacing: 0, align: 'left', transform: 'none',
  decoration: 'none', space: 'normal', tabular: false, bullets: 'disc', hidden: false,
};
const FONT_SIZES: Record<string, number> = { 'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32 };

function textState(css: Record<string, string>, up: TextState, env: Env, tag: string): TextState {
  const t = { ...up };
  const own = (p: string) => (css[p] === undefined || css[p] === 'inherit' || css[p] === 'unset' ? undefined : css[p]);
  const size = own('font-size');
  if (size) t.size = FONT_SIZES[size] ?? (size === 'smaller' ? up.size / 1.2 : size === 'larger' ? up.size * 1.2 : toPx(size, up.size, env, up.size)) ?? up.size;
  const weight = own('font-weight');
  if (weight) t.weight = weight === 'bold' || weight === 'bolder' ? 700 : weight === 'normal' || weight === 'initial' ? 400 : weight === 'lighter' ? 400 : Number(weight) || up.weight;
  const family = own('font-family');
  if (family) t.face = /fraunces/i.test(family) ? 'display' : /work sans/i.test(family) ? 'body' : /mono/i.test(family) ? 'mono' : /georgia|(^|[\s,])serif/i.test(family) ? 'serif' : 'system';
  const style = own('font-style');
  if (style) t.italic = style === 'italic' || style.startsWith('oblique');
  const line = own('line-height');
  if (line) {
    if (line === 'normal' || line === 'initial') t.line = null;
    else if (/^[\d.]+$/.test(line)) t.line = { ratio: Number(line) };
    else {
      const px = toPx(line, t.size, env, t.size);
      if (px !== undefined) t.line = { px };
    }
  }
  const spacing = own('letter-spacing');
  if (spacing) t.spacing = spacing === 'normal' ? 0 : toPx(spacing, t.size, env) ?? 0;
  const color = own('color');
  if (color && color.toLowerCase() !== 'currentcolor') t.color = color === 'initial' ? '#000000' : color;
  const align = own('text-align');
  if (align) t.align = align === 'start' || align === '-webkit-auto' || align === 'initial' ? 'left' : align === 'end' ? 'right' : (align as TextState['align']);
  t.transform = own('text-transform') ?? up.transform;
  const decoration = own('text-decoration');
  if (decoration !== undefined) t.decoration = /line-through/.test(decoration) ? 'line-through' : /underline/.test(decoration) ? 'underline' : 'none';
  else if (/^(button|input|select|textarea)$/.test(tag)) t.decoration = 'none';
  t.space = own('white-space') ?? up.space;
  const numeric = own('font-variant-numeric');
  if (numeric) t.tabular = /tabular/.test(numeric);
  t.bullets = own('list-style-type') ?? (tag === 'ol' ? 'decimal' : tag === 'ul' ? 'disc' : up.bullets);
  const visibility = own('visibility');
  if (visibility) t.hidden = visibility !== 'visible';
  return t;
}

// ---------- resolve ----------
const NONE: string[] = [];
export function classList(className: unknown): string[] {
  return typeof className === 'string' && className ? className.split(/\s+/).filter((c, i, all) => c && c !== 'undefined' && all.indexOf(c) === i) : NONE;
}

export interface Ask {
  tag: string;
  classes?: string[];
  attrs?: Record<string, string>;
  style?: Record<string, unknown>;
  place?: Place | null;
  /** Is there an element inside for which this holds? Asked only for ":has()" rules. */
  holdsInside?: (test: (inner: Subject) => boolean) => boolean;
}

const UNITLESS = new Set(['opacity', 'z-index', 'flex-grow', 'flex-shrink', 'flex', 'font-weight', 'line-height', 'order', 'line-clamp', 'aspect-ratio', 'grid-column', 'grid-row', 'column-count', 'columns']);
const kebab = (name: string) => (name.startsWith('--') ? name : name.replace(/^(Webkit|Moz|ms)/, (v) => `-${v.toLowerCase()}`).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));

export function resolve(parent: Node | null, ask: Ask, env: Env = parent!.env): Node {
  const classes = ask.classes ?? NONE;
  let attrs = ask.attrs ?? {};
  if (ask.holdsInside && looksInside.size) {
    for (const name of [ask.tag, ...classes]) for (const s of looksInside.get(name) ?? []) if (ask.holdsInside((inner) => matches(s, inner))) attrs = { ...attrs, [hasKey(s)]: '' };
  }
  const place = ask.place && needsPlace(ask.tag, classes) ? ask.place : null;
  let key = '';
  if (parent) {
    key = `${ask.tag}|${classes.join(' ')}`;
    for (const name in attrs) key += `|${name}=${attrs[name]}`;
    if (ask.style) key += `|${JSON.stringify(ask.style)}`;
    if (place) key += `|${place.index}/${place.count}/${place.typeIndex}/${place.typeCount}/${place.before.map((b) => (b ? `${b.tag}.${b.classes[0] ?? ''}` : '?')).join()}`;
    const known = parent.kids.get(key);
    if (known) return known;
  }
  const node = build({ tag: ask.tag, classes, attrs, place, pseudo: '', parent }, parent, ask.style, env);
  parent?.kids.set(key, node);
  return node;
}

/** The ::before / ::after box of an element, or null when the website draws none. */
export function pseudoOf(host: Node, pseudo: 'before' | 'after' | 'placeholder'): Node | null {
  const known = host.memo[pseudo] as Node | null | undefined;
  if (known !== undefined) return known;
  let node: Node | null = null;
  if (pseudo === 'placeholder' || decorated.has(host.tag) || decorated.has('*') || host.classes.some((c) => decorated.has(c))) {
    node = build({ tag: host.tag, classes: host.classes, attrs: host.attrs, place: host.place, pseudo, parent: host.parent }, host, undefined, host.env);
    if (pseudo !== 'placeholder' && (node.css.content === undefined || /^(none|normal)$/.test(node.css.content))) node = null;
    else node.memo.host = host;
  }
  host.memo[pseudo] = node;
  return node;
}

function build(subject: Subject, up: Node | null, style: Record<string, unknown> | undefined, env: Env): Node {
  const { tag, classes, pseudo } = subject;
  const found: Rule[] = [];
  const collect = (rules: Rule[] | undefined) => {
    if (rules) for (const rule of rules) if (applies(rule, env) && matches(rule.selector, subject)) found.push(rule);
  };
  for (const c of classes) collect(byClass.get(c));
  collect(byTag.get(tag));
  collect(anywhere);
  found.sort((a, b) => a.weight - b.weight || a.order - b.order);

  const css: Record<string, string> = pseudo ? {} : { ...DEFAULTS[tag] };
  const set = (property: string, value: string) => {
    const cleared = RESETS[property];
    if (cleared) for (const p of cleared) delete css[p];
    css[property] = value;
  };
  let i = 0;
  // Rules marked !important (weight over a million) also win from style={{…}}.
  for (; i < found.length && found[i].weight < 1e6; i++) for (let d = 0; d < found[i].decls.length; d += 2) set(found[i].decls[d], found[i].decls[d + 1]);
  if (style) {
    for (const [name, raw] of Object.entries(style)) {
      if (raw === null || raw === undefined || raw === false) continue;
      const property = kebab(name);
      const value = typeof raw === 'number' && raw !== 0 && !UNITLESS.has(property) && !property.startsWith('--') ? `${raw}px` : String(raw);
      for (const [p, v] of expand(property, value)) set(p, v);
    }
  }
  for (; i < found.length; i++) for (let d = 0; d < found[i].decls.length; d += 2) set(found[i].decls[d], found[i].decls[d + 1]);

  let vars = up?.vars ?? {};
  const own = Object.keys(css).filter((p) => p.startsWith('--'));
  if (own.length) {
    vars = Object.create(vars) as Record<string, string | null>;
    const inherited = up?.vars ?? {};
    for (const p of own) vars[p] = css[p] === 'initial' ? null : css[p] === 'inherit' ? (inherited[p] ?? null) : css[p];
    // A variable that names itself means the outer one.
    for (const p of own) if (vars[p] !== null) vars[p] = substitute(vars[p]!, vars[p]!.includes(`var(${p}`) ? inherited : vars);
    for (const p of own) delete css[p];
  }
  for (const p of Object.keys(css)) {
    let value: string | null = css[p].includes('var(') ? substitute(css[p], vars) : css[p];
    if (value !== null && value.includes('color-mix(')) value = mixColors(value);
    if (value === null || value === '') delete css[p];
    else css[p] = value;
  }

  return { ...subject, css, vars, env, kids: new Map(), memo: {}, text: textState(css, up?.text ?? START, env, pseudo ? '' : tag) };
}

/** The page's <html> and <body> for one theme, language and screen size. */
export function rootNode(env: Env): Node {
  const attrs: Record<string, string> = { lang: env.lang === 'EN' ? 'en-IN' : env.lang === 'HI' ? 'hi-IN' : 'hi-Latn' };
  if (env.theme !== 'designed') attrs['data-theme'] = env.theme;
  const html = resolve(null, { tag: 'html', attrs, style: env.vars }, env);
  return resolve(html, { tag: 'body' });
}
