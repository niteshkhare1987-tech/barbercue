import type { ImageSourcePropType } from 'react-native';
import { siteEnv } from './env';

/**
 * Pictures of the website's own design that are always needed: kept in the app, no loading.
 * The same files under the app's own names: Android finds a built-in picture by its name only.
 */
/* eslint-disable @typescript-eslint/no-require-imports */
const OWN: Record<string, () => ImageSourcePropType> = {
  '/brand/fastque-clean-lockup-transparent.png': () => require('../assets/brand/fastque-clean-lockup.png'),
  '/brand/fastque-clean-mark.png': () => require('../assets/brand/fastque-clean-mark.png'),
};
/* eslint-enable @typescript-eslint/no-require-imports */

/** Width ÷ height of the pictures above. */
export const OWN_SHAPES: Record<string, number> = { '/brand/fastque-clean-lockup-transparent.png': 958 / 259, '/brand/fastque-clean-mark.png': 216 / 154 };

/** `src` of the website's <img> and <video>: "/brand/x.png" lives on the website. */
export function assetFor(src: string): ImageSourcePropType {
  const own = OWN[src];
  if (own) return own();
  return { uri: src.startsWith('/') && !src.startsWith('//') ? siteEnv.SITE_URL + src : src.startsWith('//') ? `https:${src}` : src };
}
