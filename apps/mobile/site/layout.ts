import { PixelRatio, Platform, type TextStyle, type ViewStyle } from 'react-native';
import { cssColor, isColor, isPlain, parseLength, rgba, toPx, type Length, type Node, type TextState } from './css';
import { split } from './css-expand';

/** Turns what css.ts found for an element into React Native styles, the way a browser lays it out. */
type Style = Record<string, unknown>;

// ---------- display ----------
const INLINE = new Set('a abbr b bdi br cite code data del dfn em i ins kbd label mark output q s samp small span strong sub sup time u var'.split(' '));
const INLINE_BLOCK = new Set('img svg video audio canvas button input select textarea progress meter'.split(' '));
const HIDDEN = new Set('head script style title meta link option optgroup datalist template noscript col colgroup'.split(' '));
const TABLE: Record<string, string> = { table: 'table', thead: 'table-group', tbody: 'table-group', tfoot: 'table-group', tr: 'table-row', td: 'table-cell', th: 'table-cell', caption: 'block' };

function ownDisplay(node: Node): string {
  const { css, tag, attrs } = node;
  if ('data-left-out' in attrs) return 'none';
  if (css.display) return css.display === '-webkit-box' ? 'block' : css.display === 'table-row-group' || css.display === 'table-header-group' ? 'table-group' : css.display;
  if ('hidden' in attrs || (tag === 'dialog' && !('open' in attrs)) || (tag === 'input' && attrs.type === 'hidden')) return 'none';
  if (node.pseudo) return 'inline';
  if (HIDDEN.has(tag)) return 'none';
  return TABLE[tag] ?? (INLINE.has(tag) ? 'inline' : INLINE_BLOCK.has(tag) ? 'inline-block' : 'block');
}

const BLOCKIFIED: Record<string, string> = { inline: 'block', 'inline-block': 'block', 'inline-flex': 'flex', 'inline-grid': 'grid', 'inline-table': 'table' };
export const isOut = (node: Node): boolean => node.css.position === 'absolute' || node.css.position === 'fixed';
export const isFlex = (d: string): boolean => d === 'flex' || d === 'inline-flex';
export const isGrid = (d: string): boolean => d === 'grid' || d === 'inline-grid';

/** The display that counts for the parent: a span in a flex row is a box, not a piece of text. */
export function displayOf(node: Node): string {
  const known = node.memo.display as string | undefined;
  if (known) return known;
  let d = ownDisplay(node);
  if (BLOCKIFIED[d]) {
    // The parent of a ::before box is the element itself, whose own parent css.ts keeps for matching.
    let up = node.pseudo ? (node.memo.host as Node | undefined) ?? null : node.parent;
    while (up && ownDisplay(up) === 'contents') up = up.parent;
    const outer = up ? ownDisplay(up) : 'block';
    if (isOut(node) || /^(left|right)$/.test(node.css.float ?? '') || isFlex(outer) || isGrid(outer)) d = BLOCKIFIED[d];
  }
  node.memo.display = d;
  return d;
}
export const isInlineLevel = (d: string): boolean => d.startsWith('inline');

// ---------- text ----------
const FACES: Record<string, string> = { 400: '400Regular', 500: '500Medium', 600: '600SemiBold', 700: '700Bold' };
export function fontFamily(t: TextState): string | undefined {
  if (t.face === 'body' && t.italic && t.weight < 550) return 'WorkSans_400Regular_Italic';
  if (t.face === 'body') return `WorkSans_${FACES[t.weight < 450 ? 400 : t.weight < 550 ? 500 : t.weight < 650 ? 600 : 700]}`;
  if (t.face === 'display') return `Fraunces_${t.weight < 550 ? '500Medium' : '600SemiBold'}${t.italic ? '_Italic' : ''}`;
  if (t.face === 'serif') return Platform.OS === 'android' ? 'serif' : 'Georgia';
  if (t.face === 'mono') return Platform.OS === 'ios' ? 'Menlo' : 'monospace';
  return Platform.OS === 'web' ? 'Roboto, Arial, sans-serif' : undefined;
}

export function lineHeight(t: TextState): number | undefined {
  if (!t.line) return undefined;
  return 'px' in t.line ? t.line.px : Math.round(t.line.ratio * t.size * 100) / 100;
}

