import type { ReactElement, ReactNode } from 'react';
import { toPx, type Node, type TextState } from './css';
import { displayOf, gridTracks, isFlex, isGrid, isInlineLevel, isOut, sideRoom, textStyle } from './layout';
import { flatten, isEl, nodeOf, PlaceAmong, type ElProps } from './tree';

/**
 * How wide things are before they are drawn, from the letter widths of the app's fonts. A browser
 * asks this when it breaks a row of buttons into lines or sizes the "auto" columns of a grid.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const LETTERS = require('./generated/metrics') as Record<string, Record<string, number>>;

export interface Size { min: number; max: number }

export function wordsWidth(text: string, t: TextState): number {
  const style = textStyle(t);
  const font = LETTERS[String(style.fontFamily)] ?? LETTERS.WorkSans_400Regular;
  const shown = style.textTransform === 'uppercase' ? text.toUpperCase() : text;
  let sum = 0;
  for (const letter of shown) sum += font[letter] ?? (letter > '\u2fff' || letter >= '\u{1f000}' ? 1250 : 560);
  // Neighbouring letters move a little closer ("kerning"), or apart in the headline font.
  return (sum * t.size * (t.face === 'display' ? 1.005 : 0.985)) / 1000 + t.spacing * shown.length;
}

/** How wide each line of a sentence gets. */
export function wordLines(text: string, t: TextState, room: number): number[] {
  const lines = [0];
  const space = wordsWidth(' ', t);
  for (const word of text.replace(/\s+/g, ' ').trim().split(' ')) {
    const w = wordsWidth(word, t);
    const last = lines[lines.length - 1];
    if (last && last + space + w > room) lines.push(w); else lines[lines.length - 1] = last ? last + space + w : w;
  }
  return lines;
}

function ofWords(words: string, t: TextState): Size {
  const text = words.replace(/\s+/g, ' ');
  const max = wordsWidth(text, t);
  if (t.space === 'nowrap' || t.space === 'pre') return { min: max, max };
  return { min: Math.max(0, ...text.trim().split(/[ -]/).map((w) => wordsWidth(w, t))), max };
}

/** Widths of what stands inside `node`; null when a part of it is not known yet. */
export function innerSize(children: ReactNode, node: Node, room: number | null): Size | null {
  const parts: Array<{ words?: string; element?: ReactElement; key: string }> = [];
  flatten(children, '', parts);
  const all = parts.filter((p) => p.element).map((p) => p.element!);
  const row = isFlex(displayOf(node)) && !node.css['flex-direction']?.startsWith('column');
  const gap = toPx(node.css['column-gap'], node.text.size, node.env) ?? 0;
  const wraps = Boolean(node.css['flex-wrap'] && node.css['flex-wrap'] !== 'nowrap');
  if (isGrid(displayOf(node)) && gridTracks(node, room).tracks.length > 1) return null;
  const stacked = isFlex(displayOf(node)) || isGrid(displayOf(node));
  const out: Size = { min: 0, max: 0 };
  let line = 0;
  let count = 0;
  let index = 0;
  for (const { words, element } of parts) {
    let size: Size | null;
    let inline = true;
    if (words !== undefined) {
      if (stacked && !words.trim()) continue;
      size = ofWords(stacked ? words.trim() : words, node.text);
    } else {
      if (!element || !isEl(element)) return null;
      const el = element.props as ElProps;
      const own = nodeOf(node, el, new PlaceAmong(all, index++));
      if (displayOf(own) === 'none' || isOut(own)) continue;
      if (el.t === 'br') { line = 0; continue; }
      size = outerSize(el, own, room);
      inline = isInlineLevel(displayOf(own));
    }
    if (!size) return null;
    if (row) {
      out.max += size.max + (count ? gap : 0);
      out.min = wraps ? Math.max(out.min, size.min) : out.min + size.min + (count ? gap : 0);
    } else if (stacked || !inline) {
      line = 0;
      out.max = Math.max(out.max, size.max);
      out.min = Math.max(out.min, size.min);
    } else {
      line += size.max;
      out.max = Math.max(out.max, line);
      out.min = Math.max(out.min, size.min);
    }
    count++;
  }
  if (!stacked && (node.text.space === 'nowrap' || node.text.space === 'pre')) out.min = out.max;
  return out;
}

/** A drop-down is as wide as its longest choice and its arrow. */
export function selectWidth(children: ReactNode, node: Node): number {
  let widest = 0;
  const look = (inside: ReactNode) => {
    const parts: Array<{ words?: string; element?: ReactElement; key: string }> = [];
    flatten(inside, '', parts);
    for (const { element } of parts) {
      if (!element || !isEl(element)) continue;
      const { t, p } = element.props as ElProps;
      if (t === 'optgroup') { look(p.children); continue; }
      const words: Array<{ words?: string; element?: ReactElement; key: string }> = [];
      flatten(p.children, '', words);
      widest = Math.max(widest, wordsWidth(words.map((w) => w.words ?? '').join(''), node.text));
    }
  };
  look(children);
  return Math.ceil(widest) + 20;
}

