import { Component, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { Animated, BackHandler, Linking, Platform, RefreshControl, StyleSheet, useWindowDimensions, View, type ScrollView } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../lib/language-context';
import { useThemeChoice, useThemeTokens } from '../lib/theme-mode';
import { escape, localStorage, rootVars, storageReady, tellWindow } from './browser';
import { Gate } from './component';
import { UpContext, type Page, type Up } from './context';
import { rgba, rootNode, type Env, type Node } from './css';
import { Questions } from './dialogs';
import type { Facade } from './dom';
import { here } from './here';
import { background } from './layout';
import { findRoute, inside, table, type Match } from './routes';

/** One page of the website, drawn with the phone's own views and kept exactly like the mobile website. */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { jsx } = require('./jsx-runtime') as { jsx: (type: unknown, props: Record<string, unknown>, key?: string) => ReactElement };

/** What the page needs from the app's navigation. */
export interface SiteNavigation {
  /** Opens another page on top, or in this one's place. */
  open: (href: string, how: 'push' | 'replace' | 'tab') => void;
  back: () => boolean;
}

// ---------- looks: kept for every page with the same screen, theme and language ----------
const roots = new Map<string, Node>();
function rootOf(env: Env): Node {
  const key = JSON.stringify(env);
  let root = roots.get(key);
  if (!root) { table.root(); roots.set(key, (root = rootNode(env))); }
  return root;
}

// ---------- language ----------
type Translate = NonNullable<Page['translate']>;
const translators = new Map<string, Translate>();
function translatorFor(language: string, workspace: boolean): Translate | null {
  if (language !== 'HI' && language !== 'HINGLISH') return null;
  const key = `${language}${workspace}`;
  if (!translators.has(key)) {
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { createTranslator } = require('../../web/lib/site-language/translate') as { createTranslator: (parts: unknown[], language: string) => Translate };
    const parts: unknown[] = [require('../../web/lib/site-language/hi-site.json')];
    if (workspace) parts.push(require('../../web/lib/site-language/hi-workspace.json'));
    /* eslint-enable @typescript-eslint/no-require-imports */
    translators.set(key, createTranslator(parts, language));
  }
  return translators.get(key)!;
}

// ---------- what lies above the page ----------
class Overlays {
  private drawn = new Map<string, { z: number; draw: () => ReactNode; at: number }>();
  private listeners = new Set<() => void>();
  private count = 0;
  list: Array<{ id: string; z: number; draw: () => ReactNode; at: number }> = [];
  put = (id: string, z: number, draw: (() => ReactNode) | null) => {
    if (draw) this.drawn.set(id, { z, draw, at: this.drawn.get(id)?.at ?? this.count++ });
    else if (!this.drawn.delete(id)) return;
    this.list = [...this.drawn].map(([key, v]) => ({ id: key, ...v })).sort((a, b) => a.z - b.z || a.at - b.at);
    this.listeners.forEach((l) => l());
  };
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
}
function Above({ store }: { store: Overlays }): ReactNode {
  const list = useSyncExternalStore(store.subscribe, () => store.list, () => store.list);
  return list.map(({ id, draw }) => <View key={id} style={StyleSheet.absoluteFill} pointerEvents="box-none">{draw()}</View>);
}

// ---------- errors, "not found" and redirects thrown by a page ----------
type Thrown = Error & { site?: 'not-found' | 'redirect'; to?: string };
class Guard extends Component<{ page: Page; children: ReactNode }, { error: Thrown | null }> {
  state = { error: null as Thrown | null };
  static getDerivedStateFromError(error: Thrown) { return { error }; }
  componentDidCatch(error: Thrown) { if (error.site === 'redirect') this.props.page.go(error.to!, 'replace'); else if (error.site !== 'not-found') console.warn(`[site] ${this.props.page.pathname}:`, error); }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (error.site === 'redirect') return null;
    if (error.site === 'not-found') return jsx(table.notFound().default, {});
    return jsx(table.error().default, { error, reset: () => { this.setState({ error: null }); this.props.page.refresh(); }, unstable_retry: () => this.setState({ error: null }) });
  }
}

/** A promise the page can also read at once with React's `use()`. */
const ready = <T,>(value: T) => Object.assign(Promise.resolve(value), { status: 'fulfilled' as const, value });

function compose(match: Match | null, href: string): ReactElement {
  if (!match) return jsx(table.notFound().default, {});
  const query: Record<string, string | string[]> = {};
  new URLSearchParams(href.split('#')[0].split('?')[1] ?? '').forEach((value, name) => { query[name] = name in query ? ([] as string[]).concat(query[name], value) : value; });
  const params = ready(match.params);
  const { route } = match;
  const fallback = route.loading ? jsx(route.loading().default, {}) : null;
  let out: ReactElement = <Suspense fallback={fallback}><Gate type={route.page().default} props={{ params, searchParams: ready(query) }} fallback={fallback} /></Suspense>;
  for (const layout of [...route.layouts].reverse()) out = jsx(layout().default, { params, children: out });
  return out;
}

const isDark = (color: string) => { const c = rgba(color); return Boolean(c) && 0.299 * c![0] + 0.587 * c![1] + 0.114 * c![2] < 140; };

/** Something of the app below the page, `high` points without the phone's own edge. */
export interface Foot { high: number; draw: (href: string) => ReactNode }

