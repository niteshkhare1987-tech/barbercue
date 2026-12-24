import { Fragment, isValidElement, type ReactElement, type ReactNode } from 'react';
import type { Slot } from './context';
import { classList, isStyledAttribute, resolve, type Node, type Place, type Subject } from './css';
import { isLeftOut } from '../lib/site-routes';

/** The website's elements as React holds them: children one by one, their classes and their looks. */
export type Props = Record<string, unknown> & { children?: ReactNode; className?: string; style?: Record<string, unknown> };
export interface ElProps { t: string; p: Props; at?: Place; slot?: Slot; trim?: number }

export const isEl = (e: ReactElement): boolean => Boolean((e.type as { element?: boolean }).element);
export function flatten(children: ReactNode, path: string, out: Array<{ words?: string; element?: ReactElement; key: string }>): void {
  if (children === null || children === undefined || typeof children === 'boolean') return;
  if (typeof children === 'string' || typeof children === 'number' || typeof children === 'bigint') out.push({ words: String(children), key: path });
  else if (Array.isArray(children)) children.forEach((c, i) => flatten(c, `${path}.${(c as { key?: string } | null)?.key ?? i}`, out));
  else if (isValidElement(children)) {
    const e = children as ReactElement<{ children?: ReactNode }>;
    if (e.type === Fragment) flatten(e.props.children, `${path}/${e.key ?? ''}`, out);
    else out.push({ element: e, key: path });
  } else if (typeof (children as Iterable<ReactNode>)[Symbol.iterator] === 'function') flatten([...(children as Iterable<ReactNode>)], path, out);
}

export const tagOf = (e: ReactElement): string => (isEl(e) ? (e.props as ElProps).t : '?');
const classesOf = (e: ReactElement): string[] => (isEl(e) ? classList((e.props as ElProps).p.className) : []);

/** Where a child stands among its brothers; most rules never ask, so it is worked out only when needed. */
export class PlaceAmong implements Place {
  constructor(private all: ReactElement[], readonly index: number) {}
  get count() { return this.all.length; }
  get typeIndex() { const tag = tagOf(this.all[this.index]); return this.all.slice(0, this.index).filter((e) => tagOf(e) === tag).length; }
  get typeCount() { const tag = tagOf(this.all[this.index]); return this.all.filter((e) => tagOf(e) === tag).length; }
  get before() { return this.all.slice(0, this.index).map((e) => (isEl(e) ? { tag: tagOf(e), classes: classesOf(e) } : null)); }
}

const ALWAYS = new Set(['disabled', 'checked', 'open', 'hidden', 'type']);
const REACT_NAMES: Record<string, string> = { htmlFor: 'for', tabIndex: 'tabindex', readOnly: 'readonly', colSpan: 'colspan', dateTime: 'datetime' };
function styledAttributes(p: Props): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name in p) {
    if (name === 'className' || name === 'style' || name === 'children' || name === 'ref') continue;
    const html = REACT_NAMES[name] ?? name;
    if (!ALWAYS.has(html) && !isStyledAttribute(html)) continue;
    const value = p[name];
    if (value === null || value === undefined || typeof value === 'function' || (value === false && !html.startsWith('aria-') && !html.startsWith('data-'))) continue;
    out[html] = value === true && !html.startsWith('aria-') && !html.startsWith('data-') ? '' : String(value);
  }
  return out;
}
function holdsInside(children: ReactNode, test: (inner: Subject) => boolean): boolean {
  const flat: Array<{ words?: string; element?: ReactElement; key: string }> = [];
  flatten(children, '', flat);
  return flat.some(({ element }) => {
    if (!element) return false;
    if (!isEl(element)) return holdsInside((element.props as Props).children, test);
    const { t, p } = element.props as ElProps;
    return test({ tag: t, classes: classList(p.className), attrs: styledAttributes(p), place: null, pseudo: '', parent: null }) || holdsInside(p.children, test);
  });
}
/** Parts about installing the app, or that the stores do not allow in it (lib/site-routes.ts). */
function leftOut({ t, p }: ElProps): boolean {
  if (t === 'a') return typeof p.href === 'string' && isLeftOut(p.href);
  if (t === 'section') return /^(rewards|gift)-title$/.test(String(p['aria-labelledby'] ?? '')) && isLeftOut('/account/rewards');
  if (t !== 'div') return false;
  const inside: Array<{ words?: string; element?: ReactElement; key: string }> = [];
  if (!Array.isArray(p.children) || p.children.length !== 2) return false;
  flatten(p.children[0] as ReactNode, '', inside);
  const first = inside[0]?.element;
  return Boolean(first && isEl(first) && /^QR and link to install/.test(String((first.props as ElProps).p['aria-label'] ?? '')));
}
const GONE = { 'data-left-out': '' };
export const nodeOf = (up: Node, el: ElProps, place: Place | null): Node =>
  resolve(up, { tag: el.t, classes: classList(el.p.className), attrs: leftOut(el) ? { ...styledAttributes(el.p), ...GONE } : styledAttributes(el.p), style: el.p.style, place, holdsInside: (test) => holdsInside(el.p.children, test) });