export function textStyle(t: TextState, nested = false): TextStyle {
  const s: TextStyle = { color: t.color, fontSize: t.size, fontFamily: fontFamily(t) };
  if (t.face === 'system' || t.face === 'mono' || t.face === 'serif') s.fontWeight = String(t.weight) as TextStyle['fontWeight'];
  if (t.italic && t.face !== 'display' && (t.face !== 'body' || Platform.OS === 'web')) s.fontStyle = 'italic';
  if (t.spacing || nested) s.letterSpacing = t.spacing;
  if (/^(uppercase|lowercase|capitalize)$/.test(t.transform)) s.textTransform = t.transform as TextStyle['textTransform'];
  else if (nested) s.textTransform = 'none';
  if (t.decoration !== 'none') s.textDecorationLine = t.decoration as TextStyle['textDecorationLine'];
  if (t.tabular) s.fontVariant = ['tabular-nums'];
  if (!nested) {
    s.lineHeight = lineHeight(t);
    if (t.align !== 'left') s.textAlign = t.align;
    if (Platform.OS === 'android') {
      s.includeFontPadding = false; s.textAlignVertical = 'center';
      // Android cuts off the tail of a "g" when lines are close together: room for it, without taking space.
      // Whole pixels, or Android cuts it off again.
      if (typeof s.lineHeight === 'number' && s.lineHeight < t.size * 1.3) {
        const tail = PixelRatio.roundToNearestPixel(t.size * 0.25);
        s.lineHeight = PixelRatio.roundToNearestPixel(s.lineHeight); s.paddingBottom = tail; s.marginBottom = -tail;
      }
    }
  }
  return s;
}

/** The style of words that are their own box: `box` keeps its margins and the tail of the last line. */
export function wordsBox(words: TextStyle, box: Record<string, unknown>): Record<string, unknown> {
  const tail = Number(words.paddingBottom) || 0;
  const own = (v: unknown) => v === undefined || typeof v === 'number';
  if (!tail) return { ...words, ...box };
  const [pad, margin] = [box.paddingBottom ?? box.paddingVertical ?? box.padding, box.marginBottom ?? box.marginVertical ?? box.margin];
  if (!own(pad) || !own(margin)) return { ...words, paddingBottom: 0, marginBottom: 0, ...box };
  return { ...words, ...box, paddingBottom: (Number(pad) || 0) + tail, marginBottom: (Number(margin) || 0) - tail };
}

/** A piece of text one after the other in the colours of a gradient ("background-clip: text"). */
export function gradientColors(background: string, count: number): string[] | null {
  const m = /^linear-gradient\(([\s\S]*)\)$/.exec(background.trim());
  if (!m) return null;
  const parts = split(m[1], ',');
  const stops = parts.filter((p) => isColor(split(p, ' ')[0] ?? '')).map((p) => {
    const [color, at] = split(p, ' ');
    return { color: rgba(color) ?? [0, 0, 0, 1], at: at?.endsWith('%') ? parseFloat(at) / 100 : null };
  });
  if (stops.length < 2) return null;
  const down = /to (top|bottom)$|^(0|180)deg/.test(parts[0]);
  const at = stops.map((s, i) => s.at ?? i / (stops.length - 1));
  return Array.from({ length: count }, (_, i) => {
    const x = down ? 0.5 : count === 1 ? 0.5 : i / (count - 1);
    let k = 0;
    while (k < stops.length - 2 && x > at[k + 1]) k++;
    const f = Math.min(1, Math.max(0, (x - at[k]) / (at[k + 1] - at[k] || 1)));
    return cssColor(stops[k].color.map((v, c) => v + (stops[k + 1].color[c] - v) * f));
  });
}

// ---------- sizes ----------
/** px when it can be known, "50%", 'auto', 'fit' (as wide as the content) or undefined. */
export function dim(value: string | undefined, node: Node, room: number | null): number | string | undefined {
  if (value === undefined || value === 'none' || value === 'initial' || value === 'unset' || value === 'normal') return undefined;
  if (value === 'auto') return 'auto';
  if (/^(fit-content|max-content|min-content)/.test(value)) return 'fit';
  const parsed = parseLength(value, node.text.size, node.env);
  if (!parsed) return undefined;
  if (isPlain(parsed)) {
    if (parsed.pct === 0) return round(parsed.px);
    if (parsed.px === 0) return `${parsed.pct}%`;
  }
  return toPx(value, node.text.size, node.env, room ?? undefined);
}
const round = (n: number) => Math.round(n * 100) / 100;