/** Width of an element with its padding, border and margin. */
export function outerSize(el: ElProps, node: Node, room: number | null): Size | null {
  const { css } = node;
  const px = (p: string) => toPx(css[p], node.text.size, node.env, room ?? undefined);
  const outside = (px('margin-left') ?? 0) + (px('margin-right') ?? 0);
  const least = px('min-width');
  const most = css['max-width'] === 'none' ? undefined : px('max-width');
  const limit = (n: number) => Math.max(least ?? 0, most !== undefined ? Math.min(most, n) : n) + outside;
  const width = css.width && css.width !== 'auto' && !/%/.test(css.width) ? px('width') : undefined;
  if (width !== undefined) return { min: limit(width), max: limit(width) };
  if (el.t === 'img' || el.t === 'svg') {
    const own = Number.parseFloat(String(el.p.width ?? ''));
    return own ? { min: limit(own), max: limit(own) } : null;
  }
  if (el.t === 'select') { const w = selectWidth(el.p.children as ReactNode, node) + sideRoom(node, room); return { min: limit(w), max: limit(w) }; }
  if (/^(input|textarea|video|canvas|iframe)$/.test(el.t)) return null;
  const inside = innerSize(el.p.children as ReactNode, node, room);
  if (!inside) return null;
  const side = sideRoom(node, room);
  const cut = /hidden|auto|scroll|clip/.test(`${css['overflow-x'] ?? ''}`) || css['min-width'] === '0';
  return { min: limit(cut ? side : inside.min + side), max: limit(inside.max + side) };
}

/** One child of a wrapping row, as the browser sees it when it fills the lines. */
export interface Member { grow: number; shrink: number; basis: number; least: number; most: number; words: boolean }

type RowItem = { el: ElProps | null; node: Node | null } | { words: string };
function memberOf(item: RowItem, parent: Node, room: number): Member | null {
  if ('words' in item) { const w = wordsWidth(item.words.trim(), parent.text); return { grow: 0, shrink: 1, basis: w, least: 0, most: w, words: true }; }
  if (!item.node || !item.el) return null;
  const { node } = item;
  const { css } = node;
  const px = (p: string) => toPx(css[p], node.text.size, node.env, room);
  const outside = (px('margin-left') ?? 0) + (px('margin-right') ?? 0);
  const side = sideRoom(node, room) + outside;
  const given = css['flex-basis'] && css['flex-basis'] !== 'auto' ? px('flex-basis') : css.width && css.width !== 'auto' ? px('width') : undefined;
  const cut = css['min-width'] === '0' || /hidden|auto|scroll|clip/.test(css['overflow-x'] ?? '');
  // What is inside only matters when no size is given, or when it may push the box wider.
  const size = given === undefined || !cut ? outerSize(item.el, node, room) : null;
  if (!size && (given === undefined || !cut)) return null;
  const basis = given === undefined ? size!.max : Math.max(side, given + outside);
  return {
    grow: Number(css['flex-grow'] ?? 0), shrink: Number(css['flex-shrink'] ?? 1), basis,
    least: Math.max(cut ? side : Math.min(size!.min, given !== undefined && !css['flex-basis'] ? Math.max(side, given + outside) : Infinity), (px('min-width') ?? 0) + outside),
    most: css['max-width'] && css['max-width'] !== 'none' ? (px('max-width') ?? Infinity) + outside : Infinity,
    words: given === undefined,
  };
}

const clamp = (m: Member, n: number) => Math.max(m.least, Math.min(m.most, n));

/** Shares a line's room among its members (CSS Flexible Box, 9.7). */
function fillLine(line: Member[], room: number, gap: number): number[] {
  const free = room - gap * (line.length - 1);
  const grows = line.reduce((sum, m) => sum + clamp(m, m.basis), 0) < free;
  const fixed = new Map<Member, number>();
  for (let round = 0; round <= line.length; round++) {
    const open = line.filter((m) => !fixed.has(m));
    if (!open.length) break;
    const left = free - line.reduce((sum, m) => sum + (fixed.get(m) ?? m.basis), 0);
    const parts = open.reduce((sum, m) => sum + (grows ? m.grow : m.shrink * m.basis), 0);
    const wanted = open.map((m) => m.basis + (parts > 0 ? (left * (grows ? Math.min(1, parts) * m.grow : m.shrink * m.basis)) / parts : 0));
    const over = open.map((m, k) => clamp(m, wanted[k]) - wanted[k]);
    const total = over.reduce((a, b) => a + b, 0);
    open.forEach((m, k) => { if (Math.abs(total) < 0.01 || (total > 0 ? over[k] > 0 : over[k] < 0)) fixed.set(m, clamp(m, wanted[k])); });
  }
  return line.map((m) => fixed.get(m) ?? clamp(m, m.basis));
}

