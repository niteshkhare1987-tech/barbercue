import { Fragment, isValidElement, memo, useContext, useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Animated, Pressable, ScrollView, Text, View, type LayoutChangeEvent } from 'react-native';
import { UpContext, type Kind, type PressLink, type Slot, type Up } from './context';
import { here, type Sheet } from './here';
import { pseudoOf, toPx, type Node, type Place } from './css';
import { Facade, makeEvent } from './dom';
import { Field, SelectField } from './fields';
import {
  background, boxStyle, contentRoom, displayOf, flexInside, gradientColors, gridTracks, isFlex, isGrid, isInlineLevel, isOut, lineHeight, placeCells, runJustify, sideRoom, textStyle, trackWidths, wordsBox,
  type Flow,
} from './layout';
import { edgesOf, excess, isPainted, NO_EDGES, ownMargin, passes, sameEdges, total, type Edges } from './margins';
import { innerSize, outerSize, rowWidths, tableColumns, wordLines, wordsWidth, wrapWidths } from './measure';
import { fillsFrame, Img, Svg, VideoBox } from './media';
import { Portal } from './portal';
import { sendForm, tapOn } from './tap';
import { flatten, isEl, nodeOf, PlaceAmong, tagOf, type ElProps, type Props } from './tree';

/**
 * One element of a website page (<div>, <a>, <button>, …) drawn with the phone's own views.
 * site/jsx-runtime.js turns every such element of the website's pages into an <El>.
 */
type Style = Record<string, unknown>;

// ---------- children ----------
interface Words { words: string; key: string }
/** `kind` stays what it was when it showed something; `hidden`: it draws nothing right now. */
interface Thing { element: ReactElement; el: ElProps | null; node: Node | null; kind: Kind; hidden: boolean; seen: boolean; key: string; place: Place | null; slot: Slot | null; edges: Edges;
  /** Where a component's element asks to stand (grid-row, order, …). */
  drawn: Node | null }
type Item = Words | Thing;
const isWords = (item: Item): item is Words => 'words' in item;

const inBar = (node: Node | null): boolean => Boolean(node) && (/^(header|nav)$/.test(node!.tag) || inBar(node!.parent));

/** What components turned out to draw: inline or a block. Known from their first time on. */
const learned = new Map<unknown, Kind>();

interface Told { kind: Kind; hidden: boolean; seen: boolean; by: Map<object, { kind: Kind; edges: Edges }>; turns: number; edges: Edges | null; drawn: Node | null }
interface Memory { told: Map<string, Told>; facade: Facade | null; open: boolean | null; openProp: unknown; width: number | null; shown: { node: Node; kind: Kind } | null; edges: Edges; again: () => void }
const RANK: Record<Kind, number> = { none: 0, out: 1, text: 2, box: 3, block: 4 };

const REPLACED = new Set(['img', 'svg', 'video', 'canvas', 'input', 'select', 'textarea', 'button', 'progress', 'audio', 'iframe']);
const PADDED = ['padding-left', 'padding-right', 'border-left', 'border-top'];

/** Is it a piece of text, an inline box or a block? A link around a picture counts as a box. */
function kindOf(node: Node, el: ElProps, memory?: Memory): Kind {
  const d = displayOf(node);
  if (d === 'none') return 'none';
  if (isOut(node)) return 'out';
  if (d === 'contents') return 'block';
  if (d !== 'inline') return isInlineLevel(d) ? 'box' : 'block';
  if (REPLACED.has(el.t)) return 'box';
  if (el.t === 'br') return 'text';
  let kind: Kind = PADDED.some((p) => node.css[p] && !/^(0|none|0px)$/.test(node.css[p])) || node.css.position === 'relative' && pseudoOf(node, 'after') ? 'box' : 'text';
  const inside: Array<{ words?: string; element?: ReactElement; key: string }> = [];
  flatten(el.p.children, '', inside);
  for (const { element, key } of inside) {
    if (!element) continue;
    const k = isEl(element) ? kindOf(nodeOf(node, element.props as ElProps, null), element.props as ElProps) : memory?.told.get(key)?.kind ?? learned.get(element.type) ?? 'text';
    if (k === 'block') return 'block';
    if (k === 'box') kind = 'box';
  }
  return kind;
}

const PLACED = ['grid-row', 'grid-column', 'grid-area', 'order', 'justify-self'];

function read(children: ReactNode, node: Node, memory: Memory, shares = false): Item[] {
  const flat: Array<{ words?: string; element?: ReactElement; key: string }> = [];
  flatten(children, '', flat);
  const elements = flat.filter((f) => f.element).map((f) => f.element!);
  let n = 0;
  return flat.map(({ words, element, key }): Item => {
    if (!element) return { words: words!, key };
    const place = new PlaceAmong(elements, n++);
    const el = isEl(element) ? (element.props as ElProps) : null;
    const own = el && nodeOf(node, el, place);
    const told = memory.told.get(key);
    const guess = el ? kindOf(own!, el) : told?.kind ?? learned.get(element.type) ?? 'block';
    const kind = told?.kind ?? guess;
    const hidden = el ? guess === 'none' : told?.hidden ?? false;
    const edges = shares && kind === 'block' ? told?.edges ?? (el ? edgesOf(el, own!, kindOf) : NO_EDGES) : NO_EDGES;
    const slot: Slot = {
      tell(from, actual, theirs = NO_EDGES, theirNode) {
        const now = memory.told.get(key) ?? { kind, hidden, seen: false, by: new Map<object, { kind: Kind; edges: Edges }>(), turns: 0, edges: null, drawn: null };
        memory.told.set(key, now);
        if (actual) now.by.set(from, { kind: actual, edges: theirs }); else now.by.delete(from);
        if (!now.by.size) return;
        const placed = !el && theirNode && PLACED.some((k) => theirNode.css[k] !== undefined) ? theirNode : null;
        const changed = placed !== null && PLACED.some((k) => placed.css[k] !== now.drawn?.css[k]) && now.turns < 12;
        if (changed) { now.drawn = placed; now.turns++; }
        // A component may draw several things, or nothing for a while: it keeps its place then.
        const all = [...now.by.values()];
        const sum = all.reduce((x, y) => (RANK[y.kind] > RANK[x] ? y.kind : x), 'none' as Kind);
        const nothing = sum === 'none';
        let next = nothing ? now.kind : sum;
        if (next !== now.kind && now.turns > 6 && RANK[next] < RANK[now.kind]) next = now.kind;
        const drawn = shares ? all.filter((x) => x.kind === 'block') : [];
        const met: Edges = drawn.length > 1 ? { top: drawn[0].edges.top, bottom: drawn[drawn.length - 1].edges.bottom } : drawn[0]?.edges ?? NO_EDGES;
        const moved = shares && !nothing && !sameEdges(met, now.edges ?? edges) && now.turns < 12;
        if (moved) { now.edges = met; now.turns++; }
        if (next === now.kind && nothing === now.hidden && !moved && !changed) { if (!nothing) now.seen = true; return; }
        if (next !== now.kind) now.turns++;
        now.kind = next;
        now.hidden = nothing;
        if (!nothing) now.seen = true;
        if (!el && !nothing) learned.set(element.type, next);
        memory.again();
      },
    };
    return { element, el, node: own, kind: kind === 'none' && !el ? 'block' : kind, hidden, seen: !el && Boolean(told?.seen), key, place, slot, edges, drawn: told?.drawn ?? null };
  });
}

