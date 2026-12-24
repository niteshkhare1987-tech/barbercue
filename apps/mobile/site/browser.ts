import { Alert, AppState, Clipboard, Dimensions, Linking, Platform, Share } from 'react-native';
import { getRandomValues, randomUUID } from 'expo-crypto';
import { alert, askLater, confirm, prompt } from './ask';
import { getItem, setItem } from '../lib/secure-storage';
import { SiteFormData, makeEvent, type Facade, type FilePick } from './dom';
import { siteEnv } from './env';
import { here } from './here';

/**
 * What the website's pages find instead of a browser: `window`, `document`, `navigator`, …
 * The build step (site/tools/babel-plugin.js) points those names here, for the website's files only.
 */
type Listener = (event: Record<string, unknown>) => void;
class Events {
  private heard = new Map<string, Set<Listener>>();
  addEventListener = (name: string, fn: Listener | null) => { if (fn) (this.heard.get(name) ?? this.heard.set(name, new Set()).get(name)!).add(fn); };
  removeEventListener = (name: string, fn: Listener | null) => { if (fn) this.heard.get(name)?.delete(fn); };
  dispatchEvent = (event: { type: string }) => { this.emit(event.type, event as never); return true; };
  emit(name: string, event: Record<string, unknown> = {}) { [...(this.heard.get(name) ?? [])].forEach((fn) => fn({ type: name, ...event })); }
  listens(name: string) { return Boolean(this.heard.get(name)?.size); }
}
const windowEvents = new Events();
const documentEvents = new Events();

// ---------- storage: kept in memory, saved in the background ----------
const SAVED = 'site-local-storage';
class Store {
  protected data = new Map<string, string>();
  /** Choices the app itself keeps ("fq-theme"). */
  readonly linked = new Map<string, { get: () => string | null; set: (v: string) => void }>();
  get length() { return this.data.size; }
  key = (i: number) => [...this.data.keys()][i] ?? null;
  getItem = (k: string) => (this.linked.has(k) ? this.linked.get(k)!.get() : (this.data.get(k) ?? null));
  setItem = (k: string, v: string) => { if (this.linked.has(k)) this.linked.get(k)!.set(String(v)); else { this.data.set(k, String(v)); this.save(); } };
  removeItem = (k: string) => { this.data.delete(k); this.save(); };
  clear = () => { this.data.clear(); this.save(); };
  protected save(): void {}
}
class Kept extends Store {
  private timer: ReturnType<typeof setTimeout> | null = null;
  ready = getItem(SAVED).then((text) => { for (const [k, v] of Object.entries(JSON.parse(text ?? '{}') as Record<string, string>)) if (!this.data.has(k)) this.data.set(k, v); }).catch(() => {});
  protected save() {
    this.timer ??= setTimeout(() => {
      this.timer = null;
      // Only small notes are kept over a restart; the phone's safe has little room.
      const small = [...this.data].filter(([, v]) => v.length < 1200).slice(-24);
      void setItem(SAVED, JSON.stringify(Object.fromEntries(small))).catch(() => {});
    }, 400);
  }
}
export const localStorage = new Kept();
/** Gone when the app closes, like a browser tab; only a guest's queue ticket is kept. */
class Tab extends Store {
  getItem = (k: string) => this.data.get(k) ?? (KEPT_TICKET.test(k) ? localStorage.getItem(k) : null);
  setItem = (k: string, v: string) => { this.data.set(k, String(v)); if (KEPT_TICKET.test(k)) localStorage.setItem(k, v); };
  removeItem = (k: string) => { this.data.delete(k); if (KEPT_TICKET.test(k)) localStorage.removeItem(k); };
}
const KEPT_TICKET = /^fastque:guest-queue:/;
export const sessionStorage = new Tab();
export const storageReady = localStorage.ready;