const gapOf = (parent: Node) => toPx(parent.css['column-gap'], parent.text.size, parent.env) ?? 0;

/**
 * Widths of the members of a wrapping flex row, when the phone would break its lines elsewhere than a
 * browser: it lets a box with "flex: 1" get narrower than its words. `null`: no difference, or not known.
 * `exact`: false for a box that is as wide as its words (which the phone measures better).
 */
export function wrapWidths(items: RowItem[], parent: Node, room: number): Array<{ width: number; grow: number; exact: boolean }> | null {
  const gap = gapOf(parent);
  const members: Member[] = [];
  for (const item of items) { const m = memberOf(item, parent, room); if (!m) return null; members.push(m); }
  if (!members.some((m) => m.grow && m.basis < m.least)) return null;
  const out: number[] = [];
  let line: Member[] = [];
  let used = 0;
  for (const m of members) {
    const w = clamp(m, m.basis);
    if (line.length && used + gap + w > room + 0.01) { out.push(...fillLine(line, room, gap)); line = []; used = 0; }
    used += w + (line.length ? gap : 0);
    line.push(m);
  }
  if (line.length) out.push(...fillLine(line, room, gap));
  return out.map((width, i) => ({ width, grow: members[i].grow, exact: members[i].grow > 0 || !members[i].words }));
}

/** Widths in a row that does not wrap; null for all when one of them is not known. */
export function rowWidths(items: RowItem[], parent: Node, room: number): number[] | null {
  const members: Member[] = [];
  for (const item of items) { const m = memberOf(item, parent, room); if (!m) return null; members.push(m); }
  return members.length ? fillLine(members, room, gapOf(parent)) : null;
}

/**
 * Column widths of a table, shared out like a browser does ("automatic table layout"); null when a row
 * is drawn by a component, so that its cells are not known here.
 */
export function tableColumns(children: ReactNode, table: Node, room: number, fills: boolean): number[] | null {
  const least: number[] = [];
  const most: number[] = [];
  const wide: Array<{ from: number; span: number; size: Size }> = [];
  const look = (inside: ReactNode, parent: Node): boolean => {
    const parts: Array<{ words?: string; element?: ReactElement; key: string }> = [];
    flatten(inside, '', parts);
    const all = parts.filter((p) => p.element).map((p) => p.element!);
    let col = 0;
    for (const [i, element] of all.entries()) {
      if (!isEl(element)) return false;
      const el = element.props as ElProps;
      const node = nodeOf(parent, el, new PlaceAmong(all, i));
      const d = displayOf(node);
      if (d === 'none' || el.t === 'caption' || el.t === 'colgroup' || isOut(node)) continue;
      if (d === 'table-group' || d === 'table-row') { if (!look(el.p.children as ReactNode, node)) return false; continue; }
      if (d !== 'table-cell') return false;
      const size = outerSize(el, node, null);
      if (!size) return false;
      const span = Number(el.p.colSpan ?? 1) || 1;
      if (span === 1) {
        least[col] = Math.max(least[col] ?? 0, size.min);
        most[col] = Math.max(most[col] ?? 0, size.max, size.min);
      } else wide.push({ from: col, span, size });
      col += span;
    }
    return true;
  };
  if (!look(children, table)) return null;
  for (const { from, span, size } of wide) {
    for (let c = from; c < from + span; c++) { least[c] ??= 0; most[c] ??= 0; }
    for (const [list, need] of [[least, size.min], [most, size.max]] as const) {
      const now = list.slice(from, from + span).reduce((a, b) => a + b, 0);
      if (need > now) for (let c = from; c < from + span; c++) list[c] += now ? ((need - now) * list[c]) / now : need / span;
    }
  }
  if (!most.length) return null;
  const sum = (list: number[]) => Array.from(list, (n) => n ?? 0).reduce((a, b) => a + b, 0);
  const min = sum(least);
  const max = sum(most);
  const width = Math.max(min, fills ? room : Math.min(room, max));
  if (width >= max) return Array.from(most, (n) => n + (max ? ((width - max) * n) / max : (width / most.length)));
  return Array.from(most, (n, i) => least[i] + ((n - least[i]) * (width - min)) / (max - min || 1));
}