/** A child in its place: elements get what they need as props, components through the context. */
function draw(item: Thing, up: Up, trim?: number): ReactElement {
  const { element, el, key, place, slot } = item;
  if (el) return <El key={key} t={el.t} p={el.p} at={place!} slot={slot!} trim={trim} />;
  return <UpContext.Provider key={key} value={{ ...up, slot, place }}>{element}</UpContext.Provider>;
}

// ---------- words ----------
const PRE = /^(pre|pre-wrap|break-spaces)$/;

/** Neighbouring pieces ("3", " people waiting") are one sentence for the translator, as on the website. */
function translated(run: Words[], up: Up): string[] {
  const english = run.map((w) => w.words);
  const { translate } = up.page;
  if (!translate || up.raw) return english;
  const whole = run.length > 1 ? translate(english.join(''), up.action) : null;
  return english.map((e, i) => (whole !== null ? (i === 0 ? whole : '') : translate(e, up.action) ?? e));
}

function showWords(run: Words[], up: Up, node: Node, first: boolean, last: boolean): ReactNode {
  let text = translated(run, up).join('');
  if (node.text.space === 'pre-line') text = text.replace(/[ \t]+/g, ' ');
  else if (!PRE.test(node.text.space)) {
    text = text.replace(/[\s\u200b]+/g, (s) => (s.includes('\u00a0') ? s : ' '));
    if (first) text = text.replace(/^ /, '');
    if (last) text = text.replace(/ $/, '');
  }
  if (!text) return null;
  const gradient = gradientOf(node);
  if (!gradient) return text;
  const pieces = /^[\x20-\x7e\u2019\u201c\u201d\u20b9\u2014\u2026]*$/.test(text) ? [...text] : text.split(/(?<= )/);
  const colors = gradientColors(gradient, pieces.length);
  return colors ? pieces.map((piece, i) => <Text key={i} style={{ color: colors[i] }}>{piece}</Text>) : text;
}
/** Letters coloured with a gradient: on the element itself or on the one its text sits in. */
function gradientOf(node: Node): string | null {
  for (let n: Node | null = node; n; n = n.parent) {
    if (n.css['background-clip'] === 'text') return background(n).image ?? null;
    if (displayOf(n) !== 'inline' && n !== node) return null;
  }
  return null;
}

function linesOf(node: Node): { numberOfLines?: number; ellipsizeMode?: 'tail' | 'clip' } {
  const clamp = Number(node.css['line-clamp']);
  if (clamp) return { numberOfLines: clamp };
  if (node.text.space !== 'nowrap' && node.text.space !== 'pre') return {};
  return { numberOfLines: 1, ellipsizeMode: node.css['text-overflow'] === 'ellipsis' ? 'tail' : 'clip' };
}

/** Text pieces and inline elements inside one <Text>; `whole`: they are all of it, so spaces at its ends go. */
function inlineChildren(items: Item[], up: Up, node: Node, whole = false): ReactNode[] {
  const out: ReactNode[] = [];
  for (let i = 0; i < items.length;) {
    const item = items[i];
    if (isWords(item)) {
      const run: Words[] = [];
      const start = i;
      while (i < items.length && isWords(items[i])) run.push(items[i++] as Words);
      const shown = showWords(run, up, node, whole && start === 0, whole && i === items.length);
      if (shown !== null) out.push(<Fragment key={item.key}>{shown}</Fragment>);
    } else {
      out.push(draw(item, up));
      i++;
    }
  }
  return out;
}

// ---------- pseudo elements ----------
function contentText(node: Node): string {
  const attrs = node.attrs;
  return (node.css.content.match(/"[^"]*"|'[^']*'|attr\([^)]*\)/g) ?? [])
    .map((part) => (part.startsWith('attr') ? attrs[part.slice(5, -1).trim()] ?? '' : part.slice(1, -1).replace(/\\([0-9a-f]{1,6})\s?/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))))
    .join('');
}
const Pseudo = memo(function Pseudo({ node, flow, inText }: { node: Node; flow: Flow; inText: boolean }) {
  const text = contentText(node);
  if (inText) return <Text style={textStyle(node.text, true)}>{text}</Text>;
  const box = boxStyle(node, flow);
  const d = displayOf(node);
  return <View style={isFlex(d) || isGrid(d) ? [box, flexInside(node, 1)] as Style[] : box} pointerEvents="none">{text ? <Text style={textStyle(node.text)}>{text}</Text> : null}</View>;
});

// ---------- a block of things ----------
const isBlank = (item: Item) => (isWords(item) ? !/[^\s]/.test(item.words) && !item.words.includes('\u00a0') : item.hidden);

/** Children of a normal box: words and inline things in lines, blocks below each other. */
function Lines({ items, up, node, before, after, open }: { items: Item[]; up: Up; node: Node; before: Node | null; after: Node | null; open: boolean }): ReactNode {
  const out: ReactNode[] = [];
  let run: Item[] = [];
  // Margins under the last block, which the next one shares; null: words came last.
  let under: number[] | null = null;
  let first = true;
  let runs = 0;
  const flush = (last: boolean) => {
    while (run.length && isWords(run[0]) && isBlank(run[0])) run.shift();
    while (run.length && isWords(run[run.length - 1]) && isBlank(run[run.length - 1])) run.pop();
    const lead = first && before && !isOut(before) ? before : null;
    const tail = last && after && !isOut(after) ? after : null;
    if (run.length || lead || tail) {
      const nothing = !lead && !tail && run.every(isBlank);
      out.push(<Run key={`run${runs++}`} items={run} up={up} node={node} lead={lead} tail={tail} hidden={nothing} />);
      if (!nothing) { under = null; first = false; }
    }
    run = [];
  };
  for (const item of items) {
    if (isWords(item) || item.kind === 'text' || item.kind === 'box') { run.push(item); continue; }
    if (item.kind === 'out' || item.kind === 'none') { out.push(draw(item, up)); continue; }
    flush(false);
    if (item.hidden) { out.push(draw(item, up)); continue; }
    const { top, bottom } = item.edges;
    const cut = first && open && passes(node, 'top') ? 0 : excess(under ? [...(under as number[]), ...top] : top);
    if (cut && !item.el) out.push(<View key={`${item.key}^`} style={{ marginTop: -cut }} />);
    out.push(draw(item, up, item.el && cut ? cut : undefined));
    under = bottom;
    first = false;
  }
  flush(true);
  const rest = under && !(open && passes(node, 'bottom')) ? excess(under) : 0;
  if (rest) out.push(<View key="end" style={{ marginTop: -rest }} />);
  return <>
    {before && isOut(before) ? <Pseudo node={before} flow={up.flow} inText={false} /> : null}
    {out}
    {after && isOut(after) ? <Pseudo node={after} flow={up.flow} inText={false} /> : null}
  </>;
}

/** The margins that stick out of a box, from what its children turned out to be. */
function outerEdges(node: Node, items: Item[]): Edges {
  const side = (at: 'top' | 'bottom'): number[] => {
    const own = ownMargin(node, at);
    if (!passes(node, at)) return own;
    for (const item of at === 'top' ? items : [...items].reverse()) {
      if (isBlank(item) || (!isWords(item) && (item.kind === 'out' || item.kind === 'none'))) continue;
      return !isWords(item) && item.kind === 'block' ? [...own, ...item.edges[at]] : own;
    }
    return own;
  };
  return { top: side('top'), bottom: side('bottom') };
}