// ---------- place ----------
export const SITE = siteEnv.SITE_URL;
const url = () => new URL(here.page?.href ?? '/', SITE);
export const location = {
  get href() { return url().toString(); },
  set href(to: string) { location.assign(to); },
  get origin() { return SITE; },
  get host() { return url().host; },
  get hostname() { return url().hostname; },
  get protocol() { return 'https:'; },
  get pathname() { return url().pathname; },
  get search() { return url().search; },
  get hash() { return url().hash; },
  assign(to: string) { here.page?.go(to, 'push'); },
  replace(to: string) { here.page?.go(to, 'replace'); },
  reload() { here.page?.refresh(); },
  toString() { return url().toString(); },
};
export const history = {
  length: 2, state: null as unknown, scrollRestoration: 'auto',
  back() { here.page?.back(); }, forward() {}, go(n: number) { if (n < 0) here.page?.back(); },
  pushState(state: unknown, _title: string, to?: string) { history.state = state; if (to) here.page?.go(to, 'replace'); },
  replaceState(state: unknown) { history.state = state; },
};

// ---------- phone ----------
interface Spot { coords: { latitude: number; longitude: number; accuracy: number | null; heading: number | null; speed: number | null; altitude: number | null; altitudeAccuracy: number | null }; timestamp: number }
type Fail = (e: { code: number; message: string; PERMISSION_DENIED: 1; POSITION_UNAVAILABLE: 2; TIMEOUT: 3 }) => void;
const failure = (code: number, message: string) => ({ code, message, PERMISSION_DENIED: 1 as const, POSITION_UNAVAILABLE: 2 as const, TIMEOUT: 3 as const });
async function spot(options?: { enableHighAccuracy?: boolean; timeout?: number; maximumAge?: number }): Promise<Spot> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const place = require('expo-location') as typeof import('expo-location');
  const allowed = await place.requestForegroundPermissionsAsync();
  if (!allowed.granted) throw failure(1, 'User denied Geolocation');
  const recent = options?.maximumAge ? await place.getLastKnownPositionAsync({ maxAge: options.maximumAge }) : null;
  const found = recent ?? (await Promise.race([
    place.getCurrentPositionAsync({ accuracy: options?.enableHighAccuracy ? place.Accuracy.High : place.Accuracy.Balanced }),
    new Promise<never>((_, no) => setTimeout(() => no(failure(3, 'Timeout expired')), options?.timeout ?? 20000)),
  ]));
  return found as Spot;
}
const watches = new Map<number, () => void>();
let watchId = 0;
const geolocation = {
  getCurrentPosition(ok: (s: Spot) => void, fail?: Fail, options?: Parameters<typeof spot>[0]) { spot(options).then(ok, (e: { code?: number; message?: string }) => fail?.(typeof e?.code === 'number' ? (e as never) : failure(2, String(e?.message ?? 'Position unavailable')))); },
  watchPosition(ok: (s: Spot) => void, fail?: Fail, options?: Parameters<typeof spot>[0]) {
    const id = ++watchId;
    let stopped = false;
    watches.set(id, () => { stopped = true; });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const place = require('expo-location') as typeof import('expo-location');
    place.requestForegroundPermissionsAsync().then(async (allowed) => {
      if (!allowed.granted) { fail?.(failure(1, 'User denied Geolocation')); return; }
      const w = await place.watchPositionAsync({ accuracy: options?.enableHighAccuracy ? place.Accuracy.High : place.Accuracy.Balanced, timeInterval: 5000, distanceInterval: 5 }, (p) => ok(p as Spot));
      if (stopped) w.remove(); else watches.set(id, () => w.remove());
    }).catch(() => fail?.(failure(2, 'Position unavailable')));
    return id;
  },
  clearWatch(id: number) { watches.get(id)?.(); watches.delete(id); },
};

export const navigator = {
  userAgent: Platform.OS === 'ios' ? 'FastQueApp (iPhone)' : 'FastQueApp (Linux; Android) Mobile',
  platform: Platform.OS === 'ios' ? 'iPhone' : 'Linux armv8l',
  language: 'en-IN', languages: ['en-IN'], onLine: true, maxTouchPoints: 5, cookieEnabled: false,
  geolocation,
  clipboard: { writeText: (text: string) => { Clipboard.setString(text); return Promise.resolve(); }, readText: () => Clipboard.getString() },
  share: async ({ title, text, url: link }: { title?: string; text?: string; url?: string }) => {
    const message = [text, link && !text?.includes(link) ? link : ''].filter(Boolean).join('\n');
    const result = await Share.share(Platform.OS === 'ios' && link && !text ? { url: link, title } : { message: message || title || '', title });
    if (result.action === Share.dismissedAction) throw Object.assign(new Error('Share canceled'), { name: 'AbortError' });
  },
  canShare: (data?: { files?: unknown[] }) => !data?.files,
  permissions: { query: async () => ({ state: 'prompt', onchange: null, addEventListener() {}, removeEventListener() {} }) },
  sendBeacon: () => true,
  vibrate: () => true,
  mediaDevices: undefined as undefined,
  serviceWorker: undefined as undefined,
};

