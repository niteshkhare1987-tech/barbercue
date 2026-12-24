import type { Page } from './context';
import type { Facade } from './dom';

/** Something open above the page. `close`: taps the button that opened it once more. */
export interface Sheet { facade: Facade | null; close: (() => void) | null }

/** `sheets`: pop-ups that are open now; the phone's back button closes these first.
 * The page on screen: `window.location`, `window.scrollTo()` and friends mean this one. */
export const here: { page: Page | null; scrollY: number; away: boolean; sheets: Set<Sheet> } = { page: null, scrollY: 0, away: false, sheets: new Set() };
