import { Children, Fragment, isValidElement, useState, type ReactElement, type ReactNode } from 'react';
import { Image, PixelRatio, Platform, Pressable, Text, View, type ImageStyle, type LayoutChangeEvent } from 'react-native';
import { classList, resolve, toPx, type Node } from './css';
import { makeEvent, type Facade } from './dom';
import { assetFor, OWN_SHAPES } from './assets';
import { paint, readTransform, SAME, type Matrix, type Shape } from './svg';
import { textStyle } from './layout';

type Style = Record<string, unknown>;
type Props = Record<string, unknown> & { children?: ReactNode };

const FIT: Record<string, ImageStyle['resizeMode']> = { cover: 'cover', contain: 'contain', fill: 'stretch', none: 'center', 'scale-down': 'contain' };
/** A picture that fills its frame is tied to the frame's edges, which works for every kind of frame. */
export const fillsFrame = ({ css, parent }: Node): boolean => css.width === '100%' && css.height === '100%' && css.position !== 'absolute' && Boolean(parent && (parent.css['aspect-ratio'] || (parent.css.height && parent.css.height !== 'auto')));
/** Shape of pictures seen before, so a page does not jump the second time. */
const shapes = new Map<string, number>(Object.entries(OWN_SHAPES));

export function Img({ node, style, p, press, facade }: { node: Node; style: Style; p: Props; press?: () => void; facade: Facade | null }) {
  const src = typeof p.src === 'string' ? p.src : ((p.src as { src?: string } | null)?.src ?? '');
  const [failed, setFailed] = useState<string | null>(null);
  const [, seen] = useState(0);
  const attribute = Number(p.width) / Number(p.height);
  const ratio = shapes.get(src) ?? (attribute || undefined);
  const s: Style = { ...style };
  const { css } = node;
  const auto = (v: string | undefined) => v === undefined || v === 'auto';
  if (s.position !== 'absolute' || (css.left === undefined && css.right === undefined)) {
    if (auto(css.width) && auto(css.height) && s.aspectRatio === undefined) {
      if (p.width) s.width ??= Number(p.width);
      if (p.height && !ratio) s.height ??= Number(p.height);
    }
    if ((s.width === undefined || s.height === undefined) && s.aspectRatio === undefined && ratio) s.aspectRatio = ratio;
    if (s.width === undefined && s.height === undefined && s.maxWidth) s.width = '100%';
  }
  if (s.position === 'static') s.position = 'relative'; // its own parts are tied to its edges
  // The phone would add the height of the picture file itself.
  if (typeof s.width === 'number' && s.height === undefined && s.aspectRatio) s.height = s.width / Number(s.aspectRatio);
  if (fillsFrame(node)) {
    delete s.width; delete s.height; delete s.aspectRatio;
    Object.assign(s, { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 });
  }
  const source = assetFor(src);
  const radius = Object.fromEntries(Object.entries(s).filter(([k]) => /Radius$/.test(k)));
  if (!src || failed === src) {
    const alt = typeof p.alt === 'string' ? p.alt : '';
    return <View style={s}>{alt && failed ? <Text style={textStyle(node.text)} numberOfLines={2}>{alt}</Text> : null}</View>;
  }
  // A picture that can be tapped sits in a button, which then takes its place and size.
  const held = press && (typeof s.height === 'string' || typeof s.width === 'string' || s.position === 'absolute' || s.aspectRatio !== undefined);
  const size: Style = held ? { width: '100%', height: '100%' } : s;
  const picture = (
    <Image
      source={source}
      style={[size, radius, { resizeMode: FIT[css['object-fit'] ?? 'fill'] ?? 'stretch' }] as unknown as ImageStyle}
      accessibilityLabel={typeof p.alt === 'string' && p.alt ? p.alt : undefined}
      accessible={Boolean(p.alt)}
      fadeDuration={120}
      resizeMethod={Platform.OS === 'android' ? 'resize' : undefined}
      onLoad={(e) => {
        const size = (e.nativeEvent as { source?: { width: number; height: number } })?.source;
        if (size?.width && size.height && !shapes.has(src)) { shapes.set(src, size.width / size.height); seen((n) => n + 1); }
        if (facade) { (facade as unknown as Style).naturalWidth = size?.width ?? 1; (facade as unknown as Style).complete = true; }
        (p.onLoad as ((e: unknown) => void) | undefined)?.(makeEvent('load', facade!));
      }}
      onError={() => { setFailed(src); (p.onError as ((e: unknown) => void) | undefined)?.(makeEvent('error', facade!)); }}
    />
  );
  return press ? <Pressable onPress={press} style={held ? s : undefined}>{picture}</Pressable> : picture;
}

