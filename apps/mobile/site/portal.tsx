import { createContext as reactContext, useContext, useEffect, useId, useState, type Context, type ReactElement, type ReactNode } from 'react';
import { UpContext, type Page } from './context';

/** Contexts made by the website's pages, so that things drawn above the page still know them. */
const known: Array<Context<unknown>> = [UpContext as unknown as Context<unknown>];
export function createContext<T>(value: T): Context<T> {
  const context = reactContext(value);
  known.push(context as unknown as Context<unknown>);
  return context;
}

/** Draws its child above the page (position: fixed), with everything it could read in its old place. */
export function Portal({ page, z, children }: { page: Page; z: number; children: ReactElement }): null {
  const id = useId();
  const [contexts] = useState(() => [...known]); // the same ones each time, also when more pages are loaded later
  const seen = contexts.map((context) => [context, useContext(context)] as const);
  useEffect(() => {
    page.overlay(id, z, () => seen.reduceRight<ReactNode>((inside, [C, value]) => <C.Provider value={value}>{inside}</C.Provider>, children));
  });
  useEffect(() => () => page.overlay(id, 0, null), [page, id]);
  return null;
}