/** "min(100%, 520px)" when the room is unknown: as much as there is, at most so many px. */
function widthParts(value: string, node: Node): Style {
  const parsed = parseLength(value, node.text.size, node.env);
  if (!parsed || isPlain(parsed)) {
    const l = parsed as Length | null;
    // calc(100% - 32px): full width, less a margin on both sides.
    return l && l.pct === 100 && l.px < 0 ? { alignSelf: 'stretch', marginHorizontal: -l.px / 2 } : {};
  }
  const out: Style = {};
  for (const a of parsed.args) if (isPlain(a)) {
    if (a.pct) { out[parsed.fn === 'min' ? 'width' : 'minWidth'] ??= `${a.pct}%`; } else out[parsed.fn === 'min' ? 'maxWidth' : 'minWidth'] = a.px;
  }
  return out;
}

const SIDES = ['Top', 'Right', 'Bottom', 'Left'] as const;
const at = (side: string) => side.toLowerCase();

export interface Border { width: number; style: string; color: string }
function border(node: Node, side: string): Border | null {
  const { css } = node;
  let width: string | undefined;
  let style = 'none';
  let color: string | undefined;
  const whole = css[`border-${side}`];
  if (whole) for (const token of split(whole, ' ')) {
    if (/^(solid|dashed|dotted|double|none|hidden|inset|outset|groove|ridge)$/.test(token)) style = token;
    else if (/^[\d.]|^(thin|medium|thick)$/.test(token)) width = token;
    else color = token;
  }
  width = css[`border-${side}-width`] ?? width ?? 'medium';
  style = css[`border-${side}-style`] ?? style;
  color = css[`border-${side}-color`] ?? color;
  if (style === 'none' || style === 'hidden') return null;
  const px = width === 'thin' ? 1 : width === 'medium' ? 3 : width === 'thick' ? 5 : toPx(width, node.text.size, node.env) ?? 0;
  if (!px) return null;
  return { width: px, style: style === 'dashed' || style === 'dotted' ? style : 'solid', color: !color || color.toLowerCase() === 'currentcolor' || color === 'initial' ? node.text.color : color };
}
export function borders(node: Node): Record<string, Border | null> {
  return (node.memo.borders ??= Object.fromEntries(SIDES.map((s) => [s, border(node, at(s))]))) as Record<string, Border | null>;
}

/** Left and right padding + border in px (percentages count as 0). */
export function sideRoom(node: Node, room: number | null): number {
  const b = borders(node);
  const pad = (s: string) => toPx(node.css[`padding-${s}`], node.text.size, node.env, room ?? undefined) ?? 0;
  return pad('left') + pad('right') + (b.Left?.width ?? 0) + (b.Right?.width ?? 0);
}

// ---------- backgrounds ----------
function gradientText(layer: string, node: Node): string {
  // The phone wants a unit on every position, and only px or %.
  return layer
    .replace(/([\d.]+)rem/g, (_, n: string) => `${Number(n) * 16}px`)
    .replace(/(^|[\s,(])0(?=[\s,)])/g, (_, before: string) => `${before}0%`)
    .replace(/rgba?\([^)]*\)/g, (c) => c.replace(/(\D)0%/g, '$10'))
    .replace(/currentcolor/gi, node.text.color);
}