// ---------- drawings ----------
const NAMES: Record<string, string> = { strokeWidth: 'stroke-width', strokeLinecap: 'stroke-linecap', strokeLinejoin: 'stroke-linejoin', strokeDasharray: 'stroke-dasharray', fillRule: 'fill-rule', fillOpacity: 'fill-opacity', strokeOpacity: 'stroke-opacity', textAnchor: 'text-anchor', fontSize: 'font-size', fontWeight: 'font-weight', dominantBaseline: 'dominant-baseline' };
const TAKES = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-dasharray', 'fill-opacity', 'stroke-opacity', 'font-size', 'font-weight', 'text-anchor'];
interface Label { x: number; y: number; text: string; color: string; size: number; weight: string; anchor: string; turn: number }

function collect(children: ReactNode, node: Node, up: Record<string, string>, move: Matrix, opacity: number, shapesOut: Shape[], labels: Label[]): void {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const e = child as ReactElement<{ children?: ReactNode; t?: string; p?: Props }>;
    if (e.type === Fragment) { collect(e.props.children, node, up, move, opacity, shapesOut, labels); return; }
    const tag = e.props.t;
    if (!tag) {
      // A small component inside the drawing (<Dot />): plain functions only.
      if (typeof e.type === 'function') collect((e.type as (props: unknown) => ReactNode)(e.props), node, up, move, opacity, shapesOut, labels);
      return;
    }
    if (/^(title|desc|defs|clipPath|mask|filter)$/.test(tag)) return;
    const { children: inside, className, style, ...rest } = e.props.p!;
    const a: Record<string, string> = {};
    for (const k in rest) if (rest[k] !== undefined && rest[k] !== null && typeof rest[k] !== 'function') a[NAMES[k] ?? k] = String(rest[k]);
    const own = resolve(node, { tag, classes: classList(className), attrs: {}, style: style as Record<string, unknown> | undefined });
    const now = { ...up };
    for (const name of TAKES) { const v = own.css[name] ?? a[name]; if (v !== undefined && v !== 'inherit') now[name] = v; }
    const moved = readTransform(a.transform, move);
    const clear = opacity * Number(own.css.opacity ?? a.opacity ?? 1);
    if (tag === 'g' || tag === 'svg' || tag === 'a') { collect(inside, own, now, moved, clear, shapesOut, labels); return; }
    const color = (v: string | undefined, other: string) => (v === undefined ? other : v.toLowerCase() === 'currentcolor' ? own.text.color : /^url\(/.test(v) ? own.text.color : v);
    if (tag === 'text') {
      const words: string[] = [];
      Children.forEach(inside, (w) => { if (typeof w === 'string' || typeof w === 'number') words.push(String(w)); else if (isValidElement(w)) words.push(String((w as ReactElement<{ p?: Props }>).props.p?.children ?? '')); });
      labels.push({ x: parseFloat(a.x ?? '0') * moved[0] + moved[4], y: parseFloat(a.y ?? '0') * moved[3] + moved[5], text: words.join(''), color: color(now.fill, own.text.color), size: toPx(now['font-size'], 16, own.env) ?? parseFloat(now['font-size'] ?? '16'), weight: now['font-weight'] ?? '400', anchor: now['text-anchor'] ?? 'start', turn: 0 });
      return;
    }
    const dash = now['stroke-dasharray'];
    shapesOut.push({
      tag, a, move: moved, opacity: clear,
      fill: color(now.fill, '#000000'), stroke: color(now.stroke, 'none'), width: parseFloat(now['stroke-width'] ?? '1'), round: now['stroke-linecap'] === 'round',
      dash: dash && dash !== 'none' ? dash.split(/[\s,]+/).map(Number) : undefined,
    });
  });
}