const media = (query: string) => {
  const { width } = Dimensions.get('window');
  const min = /min-width:\s*([\d.]+)px/.exec(query);
  const max = /max-width:\s*([\d.]+)px/.exec(query);
  const matches = /prefers-reduced-motion/.test(query) ? false : /hover|pointer:\s*fine|display-mode/.test(query) ? false : /pointer:\s*coarse/.test(query) ? true : (!min || width >= Number(min[1])) && (!max || width <= Number(max[1])) && Boolean(min || max);
  return { matches, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
};

/** `const a = document.createElement("a"); a.href = …; a.download = …; a.click()` saves a file. */
function made(tag: string): Record<string, unknown> {
  const el: Record<string, unknown> = {
    tagName: tag.toUpperCase(), style: {}, dataset: {}, children: [], classList: { add() {}, remove() {}, toggle() {} },
    setAttribute(name: string, value: string) { el[name] = value; }, getAttribute: (name: string) => el[name] ?? null, removeAttribute() {}, append() {}, appendChild: (c: unknown) => c, remove() {},
    addEventListener() {}, removeEventListener() {}, focus() {}, select() {}, getContext: () => null, toDataURL: () => '', toBlob: (done: (b: null) => void) => done(null),
    click() {
      if (tag !== 'a' || !el.href) return;
      if (el.download !== undefined) void saveFile(String(el.href), String(el.download || 'file'));
      else here.page?.go(String(el.href), 'push');
    },
  };
  return el;
}
const files = new Map<string, unknown>();
async function saveFile(address: string, name: string): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { shareFile } = require('./files') as typeof import('./files');
  await shareFile(files.get(address) ?? address, name);
}

const body = { style: {} as Record<string, unknown>, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, append() {}, appendChild: (c: unknown) => c, removeChild: (c: unknown) => c, contains: () => true, dataset: {} };
/** CSS variables a page sets on <html> (the header's height). They stay for the next page, which then starts right. */
const looks = new Set<() => void>();
export const rootVars = { now: {} as Record<string, string>, subscribe: (fn: () => void) => { looks.add(fn); return () => { looks.delete(fn); }; } };
const rootLook = {
  setProperty(name: string, value: string) {
    if (rootVars.now[name] === value || (value === '0px' && !(name in rootVars.now))) return;
    rootVars.now = { ...rootVars.now, [name]: value };
    looks.forEach((fn) => fn());
  },
  removeProperty() {},
};

export const document = {
  body, head: body,
  documentElement: { style: rootLook, lang: 'en-IN', dataset: {}, classList: body.classList, setAttribute() {}, removeAttribute() {}, getAttribute: () => null, get clientWidth() { return Dimensions.get('window').width; }, get clientHeight() { return Dimensions.get('window').height; }, scrollTop: 0, scrollHeight: 0 },
  title: 'FastQue', referrer: '', cookie: '', readyState: 'complete', activeElement: null as Facade | null, fullscreenElement: null,
  get visibilityState() { return AppState.currentState === 'active' ? 'visible' : 'hidden'; },
  get hidden() { return AppState.currentState !== 'active'; },
  addEventListener: documentEvents.addEventListener, removeEventListener: documentEvents.removeEventListener, dispatchEvent: documentEvents.dispatchEvent,
  createElement: made,
  getElementById: (id: string) => here.page?.ids.get(id) ?? null,
  querySelector: (s: string) => (s.startsWith('#') ? (here.page?.ids.get(s.slice(1)) ?? null) : null),
  querySelectorAll: () => [], getElementsByName: () => [], execCommand: () => false, hasFocus: () => true,
};
AppState.addEventListener('change', () => { documentEvents.emit('visibilitychange'); windowEvents.emit(AppState.currentState === 'active' ? 'focus' : 'blur'); });
let asked: object | undefined;
/** The phone's back button closes what the Escape key closes on the website. True: something was open. */
export function escape(): boolean {
  let used = false;
  const sheet = [...here.sheets].pop();
  // A pop-up that stays open anyway does not keep people on the page: the next press goes back.
  if (sheet && sheet !== asked) { asked = sheet; used = true; } else asked = undefined;
  const event = { key: 'Escape', preventDefault() { used = true; }, stopPropagation() {}, target: body };
  for (let f: Facade | null | undefined = sheet?.facade; f; f = f.parent) (f.props?.onKeyDown as ((e: unknown) => void) | undefined)?.(event);
  documentEvents.emit('keydown', event);
  windowEvents.emit('keydown', event);
  // A menu that does not listen to the key.
  if (sheet?.close) setTimeout(() => { if (here.sheets.has(sheet)) sheet.close?.(); }, 80);
  return used;
}