function Run({ items, up, node, lead, tail, hidden }: { items: Item[]; up: Up; node: Node; lead: Node | null; tail: Node | null; hidden: boolean }): ReactNode {
  const boxes = items.filter((i) => !isWords(i) && i.kind === 'box').length + (lead && displayOf(lead) !== 'inline' ? 1 : 0) + (tail && displayOf(tail) !== 'inline' ? 1 : 0);
  const t = node.text;
  if (!boxes) {
    const inside: Up = { ...up, inText: true };
    return (
      <Text style={hidden ? { display: 'none' } : textStyle(t)} {...linesOf(node)}>
        <UpContext.Provider value={inside}>
          {lead ? <Pseudo node={lead} flow={up.flow} inText /> : null}
          {inlineChildren(items, inside, node, true)}
          {tail ? <Pseudo node={tail} flow={up.flow} inText /> : null}
        </UpContext.Provider>
      </Text>
    );
  }
  const flow: Flow = { ...up.flow, mode: 'inline' };
  const boxed: Up = { ...up, flow };
  const texted: Up = { ...up, inText: true };
  const plan = hidden ? 'row' : runPlan(items, node, up.flow.room, lead, tail);
  if (plan === 'text') {
    // A dot or an icon in front of a sentence of several lines: it stands in the sentence like a letter.
    const letter = (child: ReactNode, n: Node, key: string) => {
      const style = boxStyle(n, flow);
      const side = (Number(style.marginLeft) || 0) + (Number(style.marginRight) || 0);
      return <View key={key} style={{ width: Number(style.width) + side, height: Number(style.height), transform: [{ translateY: drop(n, node, Number(style.height)) }] }}><UpContext.Provider value={boxed}>{child}</UpContext.Provider></View>;
    };
    const parts: ReactNode[] = [];
    if (lead) parts.push(displayOf(lead) === 'inline' ? <Pseudo key="before" node={lead} flow={flow} inText /> : letter(<Pseudo node={lead} flow={flow} inText={false} />, lead, 'before'));
    for (let i = 0; i < items.length;) {
      const item = items[i];
      if (!isWords(item) && item.kind === 'box') { parts.push(letter(draw(item, boxed), item.node!, item.key)); i++; continue; }
      const words: Item[] = [];
      const start = i;
      while (i < items.length && (isWords(items[i]) || (items[i] as Thing).kind !== 'box')) words.push(items[i++]);
      parts.push(<Fragment key={`words${start}`}>{inlineChildren(words, texted, node, start === 0 && i === items.length)}</Fragment>);
    }
    if (tail) parts.push(displayOf(tail) === 'inline' ? <Pseudo key="after" node={tail} flow={flow} inText /> : letter(<Pseudo node={tail} flow={flow} inText={false} />, tail, 'after'));
    return <Text style={textStyle(t)} {...linesOf(node)}><UpContext.Provider value={texted}>{parts}</UpContext.Provider></Text>;
  }
  const out: ReactNode[] = [];
  // An empty letter gives the line its height and its baseline, which pictures and buttons stand on.
  out.push(<Text key="line" style={[textStyle(t) as Style, { width: 0 }]} accessible={false}>{'\u200b'}</Text>);
  if (lead) out.push(<Pseudo key="before" node={lead} flow={flow} inText={false} />);
  for (let i = 0; i < items.length;) {
    const item = items[i];
    if (!isWords(item) && item.kind === 'box') { out.push(draw(item, boxed)); i++; continue; }
    const words: Item[] = [];
    while (i < items.length && (isWords(items[i]) || (items[i] as Thing).kind !== 'box')) words.push(items[i++]);
    if (words.every((w) => isWords(w) && isBlank(w))) { out.push(<View key={`gap${i}`} style={{ width: t.size * 0.25 }} />); continue; }
    if (plan === 'words' && words.every(isWords)) {
      // Boxes with words in them among other words: every word finds its own place in the lines.
      const shown = showWords(words as Words[], up, node, i === words.length, i === items.length);
      if (typeof shown === 'string') { for (const [k, word] of shown.split(/(?<=\s)/).entries()) out.push(<Text key={`w${i}.${k}`} style={textStyle(t)}>{word}</Text>); continue; }
    }
    out.push(
      <Text key={`words${out.length}`} style={words.every(isBlank) ? { display: 'none' } : [textStyle(t) as Style, { flexShrink: 1 }]} {...linesOf(node)}>
        <UpContext.Provider value={texted}>{inlineChildren(words, texted, node)}</UpContext.Provider>
      </Text>,
    );
  }
  if (tail) out.push(<Pseudo key="after" node={tail} flow={flow} inText={false} />);
  return (
    <UpContext.Provider value={boxed}>
      <View style={hidden ? { display: 'none' } : { position: 'static', flexDirection: 'row', flexWrap: t.space === 'nowrap' ? 'nowrap' : 'wrap', alignItems: 'baseline', justifyContent: runJustify(t) as 'center', minHeight: lineHeight(t) }}>{out}</View>
    </UpContext.Provider>
  );
}

/** How far below the line's foot a picture in a sentence stands. */
function drop(n: Node, around: Node, height: number): number {
  const v = n.css['vertical-align'];
  if (v === 'middle') return (height - around.text.size * 0.5) / 2;
  if (v === 'text-bottom' || v === 'bottom') return around.text.size * 0.24;
  if (v === 'top' || v === 'text-top') return height - around.text.size * 0.93;
  const raised = v && v !== 'baseline' ? toPx(v, n.text.size, n.env) : 0;
  return -(raised ?? 0);
}

/** One row when everything fits next to each other; otherwise a sentence with pictures in it, or word by word. */
function runPlan(items: Item[], node: Node, room: number | null, lead: Node | null, tail: Node | null): 'row' | 'text' | 'words' {
  if (room === null || node.text.space === 'nowrap' || node.text.space === 'pre' || !items.some((i) => isWords(i) && !isBlank(i) || !isWords(i) && i.kind === 'text')) return 'row';
  const fixed = (n: Node) => { const s = boxStyle(n, { mode: 'inline', room, stretch: true }); return typeof s.width === 'number' && typeof s.height === 'number' ? s.width + (Number(s.marginLeft) || 0) + (Number(s.marginRight) || 0) : null; };
  let total = 0;
  let simple = true;
  for (const n of [lead, tail]) if (n) {
    if (displayOf(n) === 'inline') { total += wordsWidth(contentText(n), n.text); continue; }
    const w = fixed(n);
    if (w === null || contentText(n)) simple = false;
    total += w ?? 0;
  }
  for (const item of items) {
    if (isWords(item)) { total += wordsWidth(item.words.replace(/\s+/g, ' '), node.text); continue; }
    if (item.hidden) continue;
    if (!item.el || !item.node) { simple = false; continue; }
    if (item.kind === 'box') {
      const w = /^(img|svg)$/.test(item.el.t) || !item.el.p.children ? fixed(item.node) : null;
      if (w === null) simple = false;
      total += w ?? outerSize(item.el, item.node, room)?.max ?? 0;
    } else total += outerSize(item.el, item.node, room)?.max ?? 0;
  }
  return total <= room ? 'row' : simple ? 'text' : 'words';
}