export function background(node: Node): { color?: string; image?: string; url?: string } {
  const known = node.memo.background as { color?: string; image?: string; url?: string } | undefined;
  if (known) return known;
  const out: { color?: string; image?: string; url?: string } = {};
  const layers = [...split(node.css.background ?? '', ','), ...split(node.css['background-image'] ?? '', ',')];
  const images: string[] = [];
  for (const layer of layers) {
    for (const token of split(layer, ' ')) {
      if (/gradient\(/.test(token)) images.push(/^repeating-/.test(token) ? repeated(token) : gradientText(token, node));
      else if (/^url\(/.test(token)) out.url = token.slice(4, -1).replace(/^["']|["']$/g, '');
      else if (isColor(token)) out.color = token;
    }
  }
  const color = node.css['background-color'];
  if (color) out.color = color === 'initial' || color === 'none' ? undefined : color;
  if (out.color?.toLowerCase() === 'currentcolor') out.color = node.text.color;
  // The phone cannot blur what lies behind: a bar that relies on it lets nearly nothing through instead.
  if (/blur/.test(node.css['backdrop-filter'] ?? '') && out.color) {
    const c = rgba(out.color);
    if (c && c[3] >= 0.6 && c[3] < 0.97) out.color = cssColor([c[0], c[1], c[2], 0.97]);
  }
  if (images.length) out.image = faded(node, images) ?? images.join(', ');
  node.memo.background = out;
  return out;
}

/** A colour run behind a "mask-image" that fades from left to right: the phone has no masks, so the fade goes into the colours. */
function faded(node: Node, images: string[]): string | null {
  const mask = node.css['mask-image'] ?? node.css['-webkit-mask-image'];
  if (images.length !== 1 || !mask || !/^linear-gradient\((90deg|to right)/.test(mask)) return null;
  const stops = split(mask.slice(mask.indexOf('(') + 1, -1), ',').slice(1).map((stop) => {
    const [color, ...at] = split(stop, ' ');
    const place = at.length ? parseLength(at.join(' '), node.text.size, node.env) : null;
    return place && isPlain(place) ? `${color} ${place.pct}%` : color;
  });
  const steps = 25;
  const colors = gradientColors(images[0], steps);
  const strength = gradientColors(`linear-gradient(90deg, ${stops.join(', ')})`, steps);
  if (!colors || !strength) return null;
  return `linear-gradient(90deg, ${colors.map((c, i) => { const [r, g, b, a] = rgba(c)!; return `${cssColor([r, g, b, a * rgba(strength[i])![3]])} ${round((i * 100) / (steps - 1))}%`; }).join(', ')})`;
}

/** Stripes (the barber pole): the phone has no repeating gradient, so the stops are written out. */
function repeated(layer: string): string {
  const [direction, ...stops] = split(layer.slice(layer.indexOf('(') + 1, -1), ',');
  const read = stops.map((s) => split(s, ' ')).flatMap(([c, a, b]) => (b ? [{ c, at: parseFloat(a) }, { c, at: parseFloat(b) }] : [{ c, at: parseFloat(a ?? '0') }]));
  const length = Math.max(...read.map((r) => r.at), 1);
  const out: string[] = [];
  for (let from = 0; from < 240 && out.length < 160; from += length) for (const r of read) out.push(`${r.c} ${from + r.at}px`);
  return `linear-gradient(${direction}, ${out.join(', ')})`;
}

const IMAGE_KEY = Platform.OS === 'web' ? 'backgroundImage' : 'experimental_backgroundImage';

// ---------- effects ----------
const pxText = (v: string) => v.replace(/([\d.]+)rem/g, (_, n: string) => `${Number(n) * 16}px`);

export function transform(value: string, node: Node): Array<Record<string, unknown>> | undefined {
  if (value === 'none') return undefined;
  const list: Array<Record<string, unknown>> = [];
  for (const [, name, inside] of value.matchAll(/([a-zA-Z0-9]+)\(((?:[^()]|\([^()]*\))*)\)/g)) {
    const args = split(inside, ',');
    const length = (v: string) => dim(v, node, null);
    if (name === 'translate' || name === 'translate3d') {
      list.push({ translateX: length(args[0]) ?? 0 });
      if (args[1]) list.push({ translateY: length(args[1]) ?? 0 });
    } else if (name === 'translateX' || name === 'translateY') list.push({ [name]: length(args[0]) ?? 0 });
    else if (/^rotate[XYZ]?$/.test(name)) list.push({ [name]: args[0].endsWith('turn') ? `${parseFloat(args[0]) * 360}deg` : args[0] });
    else if (name === 'scale') { if (args[1] && args[1] !== args[0]) list.push({ scaleX: Number(args[0]) }, { scaleY: Number(args[1]) }); else list.push({ scale: Number(args[0]) }); }
    else if (name === 'scaleX' || name === 'scaleY') list.push({ [name]: Number(args[0]) });
    else if (name === 'skewX' || name === 'skewY') list.push({ [name]: args[0] });
    else if (name === 'perspective') list.push({ perspective: Number(length(args[0])) });
  }
  return list.length ? list : undefined;
}

const ALIGN: Record<string, string> = { start: 'flex-start', end: 'flex-end', 'self-start': 'flex-start', 'self-end': 'flex-end', left: 'flex-start', right: 'flex-end' };
export const align = (v: string | undefined): string | undefined => {
  const value = v?.replace(/^(safe|unsafe|first|last)\s+/, '');
  return value === undefined || value === 'normal' || value === 'initial' ? undefined : ALIGN[value] ?? value;
};

// ---------- the box ----------
export type Mode = 'block' | 'row' | 'column' | 'cell' | 'inline' | 'root';
export interface Flow {
  mode: Mode;
  /** Width a child may use, when known. */
  room: number | null;
  /** Children are stretched to the full width (cells: also height) unless they say otherwise. */
  stretch: boolean;
  /** In a flex row: the width this child ends up with (margins included), when it could be worked out. */
  own?: number | null;
  /** Blocks below each other in a normal box: their margins share space. */
  shares?: boolean;
}

/**
 * Everything of an element except how it arranges its children: size, margin, border, background, …
 * Result is kept per element look and room.
 */
export function boxStyle(node: Node, flow: Flow): Style {
  const key = `box:${flow.mode}:${flow.room}:${flow.stretch}`;
  return (node.memo[key] ??= makeBox(node, flow)) as Style;
}

function makeBox(node: Node, flow: Flow): Style {
  const { css } = node;
  const s: Style = {};
  const out = isOut(node);
  const d = displayOf(node);

  // position
  const position = css.position;
  if (out) s.position = 'absolute';
  else if (position === 'relative' || position === 'sticky' || css.transform || (css.filter && css.filter !== 'none')) s.position = 'relative';
  else s.position = 'static';
  if (position && position !== 'static' && position !== 'sticky') for (const side of ['top', 'right', 'bottom', 'left']) {
    const v = dim(css[side], node, side === 'left' || side === 'right' ? flow.room : null);
    if (v !== undefined && v !== 'auto') s[side] = v;
  }
  const z = css['z-index'];
  if (z && z !== 'auto' && s.position !== 'static') s.zIndex = Number(z);

  // margins
  const margin = Object.fromEntries(SIDES.map((side) => [side, dim(css[`margin-${at(side)}`], node, flow.room)]));
  for (const side of SIDES) if (margin[side] !== undefined && margin[side] !== 0) s[`margin${side}`] = margin[side];
  for (const side of SIDES) {
    const p = dim(css[`padding-${at(side)}`], node, flow.room);
    if (p !== undefined && p !== 0 && p !== 'auto') s[`padding${side}`] = p;
  }

  // size
  const width = css.width === undefined ? undefined : dim(css.width, node, flow.room);
  const grows = flow.mode === 'block' || flow.mode === 'cell';
  if (typeof width === 'number' || (typeof width === 'string' && width.endsWith('%'))) s.width = width;
  else if (css.width && width === undefined) Object.assign(s, widthParts(css.width, node));
  const height = dim(css.height, node, null);
  if (height !== undefined && height !== 'auto' && height !== 'fit') s.height = height;
  for (const [property, name] of [['min-width', 'minWidth'], ['max-width', 'maxWidth'], ['min-height', 'minHeight'], ['max-height', 'maxHeight']] as const) {
    const v = dim(css[property], node, property.endsWith('width') ? flow.room : null);
    if (v !== undefined && v !== 'auto' && v !== 'fit') s[name] = v;
    else if (v === undefined && property === 'max-width' && css[property] && css[property] !== 'none') Object.assign(s, { maxWidth: widthParts(css[property], node).maxWidth });
  }
  const ratio = css['aspect-ratio'];
  if (ratio && ratio !== 'auto') {
    const [w, h = '1'] = ratio.replace('auto', '').split('/');
    if (Number(w) && !(s.width !== undefined && s.height !== undefined)) s.aspectRatio = Number(w) / Number(h);
  }

  // place in the parent
  const self = align(css['align-self']);
  if (flow.mode === 'row' || flow.mode === 'column') {
    const row = flow.mode === 'row';
    const grow = css['flex-grow'];
    const basis = css['flex-basis'];
    const clipped = /hidden|auto|scroll|clip/.test(`${css['overflow-y']}${css['overflow-x']}`);
    if (grow && Number(grow)) s.flexGrow = Number(grow);
    if (basis && basis !== 'auto') {
      const b = dim(basis, node, row ? flow.room : null);
      // "flex: 1" in a column is at least as high as its content.
      if (b !== undefined && b !== 'fit' && b !== 'auto' && (row || clipped || css['min-height'] === '0' || (b !== '0%' && b !== 0))) s.flexBasis = b === '0%' ? 0 : b;
    }
    if (row) s.flexShrink = css['flex-shrink'] !== undefined ? Number(css['flex-shrink']) : typeof s.width === 'number' ? 0 : node.text.space === 'nowrap' && !clipped && css['min-width'] !== '0' ? 0 : 1;
    else s.flexShrink = clipped || css['min-height'] === '0' ? Number(css['flex-shrink'] ?? 1) : 0;
    if (self && self !== 'auto') s.alignSelf = self;
  } else if (grows && !out) {
    const auto = [margin.Left === 'auto', margin.Right === 'auto'];
    const justify = flow.mode === 'cell' || (node.parent && isGrid(displayOf(node.parent))) ? align(css['justify-self']) : undefined;
    if (auto[0] || auto[1]) {
      delete s.marginLeft; delete s.marginRight;
      if (margin.Left !== 'auto' && margin.Left) s.marginLeft = margin.Left;
      if (margin.Right !== 'auto' && margin.Right) s.marginRight = margin.Right;
      s.alignSelf = auto[0] && auto[1] ? 'center' : auto[0] ? 'flex-end' : 'flex-start';
      if (s.width === undefined && width !== 'fit' && d !== 'table') s.width = '100%';
    } else if (justify && justify !== 'auto') s.alignSelf = justify;
    else if (s.width !== undefined || width === 'fit') s.alignSelf ??= 'flex-start';
    else if (s.maxWidth !== undefined && flow.stretch && d !== 'table') { s.width = '100%'; s.alignSelf = 'flex-start'; }
    if (flow.mode === 'cell' && s.height === undefined && s.aspectRatio === undefined && (self === undefined ? flow.stretch : self === 'stretch')) s.flexGrow = 1;
  } else if (flow.mode === 'inline') s.flexShrink = typeof s.width === 'number' ? 0 : 1;

  // look
  const b = borders(node);
  for (const side of SIDES) {
    const line = b[side];
    if (!line) continue;
    s[`border${side}Width`] = line.width;
    s[`border${side}Color`] = line.color;
    if (line.style !== 'solid') s.borderStyle = line.style;
  }
  for (const [corner, name] of [['top-left', 'TopLeft'], ['top-right', 'TopRight'], ['bottom-right', 'BottomRight'], ['bottom-left', 'BottomLeft']]) {
    const r = dim(css[`border-${corner}-radius`]?.split(' ')[0], node, null);
    if (r !== undefined && r !== 0 && r !== 'auto') s[`border${name}Radius`] = typeof r === 'string' && typeof s.width === 'number' && s.width === s.height ? (s.width * parseFloat(r)) / 100 : r;
  }
  if (css['background-clip'] !== 'text') {
    const { color, image } = background(node);
    if (color) s.backgroundColor = color;
    if (image) s[IMAGE_KEY] = image;
  }
  if (css['box-shadow'] && css['box-shadow'] !== 'none') s.boxShadow = pxText(css['box-shadow']);
  if (css.transform) s.transform = transform(css.transform, node);
  if (css.opacity !== undefined) s.opacity = Number(css.opacity.endsWith('%') ? parseFloat(css.opacity) / 100 : css.opacity);
  // Fade-in effects are shown finished.
  if (css.animation && css.animation !== 'none' && s.opacity === 0) { s.opacity = 1; delete s.transform; }
  // Android may not draw a picture at all with the colour and shadow effects; blur and brightness work.
  const filter = css.filter && (Platform.OS === 'android' ? (css.filter.match(/(?:blur|brightness)\([^)]*\)/g) ?? []).join(' ') : css.filter);
  if (filter && filter !== 'none') s.filter = pxText(filter);
  if (/hidden|clip|auto|scroll/.test(`${css['overflow-x'] ?? ''}${css['overflow-y'] ?? ''}`)) s.overflow = 'hidden';
  if (css['pointer-events'] === 'none') s.pointerEvents = 'none';
  if (node.text.hidden) s.opacity = 0;
  // Only for people who listen to the page ("visually hidden" headings and labels).
  if (/rect\(0|inset\(50%/.test(`${css.clip ?? ''}${css['clip-path'] ?? ''}`) || (s.width === 1 && s.height === 1 && s.overflow === 'hidden')) {
    return { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 };
  }

  return s;
}

/** Width inside the element, when it can be known without measuring. */
export function contentRoom(node: Node, flow: Flow): number | null {
  const key = `room:${flow.mode}:${flow.room}:${flow.stretch}:${flow.own ?? ''}`;
  if (key in node.memo) return node.memo[key] as number | null;
  const { css } = node;
  const { room } = flow;
  const px = (p: string) => toPx(css[p], node.text.size, node.env, room ?? undefined);
  let width = css.width && css.width !== 'auto' ? px('width') ?? null : null;
  const fills = (flow.mode === 'block' || flow.mode === 'root' || (flow.mode === 'cell' && flow.stretch) || (flow.mode === 'column' && flow.stretch)) && !isInlineLevel(displayOf(node)) && (!css.width || css.width === 'auto');
  if (width === null && fills && room !== null && !isOut(node) && displayOf(node) !== 'table') {
    width = room - (px('margin-left') ?? 0) - (px('margin-right') ?? 0);
  }
  if (flow.mode === 'row' && flow.own !== undefined && flow.own !== null && !isOut(node)) width = flow.own - (px('margin-left') ?? 0) - (px('margin-right') ?? 0);
  if (width === null && isOut(node) && css.left !== undefined && css.right !== undefined && room !== null) {
    const left = px('left');
    const right = px('right');
    if (left !== undefined && right !== undefined) width = room - left - right;
  }
  if (width !== null) {
    const max = css['max-width'] === 'none' ? undefined : px('max-width');
    const min = px('min-width');
    if (max !== undefined) width = Math.min(width, max);
    if (min !== undefined) width = Math.max(width, min);
    width = Math.max(0, width - sideRoom(node, room));
  }
  node.memo[key] = width;
  return width;
}

// ---------- arranging children ----------
/** flexDirection, gaps and alignment of a flex box (or a one-column grid). */
export function flexInside(node: Node, count: number): Style {
  const { css } = node;
  const gap = (p: string) => toPx(css[p], node.text.size, node.env) ?? 0;
  const s: Style = {};
  if (gap('row-gap')) s.rowGap = gap('row-gap');
  if (gap('column-gap')) s.columnGap = gap('column-gap');
  if (isGrid(displayOf(node))) {
    s.flexDirection = 'column';
    const across = align(css['justify-items']);
    if (across && across !== 'stretch') s.alignItems = across;
    const down = align(css['align-content']);
    if (down && down !== 'stretch') s.justifyContent = down;
    else if (align(css['align-items']) === 'center') s.justifyContent = count > 1 ? 'space-around' : 'center';
    else if (align(css['align-items']) === 'flex-end') s.justifyContent = 'flex-end';
    return s;
  }
  s.flexDirection = css['flex-direction'] ?? 'row';
  if (css['flex-wrap'] && css['flex-wrap'] !== 'nowrap' && (String(s.flexDirection).startsWith('row') || css.height || css['max-height'])) s.flexWrap = css['flex-wrap'];
  const justify = align(css['justify-content']);
  if (justify && justify !== 'stretch') s.justifyContent = justify;
  const items = align(css['align-items']);
  if (items) s.alignItems = items;
  const content = align(css['align-content']);
  if (s.flexWrap) s.alignContent = content ?? 'stretch';
  return s;
}

/** Text in a run of boxes and words follows text-align. */
export const runJustify = (t: TextState): string => (t.align === 'center' ? 'center' : t.align === 'right' ? 'flex-end' : 'flex-start');

// ---------- grid ----------
export interface Track { px?: number; fr?: number; auto?: boolean; min?: number }

function readTrack(text: string, node: Node, width: number | null): Track {
  const m = /^minmax\(([\s\S]*)\)$/.exec(text);
  if (m) {
    const [low, high] = split(m[1], ',');
    const min = toPx(low, node.text.size, node.env, width ?? undefined);
    const top = readTrack(high, node, width);
    return { ...top, min: min || undefined };
  }
  if (/fr$/.test(text)) return { fr: Number(text.slice(0, -2)) };
  const px = toPx(text, node.text.size, node.env, width ?? undefined);
  return px !== undefined ? { px } : { auto: true };
}

/** Columns of a grid at this width; [] = one column. */
export function gridTracks(node: Node, width: number | null): { tracks: Track[]; needsWidth: boolean } {
  const template = node.css['grid-template-columns'];
  if (!template || template === 'none' || template === 'initial') return { tracks: [], needsWidth: false };
  const gap = toPx(node.css['column-gap'], node.text.size, node.env) ?? 0;
  const tracks: Track[] = [];
  let needsWidth = false;
  for (const part of split(template.replace(/\[[^\]]*\]/g, ' '), ' ')) {
    const m = /^repeat\(([\s\S]*)\)$/.exec(part);
    if (!m) { tracks.push(readTrack(part, node, width)); continue; }
    const [count, ...rest] = split(m[1], ',');
    const inside = split(rest.join(','), ' ').map((t) => readTrack(t, node, width));
    if (/auto-(fit|fill)/.test(count)) {
      const least = inside.reduce((sum, t) => sum + (t.min ?? t.px ?? 0), 0);
      if (width === null) needsWidth = true;
      const n = width === null || !least ? 1 : Math.max(1, Math.floor((width + gap) / (least + gap * inside.length)));
      for (let i = 0; i < n; i++) tracks.push(...inside);
      if (/auto-fit/.test(count)) (tracks as Track[] & { fit?: boolean }).fit = true;
    } else for (let i = 0; i < Number(count); i++) tracks.push(...inside);
  }
  return { tracks, needsWidth };
}

/** Width of each column when all of them are fixed or shared parts. */
export function trackWidths(tracks: Track[], width: number | null, gap: number): Array<number | null> {
  if (tracks.some((t) => t.auto)) return tracks.map((t) => t.px ?? null);
  const parts = tracks.reduce((sum, t) => sum + (t.fr ?? 0), 0);
  if (width === null) return tracks.map((t) => t.px ?? null);
  const free = width - gap * (tracks.length - 1) - tracks.reduce((sum, t) => sum + (t.px ?? 0), 0);
  return tracks.map((t) => t.px ?? Math.max(t.min ?? 0, (free * (t.fr ?? 0)) / Math.max(parts, 1)));
}

export interface Cell<T> { item: T; row: number; col: number; rows: number; cols: number }

/** Puts children into the grid's places like a browser: named areas, fixed columns and rows, then in order. */
export function placeCells<T>(children: Array<{ item: T; node: Node | null }>, columns: number, areas: string | undefined): Array<Cell<T>> {
  const named = new Map<string, { row: number; col: number; rows: number; cols: number }>();
  if (areas && areas !== 'none') {
    [...areas.matchAll(/["']([^"']+)["']/g)].forEach(([, line], row) => line.trim().split(/\s+/).forEach((name, col) => {
      if (/^\.+$/.test(name)) return;
      const a = named.get(name);
      if (!a) named.set(name, { row, col, rows: 1, cols: 1 });
      else { a.rows = row - a.row + 1; a.cols = Math.max(a.cols, col - a.col + 1); }
    }));
  }
  const used = new Set<string>();
  const free = (row: number, col: number, rows: number, cols: number) => {
    for (let r = row; r < row + rows; r++) for (let c = col; c < col + cols; c++) if (used.has(`${r},${c}`)) return false;
    return true;
  };
  const span = (value: string | undefined, limit: number): { start: number | null; size: number } => {
    if (!value || value === 'auto') return { start: null, size: 1 };
    const [a, b] = value.split('/').map((v) => v.trim());
    const size = (v: string | undefined) => (v?.startsWith('span') ? Number(v.slice(4)) || 1 : null);
    const line = (v: string | undefined) => (v && /^-?\d+$/.test(v) ? (Number(v) < 0 ? limit + 2 + Number(v) : Number(v)) : null);
    const from = line(a);
    const to = line(b);
    if (from !== null) return { start: from - 1, size: to !== null ? Math.max(1, to - from) : size(b) ?? 1 };
    if (size(a) !== null) return to !== null ? { start: to - 1 - size(a)!, size: size(a)! } : { start: null, size: size(a)! };
    return { start: null, size: 1 };
  };
  const out: Array<Cell<T>> = [];
  let row = 0;
  let col = 0;
  for (const { item, node } of children) {
    const area = node?.css['grid-area'];
    const place = area ? named.get(area) : undefined;
    let cell: Cell<T>;
    if (place) cell = { item, ...place };
    else {
      const parts = area?.split('/');
      const c = span(node?.css['grid-column'] ?? (parts && parts.length > 1 ? `${parts[1]}${parts[3] ? `/${parts[3]}` : ''}` : undefined), columns);
      const r = span(node?.css['grid-row'] ?? (parts && parts.length > 1 ? `${parts[0]}${parts[2] ? `/${parts[2]}` : ''}` : undefined), 1);
      const cols = Math.min(c.size, columns);
      let atRow = r.start ?? row;
      let atCol = c.start ?? (r.start === null ? col : 0);
      if (c.start !== null && r.start === null && atCol < col) { atRow++; }
      while (atCol + cols > columns || !free(atRow, atCol, r.size, cols)) {
        if (c.start !== null) atRow++;
        else if (++atCol + cols > columns) { atCol = 0; if (r.start === null) atRow++; else if (atCol + cols > columns || !free(atRow, atCol, r.size, cols)) break; }
      }
      cell = { item, row: atRow, col: atCol, rows: r.size, cols };
      if (r.start === null) { row = atRow; col = atCol + cols; if (col >= columns) { col = 0; row++; } }
    }
    for (let a = cell.row; a < cell.row + cell.rows; a++) for (let b = cell.col; b < cell.col + cell.cols; b++) used.add(`${a},${b}`);
    out.push(cell);
  }
  return out;
}

export type { ViewStyle };
