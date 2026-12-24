import { Platform, type ViewStyle } from 'react-native';
import { useThemeTokens } from '../lib/theme-mode';

/**
 * Colours of the app's own guest and customer screens ("time first": the wait is the hero).
 * Light is the look everyone starts with; Dark follows the customer's choice.
 */
export interface Look {
  dark: boolean;
  bg: string; ink: string; mut: string; soft: string; line: string;
  /** Solid dark blocks: the second door, the chosen day. White text on it. */
  fill: string;
  pink: string;
  go: string; goSoft: string; warn: string; warnSoft: string;
  /** How long the wait is, from a free chair (green) to a long wait (pink). */
  wait: readonly [string, string, string, string, string];
}
export const LIGHT: Look = {
  dark: false, bg: '#ffffff', ink: '#1a1023', mut: '#6b6076', soft: '#f4f1f7', line: '#e7e1ee', fill: '#1a1023', pink: '#e8105a',
  go: '#0b8a4d', goSoft: '#dbf7e7', warn: '#9a5600', warnSoft: '#ffeccb', wait: ['#0b8a4d', '#4b8f1d', '#b06a00', '#e0332f', '#d3125a'],
};
export const DARK: Look = {
  dark: true, bg: '#120a19', ink: '#fbf7ff', mut: '#b3a6c0', soft: '#241930', line: '#30233c', fill: '#523c69', pink: '#ff5f92',
  go: '#3ddc8b', goSoft: '#12382a', warn: '#ffc14a', warnSoft: '#3d2c10', wait: ['#3ddc8b', '#a5dc4a', '#ffc14a', '#ff8466', '#ff5f97'],
};
export const useLook = (): Look => (useThemeTokens().resolved === 'dark' ? DARK : LIGHT);

/** Text on the brand gradient and on photos: the same in both looks. */
export const ON = '#ffffff';
/** Text on a white button that lies on the gradient. */
export const HOT = '#e0104f';

/** A gradient the phone draws itself. */
export const shade = (css: string): ViewStyle => ({ [Platform.OS === 'web' ? 'backgroundImage' : 'experimental_backgroundImage']: css }) as ViewStyle;
export const BRAND = shade('linear-gradient(100deg, #ff1f6b 0%, #ff5a45 55%, #ff8a2b 100%)');
const mix = (at: number): string => `rgb(255, ${Math.round(31 + (138 - 31) * at)}, ${Math.round(107 + (43 - 107) * at)})`;
/** The line below a changeable word, or the part of it below one word of several (0 … 1). */
export const underline = (from: number, to: number): ViewStyle => shade(`linear-gradient(90deg, ${mix(from)} 0%, ${mix(to)} 100%)`);

/** Space left and right of everything on a screen. */
export const SIDE = 22;
