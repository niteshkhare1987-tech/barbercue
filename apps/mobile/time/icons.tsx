import { Image, PixelRatio, View, type ImageStyle } from 'react-native';
import { paint, SAME, type Shape } from '../site/svg';

/** Line icons on a 24 x 24 grid. The installed app has no SVG part, so each is painted once and kept. */
const DRAWN = {
  home: [['path', 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z']],
  clock: [['circle', '12 12 9'], ['path', 'M12 7v5l3 2']],
  face: [['circle', '12 13 8'], ['path', 'M4 12c1-6 5-9 9-9 5 0 7 4 7 8-4 0-7-1-9-4-1 3-3 5-7 5z'], ['path', 'M9.5 16.5c1.5 1.2 3.500 1.200 5 0']],
  user: [['circle', '12 8 4'], ['path', 'M4 21c0-4 3.500-7 8-7s8 3 8 7']],
  cal: [['rect', '3 5 18 16 3'], ['path', 'M3 10h18M8 2v5M16 2v5']],
  arrow: [['path', 'M5 12h14M13 6l6 6-6 6']],
  back: [['path', 'M19 12H5M11 6l-6 6 6 6']],
  heart: [['path', 'M12 20S3 14.500 3 8.500A4.500 4.500 0 0 1 12 7a4.500 4.500 0 0 1 9 1.500C21 14.500 12 20 12 20z']],
  share: [['path', 'M12 15V3M8 7l4-4 4 4M5 12v8h14v-8']],
  nav: [['path', 'M21 3L3 10l8 3 3 8z']],
  phone: [['path', 'M5 3h4l2 5-2.500 1.500a12 12 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z']],
  chat: [['path', 'M21 12a8 8 0 0 1-11.500 7.200L4 21l1.700-5A8 8 0 1 1 21 12z']],
  plus: [['path', 'M12 5v14M5 12h14']],
  check: [['path', 'M5 12.500l4.500 4.500L19 7']],
  bell: [['path', 'M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20h4']],
  tune: [['path', 'M4 7h9M19 7h1M4 17h1M11 17h9'], ['circle', '16 7 2.500'], ['circle', '8 17 2.500']],
  close: [['path', 'M6 6l12 12M18 6L6 18']],
  pin: [['path', 'M12 21s7-6.300 7-11.500a7 7 0 0 0-14 0C5 14.700 12 21 12 21z'], ['circle', '12 9.500 2.500']],
  search: [['circle', '11 11 7'], ['path', 'M20 20l-4-4']],
  next: [['path', 'M9 5l7 7-7 7']],
  star: [['path', 'M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1 5.900-5.200-2.800-5.200 2.800 1-5.900L3.500 9.700l5.900-.8z']],
} as const;
export type IconName = keyof typeof DRAWN;

const kept = new Map<string, string>();
const density = Math.min(3, Math.max(1, PixelRatio.get()));

function shapes(name: IconName, color: string, width: number, filled: boolean): Shape[] {
  return (DRAWN[name] as ReadonlyArray<readonly [string, string]>).map(([tag, value]) => {
    const [a, b, c, d, e] = value.split(' ');
    const at: Record<string, string> = tag === 'path' ? { d: value } : tag === 'circle' ? { cx: a, cy: b, r: c } : { x: a, y: b, width: c, height: d, rx: e };
    return { tag, a: at, fill: filled ? color : 'none', stroke: color, width, round: true, opacity: 1, move: SAME };
  });
}

export function Icon({ name, size = 22, color, width = 1.9, filled = false, style }: { name: IconName; size?: number; color: string; width?: number; filled?: boolean; style?: ImageStyle }) {
  const px = Math.round(size * density);
  const key = `${name}|${px}|${color}|${width}|${filled}`;
  let uri = kept.get(key);
  if (!uri) kept.set(key, (uri = paint(shapes(name, color, width, filled), [0, 0, 24, 24], px, px)));
  return <Image source={{ uri }} style={[{ width: size, height: size }, style]} fadeDuration={0} accessible={false} accessibilityIgnoresInvertColors />;
}

/** The edge of the rising colour on the live turn screen: paper above, open below. */
export function Wave({ width, color }: { width: number; color: string }) {
  const height = Math.round((width * 52) / 412);
  const key = `wave|${width}|${color}`;
  let uri = kept.get(key);
  if (!uri) {
    const shape: Shape = { tag: 'path', a: { d: 'M0 0H412V22C350 46 280 48 210 26S75 -10 0 26z' }, fill: color, stroke: 'none', width: 0, round: false, opacity: 1, move: SAME };
    kept.set(key, (uri = paint([shape], [0, 0, 412, 52], Math.round(width * 2), height * 2)));
  }
  // A little wider than the screen: no coloured hair line at its sides.
  return <View pointerEvents="none" style={{ marginHorizontal: -2, marginTop: -1 }}><Image source={{ uri }} style={{ width: width + 4, height }} resizeMode="stretch" fadeDuration={0} accessible={false} /></View>;
}