/** Loose words between boxes, line breaks included, are one piece. */
const isBreak = (item: Item | undefined) => item !== undefined && !isWords(item) && item.el?.t === 'br' && !item.hidden;
function sentence(items: Item[], from: number): Item[] {
  let to = from + 1;
  while (to < items.length && (isWords(items[to]) || (isBreak(items[to]) && items[to + 1] && isWords(items[to + 1])))) to++;
  return items.slice(from, to);
}
function showSentence(run: Item[], up: Up, node: Node): ReactNode {
  if (run.every(isWords)) return showWords(run as Words[], up, node, true, true);
  const inside: Up = { ...up, inText: true };
  return <UpContext.Provider value={inside}>{inlineChildren(run, inside, node, true)}</UpContext.Provider>;
}

/** Children of a flex box: each one a box; loose words become one too. */
function Boxes({ items, up, node, before, after, wrap }: { items: Item[]; up: Up; node: Node; before: Node | null; after: Node | null; wrap?: (child: ReactNode, key: string, hidden: boolean, item?: Item) => ReactNode }): ReactNode {
  const out: Array<{ order: number; child: ReactNode }> = [];
  const add = (child: ReactNode, n: Node | null, key: string, hidden = false, item?: Item) => out.push({ order: Number(n?.css.order ?? 0), child: wrap ? wrap(child, key, hidden, item) : child });
  if (before) add(<Pseudo key="before" node={before} flow={up.flow} inText={false} />, before, 'before');
  for (let i = 0; i < items.length;) {
    const item = items[i];
    if (!isWords(item)) { if (item.kind === 'out' || item.kind === 'none') out.push({ order: 0, child: draw(item, up) }); else add(draw(item, up), item.node ?? item.drawn, item.key, item.hidden, item); i++; continue; }
    const run = sentence(items, i);
    i += run.length;
    const shown = showSentence(run, up, node);
    if (shown !== null) add(<Text key={item.key} style={[textStyle(node.text) as Style, { flexShrink: node.text.space === 'nowrap' && node.css['text-overflow'] !== 'ellipsis' ? 0 : 1 }]} {...linesOf(node)}>{shown}</Text>, null, item.key);
  }
  if (after) add(<Pseudo key="after" node={after} flow={up.flow} inText={false} />, after, 'after');
  if (out.some((o) => o.order)) out.sort((a, b) => a.order - b.order);
  return <>{out.map((o) => o.child)}</>;
}

/** A grid with several columns, drawn as rows of cells. */
function Grid({ items, up, node, before, after, width }: { items: Item[]; up: Up; node: Node; before: Node | null; after: Node | null; width: number | null }): ReactNode {
  const { css } = node;
  const gap = (p: string) => toPx(css[p], node.text.size, node.env) ?? 0;
  const across = gap('column-gap');
  const down = gap('row-gap');
  const { tracks } = gridTracks(node, width);
  const widths = trackWidths(tracks, width, across);
  const justify = css['justify-items'];
  const align = css['align-items'];
  const cellFlow = (span: number, from: number): Flow => {
    const own = widths.slice(from, from + span);
    return { mode: 'cell', room: own.every((w) => w !== null) ? own.reduce<number>((a, b) => a + b!, 0) + across * (span - 1) : null, stretch: !align || align === 'stretch' || align === 'normal' };
  };

  interface Cell { key: string; child: (u: Up) => ReactNode; node: Node | null; hidden: boolean }
  const things: Array<{ item: Cell; node: Node | null }> = [];
  const loose: ReactNode[] = [];
  // With known widths all cells stand in one wrapping row: they keep their place in the tree when others come and go.
  const flat = widths.every((w) => w !== null);
  const add = (key: string, n: Node | null, child: (u: Up) => ReactNode, hidden = false) => things.push({ item: { key, child, node: n, hidden }, node: n });
  for (const [pseudo, key] of [[before, 'before'], [after, 'after']] as const) if (pseudo && isOut(pseudo)) loose.push(<Pseudo key={key} node={pseudo} flow={up.flow} inText={false} />);
  if (before && !isOut(before)) add('before', before, (u) => <Pseudo node={before} flow={u.flow} inText={false} />);
  for (let i = 0; i < items.length;) {
    const item = items[i];
    if (!isWords(item)) {
      if (item.kind === 'out' || item.kind === 'none' || (item.hidden && !item.seen && !flat)) loose.push(draw(item, up));
      else add(item.key, item.node ?? item.drawn, (u) => draw(item, u), item.hidden);
      i++;
      continue;
    }
    const run = sentence(items, i);
    i += run.length;
    const shown = showSentence(run, up, node);
    if (shown !== null) add(item.key, null, () => <Text style={textStyle(node.text)} {...linesOf(node)}>{shown}</Text>);
  }
  if (after && !isOut(after)) add('after', after, (u) => <Pseudo node={after} flow={u.flow} inText={false} />);

  things.sort((a, b) => Number(a.node?.css.order ?? 0) - Number(b.node?.css.order ?? 0));
  const away = flat ? things.filter((c) => c.item.hidden) : [];
  const cells = placeCells(away.length ? things.filter((c) => !c.item.hidden) : things, tracks.length, css['grid-template-areas']);
  type Placed = (typeof cells)[number];
  const inner = (cell: Placed): Style => {
    const own = tracks.slice(cell.col, cell.col + cell.cols);
    const known = widths.slice(cell.col, cell.col + cell.cols);
    const self = cell.item.node?.css['align-self'];
    const middle = self && self !== 'auto' ? self : align;
    const s: Style = { justifyContent: middle === 'center' ? 'center' : middle === 'end' || middle === 'flex-end' ? 'flex-end' : 'flex-start' };
    const side = cell.item.node?.css['justify-self'] ?? justify;
    if (side && side !== 'stretch' && side !== 'normal' && side !== 'auto') s.alignItems = side === 'center' ? 'center' : side === 'end' || side === 'flex-end' ? 'flex-end' : 'flex-start';
    if (known.every((w) => w !== null)) s.width = known.reduce<number>((a, b) => a + b!, 0) + across * (cell.cols - 1);
    else if (own.some((t) => t.fr)) { s.flexGrow = own.reduce((a, t) => a + (t.fr ?? 0), 0); s.flexBasis = 0; s.flexShrink = 1; } else s.flexShrink = own.some((t) => t.auto) ? 1 : 0;
    if (own.length === tracks.length && known.some((w) => w === null)) { s.flexGrow = 1; s.flexBasis = 0; }
    return s;
  };
  const rowHeight = toPx(css['grid-auto-rows'], node.text.size, node.env);
  const drawCell = (cell: Placed, extra?: Style) => {
    if (rowHeight) extra = { ...extra, height: rowHeight * cell.rows + down * (cell.rows - 1) };
    const u: Up = { ...up, flow: cellFlow(cell.cols, cell.col) };
    return <View key={cell.item.key} style={[inner(cell), extra]}><UpContext.Provider value={u}>{cell.item.child(u)}</UpContext.Provider></View>;
  };

  // Something beside several rows (a photo left of three lines): columns side by side instead of rows.
  if (cells.some((c) => c.rows > 1) && cells.every((c) => c.cols === 1)) {
    return <>
      {loose}
      <View style={{ flexDirection: 'row', columnGap: across, alignItems: align === 'center' ? 'center' : align === 'start' ? 'flex-start' : 'stretch' }}>
        {tracks.map((_, col) => {
          const mine = cells.filter((c) => c.col === col).sort((a, b) => a.row - b.row);
          return mine.length ? <View key={col} style={[inner(mine[0]), { rowGap: down }]}>{mine.map((c) => drawCell(c, { width: undefined, flexGrow: mine.length === 1 ? 1 : 0, flexBasis: 'auto' }))}</View> : <View key={col} style={widths[col] !== null ? { width: widths[col]! } : undefined} />;
        })}
      </View>
    </>;
  }
  if (flat) {
    const sorted = [...cells].sort((a, b) => a.row - b.row || a.col - b.col);
    const start = (col: number) => widths.slice(0, col).reduce<number>((sum, w) => sum + w! + across, 0);
    const total = start(widths.length) - across;
    const boxes = sorted.map((cell, i) => {
      const ahead = sorted[i - 1]?.row === cell.row ? sorted[i - 1].col + sorted[i - 1].cols : 0;
      const last = sorted[i + 1]?.row !== cell.row;
      const free = total - (start(cell.col + cell.cols) - across);
      const s: Style = { width: (inner(cell).width as number) - 0.02 };
      if (cell.col > ahead) s.marginLeft = start(cell.col) - start(ahead);
      if (last && i < sorted.length - 1 && free > 0.5) s.marginRight = free - 0.02;
      return drawCell(cell, s);
    });
    for (const { item } of away) boxes.push(<View key={item.key} style={{ display: 'none' }}><UpContext.Provider value={up}>{item.child(up)}</UpContext.Provider></View>);
    return <>
      {loose}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: across, rowGap: down, width: total + 0.1, alignContent: 'flex-start', flexGrow: css.height && new Set(cells.map((c) => c.row)).size === 1 ? 1 : 0 }}>{boxes}</View>
    </>;
  }
  const rows = new Map<number, Placed[]>();
  for (const cell of cells) rows.set(cell.row, [...(rows.get(cell.row) ?? []), cell]);
  const lines = [...rows.entries()].sort(([a], [b]) => a - b);
  return <>
    {loose}
    {lines.map(([row, own], i) => {
      const line: ReactNode[] = [];
      let col = 0;
      for (const cell of own.sort((a, b) => a.col - b.col)) {
        for (; col < cell.col; col++) line.push(<View key={`empty${col}`} style={widths[col] !== null ? { width: widths[col]! } : { flexGrow: tracks[col].fr ?? 0, flexBasis: 0 }} />);
        line.push(drawCell(cell));
        col = cell.col + cell.cols;
      }
      for (; col < tracks.length; col++) line.push(<View key={`empty${col}`} style={widths[col] !== null ? { width: widths[col]! } : { flexGrow: tracks[col].fr ?? 0, flexBasis: 0 }} />);
      return <View key={row} style={{ flexDirection: 'row', columnGap: across, marginTop: i && down ? down : 0, flexGrow: css.height && lines.length === 1 ? 1 : 0 }}>{line}</View>;
    })}
  </>;
}