/** Tells when something comes into view or leaves it: things that move stand still while nobody can see them. */
export function watchView(target: Facade, tell: (seen: boolean) => void): () => void {
  let last: boolean | null = null;
  let wait: ReturnType<typeof setTimeout> | null = null;
  let over = false;
  const say = (seen: boolean) => { if (!over && seen !== last) { last = seen; tell(seen); } };
  const look = () => {
    wait = null;
    const view = target.view as unknown as { measureInWindow?: (told: (x: number, y: number, w: number, h: number) => void) => void } | null;
    if (over || !view?.measureInWindow) return;
    if (AppState.currentState !== 'active' || here.away || (target.page && here.page && target.page.scrollY !== here.page.scrollY)) { say(false); return; }
    view.measureInWindow((_x, y, _w, h) => say(h > 0 && y < Dimensions.get('window').height && y + h > 0));
  };
  const soon = () => { wait ??= setTimeout(look, 200); };
  soon();
  target.watchers?.add(soon);
  for (const name of ['scroll', 'focus', 'blur', 'pagechange']) windowEvents.addEventListener(name, soon as never);
  return () => {
    over = true;
    if (wait) clearTimeout(wait);
    target.watchers?.delete(soon);
    for (const name of ['scroll', 'focus', 'blur', 'pagechange']) windowEvents.removeEventListener(name, soon as never);
  };
}
class Watcher {
  private ends = new Map<unknown, () => void>();
  constructor(private seen?: (entries: unknown[], self: unknown) => void) {}
  observe(target: Facade) {
    this.unobserve(target);
    this.ends.set(target, watchView(target, (isIntersecting) => this.seen?.([{ isIntersecting, intersectionRatio: isIntersecting ? 1 : 0, target, contentRect: { width: Dimensions.get('window').width, height: 0 } }], this)));
  }
  unobserve(target: unknown) { this.ends.get(target)?.(); this.ends.delete(target); }
  disconnect() { for (const end of this.ends.values()) end(); this.ends.clear(); }
  takeRecords() { return []; }
}
export const IntersectionObserver = Watcher;
export class ResizeObserver {
  private targets = new Set<Facade>();
  private told: () => void;
  constructor(seen: (entries: unknown[], self: unknown) => void) { this.told = () => seen([...this.targets].map((target) => ({ target, contentRect: target.box })), this); }
  observe(target: Facade) { this.targets.add(target); target.watchers?.add(this.told); if (target.box?.width) this.told(); }
  unobserve(target: Facade) { this.targets.delete(target); target.watchers?.delete(this.told); }
  disconnect() { for (const target of [...this.targets]) this.unobserve(target); }
}
export const MutationObserver = class { observe() {} disconnect() {} takeRecords() { return []; } };