const painted = new Map<string, string>();
const DENSITY = Math.min(3, PixelRatio.get());

export function Svg({ node, style, p, press }: { node: Node; style: Style; p: Props; press?: () => void }) {
  const [width, setWidth] = useState(0);
  const { css } = node;
  const box = String(p.viewBox ?? `0 0 ${parseFloat(String(p.width ?? 300))} ${parseFloat(String(p.height ?? 150))}`).split(/[\s,]+/).map(Number) as [number, number, number, number];
  const s: Style = { ...style };
  const size = (name: 'width' | 'height') => {
    if (typeof s[name] === 'number') return;
    if (css[name] && css[name] !== 'auto') return;
    const v = p[name];
    if (v === undefined || v === null) return;
    s[name] = typeof v === 'string' && v.endsWith('%') ? v : toPx(typeof v === 'number' ? `${v}px` : /^[\d.]+$/.test(String(v)) ? `${String(v)}px` : String(v), node.text.size, node.env);
  };
  size('width');
  size('height');
  if (s.position === 'static') s.position = 'relative'; // the painted picture inside is tied to its edges
  if (s.width === undefined && s.height === undefined) s.width = '100%';
  if (s.width === undefined || s.height === undefined) s.aspectRatio ??= box[2] / box[3];
  const known = typeof s.width === 'number' ? s.width : typeof s.height === 'number' ? (s.height * box[2]) / box[3] : width;
  const high = typeof s.height === 'number' ? s.height : (known * box[3]) / box[2];
  const shapesOut: Shape[] = [];
  const labels: Label[] = [];
  const up: Record<string, string> = {};
  for (const name of TAKES) { const key = Object.keys(NAMES).find((k) => NAMES[k] === name) ?? name; const v = css[name] ?? (p[key] as string | undefined); if (v !== undefined) up[name] = String(v).toLowerCase() === 'currentcolor' ? node.text.color : String(v); }
  let picture: ReactNode = null;
  if (known > 0) {
    collect(p.children, node, up, SAME, 1, shapesOut, labels);
    const w = Math.min(1600, Math.max(1, Math.round(known * DENSITY)));
    const h = Math.min(1600, Math.max(1, Math.round(high * DENSITY)));
    if (shapesOut.length) {
      const key = `${w}x${h}|${box.join()}|${JSON.stringify(shapesOut)}`;
      let uri = painted.get(key);
      if (!uri) painted.set(key, (uri = paint(shapesOut, box, w, h)));
      picture = <Image source={{ uri }} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} resizeMode="stretch" fadeDuration={0} />;
    }
  }
  const scale = Math.min(known / box[2], high / box[3]);
  const body = (
    <>
      {picture}
      {labels.map((l, i) => {
        const x = (l.x - box[0]) * scale + (known - box[2] * scale) / 2;
        const y = (l.y - box[1]) * scale + (high - box[3] * scale) / 2;
        return <Text key={i} style={{ position: 'absolute', top: y - l.size * scale, left: l.anchor === 'middle' ? x - 100 : l.anchor === 'end' ? x - 200 : x, width: 200, textAlign: l.anchor === 'middle' ? 'center' : l.anchor === 'end' ? 'right' : 'left', color: l.color, fontSize: l.size * scale, lineHeight: l.size * scale * 1.25, fontFamily: Number(l.weight) >= 600 ? 'WorkSans_700Bold' : 'WorkSans_400Regular' }}>{l.text}</Text>;
      })}
    </>
  );
  const onLayout = known > 0 && typeof s.width === 'number' ? undefined : (e: LayoutChangeEvent) => { const w = Math.round(e.nativeEvent.layout.width); if (w !== width) setWidth(w); };
  const hidden = p['aria-hidden'] ? { accessible: false } : { accessibilityLabel: p['aria-label'] as string | undefined };
  if (press) return <Pressable style={s} onPress={press} onLayout={onLayout} {...hidden}>{body}</Pressable>;
  return <View style={s} onLayout={onLayout} {...hidden}>{body}</View>;
}

export { VideoBox } from './video';
