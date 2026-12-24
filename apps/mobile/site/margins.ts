import type { ReactElement } from 'react';
import { pseudoOf, toPx, type Node } from './css';
import { background, displayOf, isInlineLevel, isOut } from './layout';
import { flatten, isEl, nodeOf, PlaceAmong, type ElProps } from './tree';

/**
 * Margins of blocks below each other share their space (24px and 16px are 24px apart, not 40), and a
 * box without a frame hands the margins of its first and last child on to its neighbours. The phone
 * adds them all up; this works out what is too much.
 */
export interface Edges { top: number[]; bottom: number[] }
export type Side = keyof Edges;
export const NO_EDGES: Edges = { top: [], bottom: [] };
export const sameEdges = (a: Edges, b: Edges): boolean => a === b || (a.top.join() === b.top.join() && a.bottom.join() === b.bottom.join());

export const total = (list: number[]): number => list.reduce((a, b) => a + b, 0);
/** How much smaller the gap is than all its margins together. */
export const excess = (list: number[]): number => total(list) - Math.max(0, ...list) - Math.min(0, ...list);

const ALONE = new Set(['button', 'fieldset', 'img', 'svg', 'video', 'canvas', 'input', 'select', 'textarea', 'iframe', 'hr', 'progress', 'audio', 'details']);
const nothing = (v: string | undefined) => v === undefined || /^(0(px|rem|em|%)?|none|auto|normal|visible)$/.test(v);

/** Do the margins of the first (last) child stick out of this box? */
export function passes(node: Node, side: Side): boolean {
  const key = `passes:${side}`;
  if (node.memo[key] !== undefined) return node.memo[key] as boolean;
  const { css } = node;
  const answer = /^(block|list-item)$/.test(displayOf(node)) && !isOut(node) && !ALONE.has(node.tag)
    && nothing(css['overflow-x']) && nothing(css['overflow-y'])
    && !toPx(css[`padding-${side}`], node.text.size, node.env, 360) && nothing(css[`border-${side}`]) && nothing(css[`border-${side}-width`])
    && (side === 'top' || (nothing(css.height) && nothing(css['min-height'])))
    && !inFlow(pseudoOf(node, side === 'top' ? 'before' : 'after'));
  node.memo[key] = answer;
  return answer;
}
const inFlow = (n: Node | null) => n !== null && !isOut(n);

export function ownMargin(node: Node, side: Side): number[] {
  const px = toPx(node.css[`margin-${side}`], node.text.size, node.env, node.env.width - 32);
  return px ? [px] : [];
}

/** The margins of an element as its neighbours meet them, as far as its elements tell. */
export function edgesOf(el: ElProps, node: Node, kindOf: (node: Node, el: ElProps) => string): Edges {
  if (isInlineLevel(displayOf(node))) return NO_EDGES;
  const walk = (e: ElProps, n: Node, side: Side): number[] => {
    const out = ownMargin(n, side);
    if (!passes(n, side)) return out;
    const flat: Array<{ words?: string; element?: ReactElement; key: string }> = [];
    flatten(e.p.children, '', flat);
    const elements = flat.filter((f) => f.element).map((f) => f.element!);
    const step = side === 'top' ? 1 : -1;
    let at = side === 'top' ? 0 : elements.length - 1;
    for (let i = side === 'top' ? 0 : flat.length - 1; i >= 0 && i < flat.length; i += step) {
      const { words, element } = flat[i];
      if (!element) { if (/\S/.test(words!)) return out; continue; }
      const place = new PlaceAmong(elements, at);
      at += step;
      if (!isEl(element)) return out;
      const inner = element.props as ElProps;
      const own = nodeOf(n, inner, place);
      const kind = kindOf(own, inner);
      if (kind === 'none' || kind === 'out') continue;
      return kind === 'block' ? [...out, ...walk(inner, own, side)] : out;
    }
    return out;
  };
  return { top: walk(el, node, 'top'), bottom: walk(el, node, 'bottom') };
}

/** A colour or picture of its own ends where the box ends, so margins that stick out must be outside of it. */
export const isPainted = (node: Node): boolean => {
  const look = background(node);
  return Boolean(look.color || look.image || node.css['box-shadow'] && node.css['box-shadow'] !== 'none');
};