class SiteUrl extends URL {
  static createObjectURL(file: unknown): string {
    const uri = (file as Partial<FilePick> | null)?.uri;
    if (uri) return uri;
    const id = `site-file:${files.size + 1}`;
    files.set(id, file);
    return id;
  }
  static revokeObjectURL(): void {}
}
export { SiteUrl as URL, SiteFormData as FormData, alert, confirm, prompt, askLater };
export class FileReader {
  result: string | ArrayBuffer | null = null;
  onload: ((e: unknown) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onloadend: ((e: unknown) => void) | null = null;
  private read(file: FilePick, how: 'text' | 'data' | 'bytes') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { readFile } = require('./files') as typeof import('./files');
    readFile(file, how).then((r) => { this.result = r; this.onload?.({ target: this }); }, () => this.onerror?.({ target: this })).finally(() => this.onloadend?.({ target: this }));
  }
  readAsText(f: FilePick) { this.read(f, 'text'); }
  readAsDataURL(f: FilePick) { this.read(f, 'data'); }
  readAsArrayBuffer(f: FilePick) { this.read(f, 'bytes'); }
}
const mark = (name: string) => class { static [Symbol.hasInstance](v: unknown) { return Boolean(v) && (name === 'any' || (v as Facade).tagName === name); } };
export const HTMLElement = mark('any');
export const Element = HTMLElement;
export const Node = HTMLElement;
export const HTMLInputElement = mark('INPUT');
export const HTMLSelectElement = mark('SELECT');
export const HTMLButtonElement = mark('BUTTON');
export const HTMLFormElement = mark('FORM');
export const HTMLTextAreaElement = mark('TEXTAREA');
export const HTMLVideoElement = mark('VIDEO');
export class CustomEvent { type: string; detail: unknown; constructor(type: string, init?: { detail?: unknown }) { this.type = type; this.detail = init?.detail; } preventDefault() {} stopPropagation() {} }
export const Event = CustomEvent;
export const KeyboardEvent = CustomEvent;

export const env = siteEnv.values;

const open = (to?: string) => {
  if (!to) return { close() {}, focus() {}, print() {}, document: { write() {}, close() {} }, location: { set href(v: string) { void Linking.openURL(v); } }, closed: false, opener: null };
  here.page?.go(to, 'push');
  return { close() {}, focus() {}, closed: false, opener: null };
};
/** The phone's engine has neither of these; the booking and queue pages make their request keys with the first. */
export const crypto = { randomUUID: () => randomUUID(), getRandomValues };
export const AbortSignal = {
  timeout(ms: number) { const stop = new AbortController(); setTimeout(() => stop.abort(), ms); return stop.signal; },
};
export const window = {
  addEventListener: windowEvents.addEventListener, removeEventListener: windowEvents.removeEventListener, dispatchEvent: windowEvents.dispatchEvent,
  localStorage, sessionStorage, history, navigator, document, confirm, prompt, alert, askLater, open, matchMedia: media,
  get location() { return location; },
  set location(to: string | typeof location) { location.assign(String(to)); },
  get innerWidth() { return Dimensions.get('window').width; },
  get innerHeight() { return Dimensions.get('window').height; },
  get devicePixelRatio() { return Dimensions.get('window').scale; },
  scrollX: 0,
  get scrollY() { return here.page ? (here.scrollY ?? 0) : 0; },
  get pageYOffset() { return window.scrollY; },
  scrollTo(x: number | { top?: number; behavior?: string }, y?: number) { here.page?.scrollTo(typeof x === 'number' ? (y ?? 0) : (x.top ?? 0), typeof x !== 'number' && x.behavior === 'smooth'); },
  scrollBy() {}, print() { Alert.alert('FastQue', 'Printing works on the website.'); }, focus() {}, blur() {}, close() {},
  getComputedStyle: () => ({ getPropertyValue: () => '' }), getSelection: () => null,
  setTimeout: (fn: () => void, ms?: number) => setTimeout(fn, ms), clearTimeout: (t: never) => clearTimeout(t), setInterval: (fn: () => void, ms?: number) => setInterval(fn, ms), clearInterval: (t: never) => clearInterval(t),
  requestAnimationFrame: (fn: (t: number) => void) => requestAnimationFrame(fn), cancelAnimationFrame: (t: number) => cancelAnimationFrame(t),
  requestIdleCallback: (fn: (d: unknown) => void) => setTimeout(() => fn({ didTimeout: false, timeRemaining: () => 20 }), 50), cancelIdleCallback: (t: never) => clearTimeout(t),
  crypto, performance: globalThis.performance, URL: SiteUrl, FormData: SiteFormData, IntersectionObserver, ResizeObserver, isSecureContext: true,
  speechSynthesis: undefined as undefined, google: undefined as unknown,
};
export const { matchMedia, getComputedStyle, requestIdleCallback, cancelIdleCallback, scrollTo } = window;
export const self = window;

/** Tells listeners of the website's code about a tap or key anywhere (closing menus by tapping outside). */
export function tellDocument(name: string, target: Facade | null): void {
  documentEvents.emit(name, makeEvent(name, (target ?? body) as Facade) as never);
}
export const tellWindow = (name: string): void => windowEvents.emit(name);