// ---------- the element ----------
const PRESSED = new Set(['a', 'button', 'summary', 'label']);
const LIVE = new Set(['form', 'label', 'button', 'a', 'details', 'summary', 'dialog', 'fieldset']);
const isLive = (t: string, p: Props): boolean => {
  if (/^(input|select|textarea)$/.test(t)) return false; // fields.tsx makes their own
  if (LIVE.has(t) || p.ref || p.id || p.onClick) return true;
  for (const name in p) if (name.startsWith('on')) return true;
  return false;
};
const PLAIN = /^(margin|align|flex|position|zIndex|top|left|right|bottom|opacity|width|maxWidth|minWidth|transform|pointerEvents)/;

export function El({ t, p, at, slot, trim }: ElProps): ReactNode {
  const up = useContext(UpContext);
  const [, again] = useReducer((n: number) => n + 1, 0);
  const store = useRef<Memory>(null);
  const memory = (store.current ??= { told: new Map(), facade: null, open: null, openProp: undefined, width: null, shown: null, edges: NO_EDGES, again });
  const mySlot = slot ?? up.slot;
  if (t === 'details') {
    if (memory.open === null || memory.openProp !== p.open) { memory.open = Boolean(p.open); memory.openProp = p.open; }
    p = { ...p, open: memory.open };
  }
  let node = t === 'html' ? up.node : nodeOf(up.node, { t, p }, at ?? up.place);
  const actual = kindOf(node, { t, p }, memory);
  // display: none keeps what is inside (a half-filled form behind another tab), once it was seen.
  const gone = actual === 'none';
  const kind = gone ? memory.shown?.kind ?? 'none' : actual;
  if (gone) node = memory.shown?.node ?? node;
  else memory.shown = { node, kind };

  if (memory.facade === null && isLive(t, p)) memory.facade = new Facade(t);
  const facade = memory.facade;
  if (facade) {
    facade.props = p; facade.node = node; facade.page = up.page; facade.parent = up.el;
    if (t === 'details') facade.control.toggle = () => { memory.open = !memory.open; again(); (p.onToggle as ((e: unknown) => void) | undefined)?.(makeEvent('toggle', facade)); };
  }

  useLayoutEffect(() => { mySlot?.tell(memory, actual, memory.edges, node); });
  const place = useRef(mySlot);
  place.current = mySlot;
  useLayoutEffect(() => () => { place.current?.tell(memory, null); }, [memory]);
  useLayoutEffect(() => {
    if (!facade) return undefined;
    up.el?.children.add(facade);
    const id = facade.id;
    if (id) up.page.ids.set(id, facade);
    return () => { up.el?.children.delete(facade); if (id && up.page.ids.get(id) === facade) up.page.ids.delete(id); };
  }, [facade, up.el, up.page, p.id]);
  // What the phone's back button closes first: pop-ups and open menus, not fold-outs in the page.
  const menu = t === 'button' && String(p['aria-expanded']) === 'true' && (p['aria-haspopup'] !== undefined || inBar(node));
  const sheet = (menu || String(p['aria-modal']) === 'true') && !gone;
  const tapAgain = useRef<unknown>(null);
  useEffect(() => { tapAgain.current = p.onClick; });
  useEffect(() => {
    if (!sheet) return undefined;
    const open: Sheet = { facade, close: menu ? () => (tapAgain.current as ((e: unknown) => void) | undefined)?.(makeEvent('click', facade as Facade)) : null };
    here.sheets.add(open);
    return () => { here.sheets.delete(open); };
  }, [sheet, menu, facade]);
  const ref = p.ref as ((el: unknown) => void) | { current: unknown } | undefined;
  useLayoutEffect(() => {
    if (!ref || !facade) return undefined;
    if (typeof ref === 'function') { const undo = ref(facade) as unknown; return typeof undo === 'function' ? (undo as () => void) : () => { ref(null); }; }
    ref.current = facade;
    return () => { ref.current = null; };
  }, [ref, facade]);

  if (kind === 'none') return null;
  if (gone && kind === 'text' && up.inText) return null;
  if (t === 'br') return up.inText ? <Text>{'\n'}</Text> : null;

  // ---------- taps ----------
  const onClick = p.onClick as PressLink['onClick'];
  const link: PressLink | null = facade && (onClick || PRESSED.has(t)) ? { el: facade, onClick, up: up.press } : up.press;
  const pressable = facade !== null && !p.disabled && (Boolean(onClick) || t === 'button' || t === 'summary' || t === 'label' || (t === 'a' && Boolean(p.href)));
  const press = pressable ? () => tapOn(link!) : undefined;
  if (facade && !facade.control.click) facade.control.click = () => (t === 'form' ? sendForm(facade, null) : tapOn({ el: facade, onClick: facade.props.onClick as PressLink['onClick'], up: up.press }));

  const flow: Flow = node.css.position === 'fixed' ? { mode: 'block', room: node.env.width, stretch: true } : up.flow;
  memory.edges = flow.mode === 'block' && kind === 'block' ? { top: ownMargin(node, 'top'), bottom: ownMargin(node, 'bottom') } : NO_EDGES;
  const words: Partial<Up> = {
    action: up.action || t === 'a' || t === 'button',
    raw: up.raw || p.translate === 'no' || t === 'code' || t === 'pre',
  };

  // ---------- a piece of text inside a line ----------
  if (kind === 'text' && up.inText) {
    const inside: Up = { ...up, ...words, node, press: link, el: facade ?? up.el, slot: null, place: null };
    const items = read(p.children, node, memory);
    const color = background(node).color;
    const before = pseudoOf(node, 'before');
    const after = pseudoOf(node, 'after');
    return (
      <Text style={[textStyle(node.text, true), color ? { backgroundColor: color } : null]} onPress={press} {...access(t, p, up)}>
        <UpContext.Provider value={inside}>
          {before ? <Pseudo node={before} flow={flow} inText /> : null}
          {inlineChildren(items, inside, node)}
          {after ? <Pseudo node={after} flow={flow} inText /> : null}
        </UpContext.Provider>
      </Text>
    );
  }

  // ---------- pictures and fields ----------
  let style: Style = gone ? { display: 'none' } : boxStyle(node, flow);
  if (kind === 'block' && style.width === undefined && flow.room !== null && flow.mode !== 'row' && (style.alignSelf && style.alignSelf !== 'stretch' || !flow.stretch && !style.alignSelf)) {
    // Not stretched: as wide as its content wants to be. The phone finds that out for words, not for pictures.
    const wanted = outerSize({ t, p }, node, flow.room);
    if (wanted && wanted.max >= flow.room) style = { ...style, alignSelf: 'stretch' };
  }
  if (trim) style = { ...style, marginTop: (Number(style.marginTop) || 0) - trim };
  const view = facade ? (v: unknown) => { facade.view = v as View | null; } : undefined;
  if (t === 'img') return <Img node={node} style={style} p={p} press={press} facade={facade} />;
  if (t === 'svg') return <Svg node={node} style={style} p={p} press={press} />;
  if (t === 'video') return <VideoBox node={node} style={style} p={p} facade={facade} />;
  if (t === 'canvas' || t === 'audio' || t === 'iframe') return <View style={style} />;
  if (t === 'input' || t === 'textarea') return <Field t={t} node={node} style={style} p={p} up={up} />;
  if (t === 'select') return <SelectField node={node} style={style} p={p} up={up} />;

  // ---------- boxes ----------
  const d = displayOf(node);
  const { css } = node;
  let children = p.children;
  const room = memory.width ?? contentRoom(node, flow);
  if (css['container-type'] && room !== null && node.env.box !== room) { node.env = { ...node.env, box: room }; node.kids.clear(); }
  if (t === 'details') {
    const isOpen = Boolean(memory.open);
    const all: Array<{ words?: string; element?: ReactElement; key: string }> = [];
    flatten(children, '', all);
    children = all.filter((c) => (c.element && tagOf(c.element) === 'summary') || isOpen).map((c) => (c.element ? <Fragment key={c.key}>{c.element}</Fragment> : c.words));
  }
  const lines = !isFlex(d) && !isGrid(d) && d !== 'table-row';
  const items = read(children, node, memory, lines);
  // A picture that fills its frame is tied to the frame's edges (one drawn by a component is not known yet).
  const frame = Boolean(css['aspect-ratio'] || (css.height && css.height !== 'auto'));
  if (style.position === 'static' && items.some((i) => !isWords(i) && (i.el ? i.el.t === 'img' && fillsFrame(i.node!) : frame))) style = { ...style, position: 'relative' };
  const before = pseudoOf(node, 'before');
  const after = pseudoOf(node, 'after');
  const scrollX = /auto|scroll/.test(css['overflow-x'] ?? '') && !(/auto|scroll/.test(css['overflow-y'] ?? '') && (css['max-height'] || css.height || css['flex-grow']));
  const scrollY = /auto|scroll/.test(css['overflow-y'] ?? '') && Boolean(css['max-height'] || css.height || css['flex-grow'] || isOut(node));
  const base: Up = { ...up, ...words, node, inText: false, press: link, el: facade ?? up.el, slot: null, place: null, flow };
  let inside: Style = {};
  let content: ReactNode;
  let onLayout: ((e: LayoutChangeEvent) => void) | undefined;

  if (isFlex(d) || isGrid(d)) {
    const { tracks, needsWidth } = isGrid(d) ? gridTracks(node, room) : { tracks: [], needsWidth: false };
    inside = flexInside(node, items.filter((i) => isWords(i) || !i.hidden).length);
    if (needsWidth && memory.width === null) {
      onLayout = (e) => {
        const width = Math.round(e.nativeEvent.layout.width) - (Number(style.paddingLeft) || 0) - (Number(style.paddingRight) || 0) - (Number(style.borderLeftWidth) || 0) - (Number(style.borderRightWidth) || 0);
        if (width > 0 && memory.width !== width) { memory.width = width; again(); }
      };
    }
    const columns = css['grid-auto-flow']?.startsWith('column') && !tracks.length;
    if (tracks.length > 1) {
      inside = {};
      content = <Grid items={items} up={{ ...base, flow: { mode: 'cell', room, stretch: true } }} node={node} before={before} after={after} width={room} />;
    } else {
      const row = columns || String(inside.flexDirection).startsWith('row');
      const stretch = inside.alignItems === undefined || inside.alignItems === 'stretch';
      if (columns) inside.flexDirection = 'row';
      const only = isGrid(d) && items.length === 1 && stretch;
      const wraps = /^wrap/.test(css['flex-wrap'] ?? '');
      const members = row && !columns && isFlex(d) && room !== null && !(before && !isOut(before)) && !(after && !isOut(after)) ? items.filter((i) => (isWords(i) ? !isBlank(i) : !i.hidden && i.kind !== 'out')) : null;
      const lines = members && wraps ? wrapWidths(members, node, room!) : null;
      const widths = members && !wraps ? rowWidths(members, node, room!) : null;
      const own: Up = { ...base, flow: { mode: row ? 'row' : isGrid(d) ? (only && css.height ? 'cell' : 'block') : 'column', room, stretch } };
      const size = columns ? toPx(css['grid-auto-columns']?.replace(/^minmax\(([^,]+),.*$/, '$1'), node.text.size, node.env, room ?? undefined) : undefined;
      let nth = 0;
      const place = (child: ReactNode, key: string, hidden: boolean) => {
        if (hidden) return <View key={key} style={{ display: 'none' }}><UpContext.Provider value={own}>{child}</UpContext.Provider></View>;
        const { width, grow, exact } = lines![nth++];
        // A little less, and growing: a line stays a line when words are a hair wider than worked out.
        return <View key={key} style={!exact ? { flexShrink: 0 } : grow ? { flexGrow: grow, flexBasis: width - 4 } : { width: width - 0.01 }}><UpContext.Provider value={{ ...own, flow: { mode: 'cell', room: exact ? width : null, stretch } }}>{child}</UpContext.Provider></View>;
      };
      const tell = (child: ReactNode, key: string, hidden: boolean) => <UpContext.Provider key={key} value={{ ...own, flow: { ...own.flow, own: hidden ? null : widths![nth++] } }}>{child}</UpContext.Provider>;
      content = <UpContext.Provider value={own}><Boxes items={items} up={own} node={node} before={before} after={after} wrap={lines ? place : widths ? tell : size ? (child, key, hidden) => <View key={key} style={hidden ? { display: 'none' } : { width: size }}><UpContext.Provider value={{ ...own, flow: { mode: 'cell', room: size, stretch: true } }}>{child}</UpContext.Provider></View> : undefined} /></UpContext.Provider>;
    }
  } else if (d === 'table-row') {
    inside = { flexDirection: 'row' };
    let table: Node | null = node.parent;
    while (table && displayOf(table) !== 'table') table = table.parent;
    const columns = table?.memo.columns as number[] | null | undefined;
    const own: Up = { ...base, flow: { mode: 'row', room: null, stretch: true } };
    let col = 0;
    const cell = (child: ReactNode, key: string, hidden: boolean, item?: Item) => {
      if (hidden || !columns) return child;
      const span = Number((item && !isWords(item) && item.el?.p.colSpan) || 1);
      const width = columns.slice(col, col + span).reduce((a, b) => a + b, 0);
      col += span;
      return <UpContext.Provider key={key} value={{ ...own, flow: { ...own.flow, own: width } }}>{child}</UpContext.Provider>;
    };
    content = <UpContext.Provider value={own}><Boxes items={items} up={own} node={node} before={before} after={after} wrap={cell} /></UpContext.Provider>;
  } else {
    if (d === 'table-cell') {
      const known = flow.own !== undefined && flow.own !== null ? { width: flow.own, flexGrow: 0, flexShrink: 0, flexBasis: undefined } : null;
      style = { flexGrow: Number(p.colSpan ?? 1) || 1, flexShrink: 1, flexBasis: 0, justifyContent: css['vertical-align'] === 'top' ? 'flex-start' : 'center', ...style, ...known };
    }
    if (d === 'table') {
      const wide = room ?? flow.room;
      const columns = wide === null ? null : tableColumns(p.children as ReactNode, node, wide, room !== null);
      node.memo.columns = columns;
      if (columns) style = { ...style, width: columns.reduce((a, b) => a + b, 0) + sideRoom(node, flow.room) };
    }
    if (t === 'button') inside = { justifyContent: 'center' };
    const own: Up = { ...base, flow: { mode: 'block', room, stretch: true, shares: true } };
    const textOnly = items.length > 0 && items.every((i) => isWords(i) || i.kind === 'text');
    const outside = (before && isOut(before)) || (after && isOut(after));
    // Only words and no box around them: one <Text> is enough.
    if (textOnly && !outside && !scrollX && !scrollY && !(before && displayOf(before) !== 'inline') && !(after && displayOf(after) !== 'inline') && Object.keys(style).every((k) => PLAIN.test(k)) && css['list-style-type'] === undefined && t !== 'li' && t !== 'summary') {
      const inner: Up = { ...own, inText: true };
      // A word that is wider than its box sticks out of it in a browser; the phone would cut it in two.
      if (room !== null && node.text.space !== 'nowrap' && node.css['overflow-wrap'] !== 'anywhere' && node.css['word-break'] !== 'break-all') {
        const longest = innerSize(p.children as ReactNode, node, room)?.min ?? 0;
        const over = longest - room;
        if (over > 1 && over < 60) style = { ...style, width: Math.ceil(longest) + 1, flexShrink: 0, flexGrow: 0, flexBasis: undefined, maxWidth: undefined, marginRight: (Number(style.marginRight) || 0) - Math.ceil(over) - 1 };
      }
      const shown = inlineChildren(items, inner, node, true);
      if (!shown.length && !before && !after) return <View ref={view} style={style} />;
      // The same for a flex item that may get narrower than its longest word ("min-width: 0").
      const squeezed = room === null && style.minWidth === 0 && node.text.space !== 'nowrap' && node.css['overflow-wrap'] !== 'anywhere' && !node.css.overflow;
      const least = squeezed ? innerSize(p.children as ReactNode, node, null)?.min ?? 0 : 0;
      const framed = (words: ReactElement) => (least ? <View style={style}>{words}</View> : words);
      return portaled(node, up, framed(
        <Text ref={view} style={wordsBox(textStyle(node.text), least ? { minWidth: Math.ceil(least * 1.03) + 1 } : style)} {...linesOf(node)} onPress={press} {...access(t, p, up)}>
          <UpContext.Provider value={inner}>
            {before ? <Pseudo node={before} flow={flow} inText /> : null}
            {shown}
            {after ? <Pseudo node={after} flow={flow} inText /> : null}
          </UpContext.Provider>
        </Text>,
      ));
    }
    // A flex item is never narrower than the buttons in it: too narrow a line would put them one below the other.
    if (flow.mode === 'row' && !textOnly && style.minWidth === undefined && style.width === undefined && css.overflow === undefined && items.some((i) => !isWords(i) && i.kind === 'box') && items.every((i) => (isWords(i) ? isBlank(i) : i.kind !== 'text' && i.kind !== 'block'))) {
      const narrowest = innerSize(p.children as ReactNode, node, null)?.min ?? 0;
      if (narrowest > 0) style = { ...style, minWidth: Math.ceil(narrowest + sideRoom(node, flow.room)) };
    }
    // "Lines" asks whether this box itself hands margins on, "own" is what the children get.
    const shares = flow.mode === 'block' && Boolean(flow.shares);
    if (shares) memory.edges = outerEdges(node, items);
    const aside = after?.css.float === 'right' && !isOut(after) ? after : null;
    let body: ReactNode = <Lines items={items} up={own} node={node} before={before} after={aside ? null : after} open={shares} />;
    if (aside) {
      // "float: right" behind the words: at the end of their last line, or below it when that is full.
      const sign = contentText(aside);
      const ends = wordLines(items.map((i) => (isWords(i) ? i.words : '')).join(''), node.text, room ?? node.env.width);
      const fits = ends[ends.length - 1] + wordsWidth(sign, aside.text) <= (room ?? node.env.width);
      const foot = Number(style.paddingBottom) || 0;
      style = { ...style, position: style.position === 'static' ? 'relative' : style.position, paddingBottom: fits ? foot : Math.max(foot, aside.text.size * 1.55) };
      body = <>{body}<Text style={[textStyle(aside.text) as Style, { position: 'absolute', right: Number(style.paddingRight) || 0, top: (Number(style.paddingTop) || 0) + (ends.length - (fits ? 1 : 0)) * (lineHeight(node.text) ?? node.text.size * 1.2) }]}>{sign}</Text></>;
    }
    if (shares && isPainted(node)) {
      // Its colour ends where the box ends, so the margins of its children go around it.
      const over = total(memory.edges.top) - total(ownMargin(node, 'top'));
      const below = total(memory.edges.bottom) - total(ownMargin(node, 'bottom'));
      if (over || below) {
        style = { ...style, marginTop: (Number(style.marginTop) || 0) + over, marginBottom: (Number(style.marginBottom) || 0) + below };
        body = <>{over ? <View style={{ marginTop: -over }} /> : null}{body}{below ? <View style={{ marginTop: -below }} /> : null}</>;
      }
    }
    const mark = marker(t, node, at ?? up.place, memory);
    // The mark is placed beside its own line, not beside the whole page.
    if (mark && style.position === 'static') style = { ...style, position: 'relative' };
    content = <UpContext.Provider value={own}>{mark}{body}</UpContext.Provider>;
  }

  if (scrollX || scrollY) {
    const { paddingTop, paddingRight, paddingBottom, paddingLeft, ...outer } = style;
    return portaled(node, up, (
      <ScrollView
        ref={(v) => { if (facade) { facade.view = v as unknown as View; facade.control.scrollTo = (x, y) => v?.scrollTo({ x, y, animated: true }); } }}
        horizontal={scrollX} nestedScrollEnabled showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        style={[{ flexGrow: 0, flexShrink: scrollY ? 1 : 0 }, outer]}
        contentContainerStyle={[{ paddingTop, paddingRight, paddingBottom, paddingLeft } as Style, scrollX ? { minWidth: '100%' } : null, inside, scrollX && !isFlex(d) && !isGrid(d) ? { flexDirection: 'column' } : null]}
        onLayout={onLayout}
        scrollEventThrottle={32}
        onScroll={(e) => { if (!facade) return; const n = e.nativeEvent; facade.scrollLeft = n.contentOffset.x; facade.scrollTop = n.contentOffset.y; facade.scrollWidth = n.contentSize.width; facade.box.width = n.layoutMeasurement.width; (p.onScroll as ((e: unknown) => void) | undefined)?.(makeEvent('scroll', facade)); }}
        {...access(t, p, up)}
      >
        {content}
      </ScrollView>
    ));
  }
  const all = [style, inside] as Style[];
  if (press) return portaled(node, up, <Pressable ref={view} disabled={Boolean(p.disabled)} onPress={press} onLayout={onLayout ?? measure(facade)} style={({ pressed }) => (pressed && t !== 'label' && t !== 'div' && t !== 'section' ? [...all, { opacity: 0.75 }] : all)} {...access(t, p, up)}>{content}</Pressable>);
  return portaled(node, up, <View ref={view} style={all} onLayout={onLayout ?? measure(facade)} {...access(t, p, up)}>{content}</View>);
}
Object.assign(El, { native: true, element: true });

const measure = (facade: Facade | null) => (facade ? (e: LayoutChangeEvent) => { facade.box = e.nativeEvent.layout; } : undefined);

/** position: fixed – above the page instead of in it. position: sticky – moves along at the top. */
function portaled(node: Node, up: Up, child: ReactElement): ReactElement {
  if (node.css.position === 'fixed') return <><BarColor node={node} up={up} /><Portal z={Number(node.css['z-index']) || 0} page={up.page}>{child}</Portal></>;
  if (node.css.position === 'sticky' && node.css.top !== undefined && node.css.top !== 'auto' && up.flow.mode !== 'row') return <Sticky node={node} up={up}>{child}</Sticky>;
  return child;
}

/** A bar fixed along the top gives the phone's status bar its colour. */
function BarColor({ node, up }: { node: Node; up: Up }): null {
  const { css } = node;
  const color = css.top !== undefined && toPx(css.top, node.text.size, node.env) === 0 && css.bottom === undefined ? background(node).color : undefined;
  useLayoutEffect(() => { if (color) up.page.top(color); });
  return null;
}

function Sticky({ node, up, children }: { node: Node; up: Up; children: ReactElement }): ReactNode {
  const { page } = up;
  const holder = useRef<View>(null);
  const [start, setStart] = useState<number | null>(null);
  const top = toPx(node.css.top, node.text.size, node.env) ?? 0;
  const color = background(node).color;
  useLayoutEffect(() => { if (start !== null && start <= 1 && color) page.top(color); });
  const place = () => {
    const to = page.scrollNode();
    if (to) holder.current?.measureLayout(to as never, (_x, y) => setStart(Math.round(y)), () => {});
  };
  const from = start === null ? null : Math.max(0, start - top);
  return (
    <Animated.View ref={holder} onLayout={place} style={{ zIndex: Number(node.css['z-index']) || 1, transform: from === null ? undefined : [{ translateY: page.scrollY.interpolate({ inputRange: [from, from + 1], outputRange: [0, 1], extrapolateLeft: 'clamp' }) }] }}>
      {children}
    </Animated.View>
  );
}

/** Bullets and numbers of lists, the small triangle of a fold-out. */
function marker(t: string, node: Node, place: Place | null, memory: Memory): ReactNode {
  const { bullets } = node.text;
  if (t === 'summary' && !node.css.display && bullets.startsWith('disclosure')) {
    // The browser's own small triangle in front of a fold-out.
    return <Text style={[textStyle(node.text) as Style, { position: 'absolute', left: Number(boxStyle(node, { mode: 'block', room: null, stretch: true }).paddingLeft) || 0 }]}>{node.parent && 'open' in node.parent.attrs ? '▾' : '▸'}</Text>;
  }
  if (t !== 'li' || bullets === 'none' || node.css.display) return null;
  void memory;
  const mark = bullets === 'decimal' ? `${(place?.index ?? 0) + 1}.` : bullets === 'circle' ? '◦' : bullets === 'square' ? '▪' : bullets.startsWith('"') ? bullets.slice(1, -1) : '•';
  return <Text style={[textStyle(node.text) as Style, { position: 'absolute', right: '100%', paddingRight: 7 }]}>{mark}</Text>;
}

/** What people who listen to the screen hear. */
function access(t: string, p: Props, up: Up): Style {
  const out: Style = {};
  const label = p['aria-label'] as string | undefined;
  if (label) out.accessibilityLabel = up.page.translate?.(label) ?? label;
  if (p['aria-hidden'] === true || p['aria-hidden'] === 'true') { out.accessibilityElementsHidden = true; out.importantForAccessibility = 'no-hide-descendants'; }
  if (t === 'button' || t === 'summary') out.accessibilityRole = 'button';
  else if (t === 'a' && p.href) out.accessibilityRole = 'link';
  else if (/^h[1-6]$/.test(t)) out.accessibilityRole = 'header';
  if (p.disabled || p['aria-expanded'] !== undefined || p['aria-selected'] !== undefined || p['aria-pressed'] !== undefined) {
    out.accessibilityState = { disabled: Boolean(p.disabled), expanded: p['aria-expanded'] === undefined ? undefined : String(p['aria-expanded']) === 'true', selected: String(p['aria-selected'] ?? p['aria-pressed']) === 'true' };
  }
  if (p.role === 'status' || p.role === 'alert' || p['aria-live']) out.accessibilityLiveRegion = p.role === 'alert' ? 'assertive' : 'polite';
  if (typeof p.id === 'string') out.nativeID = p.id;
  if (typeof p['data-testid'] === 'string') out.testID = p['data-testid'];
  return out;
}