export function SitePage({ href: first, navigation, focused = true, foot }: { href: string; navigation: SiteNavigation; focused?: boolean; foot?: Foot }) {
  const { width, height } = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const { language } = useLanguage();
  const theme = useThemeTokens().resolved;
  const { choice, setChoice } = useThemeChoice();
  const [trail, setTrail] = useState([first]);
  const [version, again] = useReducer((n: number) => n + 1, 0);
  const [life, reborn] = useReducer((n: number) => n + 1, 0);
  const [topColor, setTopColor] = useState<string | null>(null);
  const [stored, setStored] = useState(false);
  const scroller = useRef<ScrollView>(null);
  const [scrollY] = useState(() => new Animated.Value(0));
  const [store] = useState(() => new Overlays());
  const [ids] = useState(() => new Map<string, Facade>());
  useEffect(() => { void storageReady.then(() => setStored(true)); }, []);

  const href = trail[trail.length - 1];
  const pathname = decodeURI(href.split(/[?#]/)[0]);
  const match = useMemo(() => findRoute(pathname), [pathname]);
  const vars = useSyncExternalStore(rootVars.subscribe, () => rootVars.now, () => rootVars.now);
  const below = foot?.draw(href) ?? null;
  const room = Math.round(height - safe.top - safe.bottom - (below ? foot!.high : 0));
  const env = useMemo<Env>(() => ({ vars, width, height: room, theme, lang: language as Env['lang'] }), [vars, width, room, theme, language]);
  const root = rootOf(env);
  const translate = translatorFor(language, /^\/(dashboard|employee|work)(\/|$)/.test(pathname));

  const latest = useRef({ href, pathname, match, trail, navigation });
  latest.current = { href, pathname, match, trail, navigation };
  const go = useCallback((to: string, how: 'push' | 'replace' | 'tab' = 'push') => {
    const now = latest.current;
    const target = to.startsWith('#') ? now.href.split('#')[0] + to : to.startsWith('?') ? now.pathname + to : inside(to);
    if (target === null) { void Linking.openURL(to).catch(() => {}); return; }
    const [path, hash] = target.split('#');
    if (path === now.href.split('#')[0]) {
      if (hash) ids.get(decodeURIComponent(hash))?.scrollIntoView();
      else if (how !== 'replace') scroller.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    const next = findRoute(decodeURI(path.split('?')[0]));
    if (!next) { void Linking.openURL(`https://fastque.com${target}`).catch(() => {}); return; }
    // Same page with other filters: it stays, like on the website.
    if (next.route === now.match?.route && JSON.stringify(next.params) === JSON.stringify(now.match.params)) { setTrail(how === 'replace' ? [...now.trail.slice(0, -1), target] : [...now.trail, target]); return; }
    now.navigation.open(target, how);
  }, [ids]);
  const back = useCallback(() => {
    if (latest.current.trail.length > 1) { setTrail((t) => t.slice(0, -1)); return true; }
    return latest.current.navigation.back();
  }, []);
  useEffect(() => {
    if (!focused || Platform.OS === 'web') return undefined;
    const heard = BackHandler.addEventListener('hardwareBackPress', () => escape() || (trail.length > 1 && back()));
    return () => heard.remove();
  }, [focused, trail.length, back]);

  const page = useMemo<Page>(() => ({
    href, pathname, params: match?.params ?? {}, version, go, back, refresh: again, translate, ids, overlay: store.put, scrollY, top: setTopColor,
    scrollTo: (y, animated = true) => scroller.current?.scrollTo({ y, animated }),
    scrollNode: () => (scroller.current as unknown as { getInnerViewRef?: () => unknown } | null)?.getInnerViewRef?.() ?? null,
  }), [href, pathname, match, version, go, back, translate, ids, store, scrollY]);
  if (focused) here.page = page;
  useEffect(() => {
    if (!focused) return undefined;
    here.away = false;
    tellWindow('pagechange');
    return () => { here.away = true; tellWindow('pagechange'); };
  }, [focused]);

  // The website remembers the theme under this name; the app keeps the choice itself.
  localStorage.linked.set('fq-theme', { get: () => choice, set: (v) => setChoice(v as never) });

  const up = useMemo<Up>(() => ({
    node: root.parent!, flow: { mode: 'block', room: width, stretch: true }, page, inText: false, press: null, el: null, action: false, raw: false, slot: null, place: null,
  }), [root, width, page]);
  const body = useMemo(() => jsx(table.root().default, { children: <Guard key={pathname} page={page}>{compose(match, href)}</Guard> }), [match, href, page, pathname]);

  const paper = background(root).color ?? background(root.parent!).color ?? '#fffdf9';
  const strip = topColor ?? paper;
  const [pulling, setPulling] = useState(false);
  return (
    <View style={{ flex: 1, backgroundColor: strip, paddingTop: safe.top, paddingBottom: below ? 0 : safe.bottom }}>
      {focused ? <StatusBar style={isDark(strip) ? 'light' : 'dark'} /> : null}
      <View style={{ flex: 1, backgroundColor: paper }}>
        <View style={{ flex: 1 }}>
          <Animated.ScrollView
            ref={scroller as never}
            style={{ flex: 1 }}
            contentContainerStyle={{ flexGrow: 1 }}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
            scrollEventThrottle={16}
            onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: Platform.OS !== 'web', listener: (e: { nativeEvent: { contentOffset: { y: number } } }) => { here.scrollY = e.nativeEvent.contentOffset.y; tellWindow('scroll'); } })}
            refreshControl={Platform.OS === 'web' ? undefined : <RefreshControl refreshing={pulling} onRefresh={() => { setPulling(true); reborn(); setTimeout(() => setPulling(false), 700); }} />}
          >
            {stored ? <UpContext.Provider key={life} value={up}>{body}</UpContext.Provider> : null}
          </Animated.ScrollView>
          <Above store={store} />
        </View>
      </View>
      {below}
      <Questions translate={translate} />
    </View>
  );
}
