import { createContext } from 'react';
import type { Animated } from 'react-native';
import type { Node, Place } from './css';
import type { Flow } from './layout';
import type { Facade } from './dom';
import type { Edges } from './margins';

export type Kind = 'none' | 'text' | 'box' | 'block' | 'out';

/** Lets a child say what it turned out to be, when its parent could not know beforehand; null: it is gone. */
export interface Slot { tell: (from: object, kind: Kind | null, edges?: Edges, node?: Node) => void }

/** An element with a click handler, and the ones around it: a tap goes up like in a browser. */
export interface PressLink { el: Facade; onClick?: (event: unknown) => unknown; up: PressLink | null }

export interface Page {
  /** "/search?city=noida" */
  href: string;
  pathname: string;
  params: Record<string, string>;
  /** Changes when the page asks for fresh data: its `async` parts are called again. */
  version: number;
  go: (href: string, how?: 'push' | 'replace' | 'tab') => void;
  back: () => void;
  refresh: () => void;
  translate: ((text: string, action?: boolean) => string | null) | null;
  /** Elements by id: labels, "#section" links and aria references. */
  ids: Map<string, Facade>;
  /** Draws something above the page (menus, sheets, the bottom bar). */
  overlay: (id: string, z: number, draw: (() => React.ReactNode) | null) => void;
  scrollTo: (y: number, animated?: boolean) => void;
  /** The view inside the scroller, to measure places against. */
  scrollNode: () => unknown;
  scrollY: Animated.Value;
  /** The bar that stays at the top says its colour, for the strip behind the phone's clock. */
  top: (color: string) => void;
}

export interface Up {
  node: Node;
  flow: Flow;
  page: Page;
  inText: boolean;
  press: PressLink | null;
  /** The nearest element around this one that the page's code can reach. */
  el: Facade | null;
  /** Words inside a link or button have their own translations. */
  action: boolean;
  /** translate="no" */
  raw: boolean;
  slot: Slot | null;
  place: Place | null;
}

export const UpContext = createContext<Up>(null as unknown as Up);
