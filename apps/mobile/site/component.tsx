import { Fragment, isValidElement, memo, useContext, useEffect, useLayoutEffect, useReducer, useRef, type ComponentType, type ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { UpContext } from './context';
import { El } from './element';

/**
 * Calls a component of the website. Besides that it
 *  - waits for `async` components (the website's server pages) and shows what they return,
 *  - gives loose words a <Text>, which the phone insists on,
 *  - tells the parent when it draws nothing, so an empty grid place closes up.
 */
interface Waiting { props: Record<string, unknown>; version: number; task: Promise<void>; done: boolean; value: ReactNode; error: unknown }
type Fn = (props: Record<string, unknown>) => ReactNode | Promise<ReactNode>;

const same = (a: Record<string, unknown>, b: Record<string, unknown>) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
};

function useComponent(type: Fn, props: Record<string, unknown>, meanwhile: ReactNode = null): ReactNode {
  const up = useContext(UpContext);
  const version = up?.page.version ?? 0;
  const [, again] = useReducer((n: number) => n + 1, 0);
  const asked = useRef<Waiting | null>(null);
  let out: ReactNode;
  let known = asked.current;
  if (!known || known.version !== version || !same(known.props, props)) {
    const result = type(props);
    if (result && typeof (result as Promise<ReactNode>).then === 'function') {
      const ask: Waiting = { props, version, task: Promise.resolve(), done: false, value: known?.value ?? null, error: null };
      ask.task = (result as Promise<ReactNode>).then((value) => { ask.value = value; }, (error: unknown) => { ask.error = error; }).then(() => { ask.done = true; });
      asked.current = known = ask;
    } else {
      asked.current = known = null;
      out = result as ReactNode;
    }
  }
  const task = known?.task;
  useEffect(() => {
    if (!task) return undefined;
    let here = true;
    void task.then(() => { if (here) again(); });
    return () => { here = false; };
  }, [task]);
  if (known) {
    if (known.error) throw known.error;
    out = known.done || known.value !== null ? known.value : meanwhile;
  }
  const empty = out === null || out === undefined || typeof out === 'boolean';
  const slot = up?.slot;
  const last = useRef(slot);
  last.current = slot;
  useLayoutEffect(() => { slot?.tell(last, empty ? 'none' : null); });
  useLayoutEffect(() => () => { last.current?.tell(last, null); }, []);
  if (empty) return null;
  if (up?.inText) return out;
  return needsBox(out) ? <El t="site-words" p={{ children: out }} /> : out;
}

/** Bare words, or words among the parts of a fragment. */
function needsBox(out: ReactNode): boolean {
  if (typeof out === 'string' || typeof out === 'number') return true;
  if (Array.isArray(out)) return out.some(needsBox);
  return isValidElement(out) && out.type === Fragment && needsBox((out.props as { children?: ReactNode }).children);
}

/** A page: shows `fallback` (the website's loading.tsx) until an `async` one has its data. */
export function Gate({ type, props, fallback }: { type: unknown; props: Record<string, unknown>; fallback: ReactNode }): ReactNode {
  return useComponent(type as Fn, props, fallback ?? <Loading />);
}
Gate.native = true;

/** Nothing to show yet: keeps the foot of the page out of sight, so it does not jump when the page arrives. */
function Loading(): ReactNode {
  const up = useContext(UpContext);
  const dark = up?.node.env.theme === 'dark' || /^\/(search)?$/.test(up?.page.pathname ?? '');
  return <View style={{ height: up?.node.env.height ?? 600, paddingTop: 140, backgroundColor: dark ? '#09090c' : undefined }}><ActivityIndicator color="#ff3e57" /></View>;
}
(Loading as { native?: boolean }).native = true;

const wrapped = new Map<unknown, unknown>();
const MEMO = Symbol.for('react.memo');
export function wrap(type: unknown): unknown {
  const memoized = type as { $$typeof?: symbol; type?: unknown; compare?: null | ((a: object, b: object) => boolean) } | null;
  if (memoized && typeof memoized === 'object' && memoized.$$typeof === MEMO) {
    if (!wrapped.has(type)) wrapped.set(type, memo(wrap(memoized.type) as ComponentType<object>, memoized.compare ?? undefined));
    return wrapped.get(type);
  }
  if (typeof type !== 'function' || (type as { native?: boolean }).native || (type as { prototype?: { isReactComponent?: unknown } }).prototype?.isReactComponent) return type;
  let own = wrapped.get(type);
  if (!own) {
    own = (props: Record<string, unknown>) => useComponent(type as Fn, props);
    (own as ComponentType).displayName = (type as { displayName?: string }).displayName ?? type.name;
    wrapped.set(type, own);
  }
  return own;
}
