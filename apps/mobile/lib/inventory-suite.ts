import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { INVENTORY_PATHS, INVENTORY_SUITE_PATHS as P, InventoryErrorCode, inventoryWord, readPrintedDate, type StockLevel } from '@barbercue/shared';
import * as Sharing from 'expo-sharing';
import { apiDownloadFile, apiFetch, ApiError } from './api';
import { hiText } from './hi-text';
import { newIdempotencyKey } from './idempotency';
import { moneyText, trimDecimal } from './inventory-shared';
import type { Say } from './owner-dashboard';

/** Everything the inventory pages ask the server for goes through these paths. */
export const invPath = (salonId: string, ...parts: string[]) => [`dashboard/salons/${salonId}/${INVENTORY_PATHS.root}`, ...parts].join('/');
export function allPath(part: string, query: Record<string, string | number | boolean | null | undefined> = {}): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== null && v !== undefined && v !== '') q.set(k, String(v));
  const text = q.toString();
  return `${P.all}/${part}${text ? `?${text}` : ''}`;
}

const code = (e: unknown): string | undefined => (e instanceof ApiError ? (e as { code?: string }).code : undefined);

/** The server's own words where it gave a reason; plain advice when the connection failed. */
export function problemText(e: unknown, say: Say): string {
  if (code(e) === InventoryErrorCode.IDEMPOTENCY_KEY_REUSED) return say('Your first save went through before the connection dropped. Check the entry before saving again.', 'आपका पहला सेव कनेक्शन टूटने से पहले हो चुका था। दोबारा सेव करने से पहले एंट्री देख लें।');
  if (e instanceof ApiError && e.message) return e.message;
  return say('Could not reach FastQue. Check the internet and try again.', 'FastQue से संपर्क नहीं हो सका। इंटरनेट देखकर फिर कोशिश करें।');
}

export interface Loaded<T> { data: T | null; error: unknown; loading: boolean; refreshing: boolean; /** When the shown figures were read. */ at: number | null; reload: () => Promise<void>; set: (data: T) => void }
/**
 * Reads a page's data when it comes into view. A failed refresh keeps what is on the screen, with
 * the time it was read, so a dropped connection never empties the page. Nothing is stored on the phone.
 */
export function useLoaded<T>(path: string | null): Loaded<T> {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: unknown; busy: boolean; at: number | null }>({ path: null, data: null, error: null, busy: true, at: null });
  const turn = useRef(0);
  const reload = useCallback(async () => {
    if (!path) return;
    const mine = ++turn.current;
    setState((s) => (s.path === path ? { ...s, busy: true } : { path, data: null, error: null, busy: true, at: null }));
    try {
      const data = await apiFetch<T>(path);
      if (mine === turn.current) setState({ path, data, error: null, busy: false, at: Date.now() });
    } catch (error) {
      if (mine === turn.current) setState((s) => ({ ...s, error, busy: false }));
    }
  }, [path]);
  useFocusEffect(useCallback(() => { void reload(); return () => { turn.current += 1; }; }, [reload]));
  const here = state.path === path;
  return {
    data: here ? state.data : null, error: here ? state.error : null, at: here ? state.at : null,
    loading: !!path && (!here || (state.busy && !state.data)), refreshing: here && state.busy && !!state.data, reload,
    set: useCallback((data: T) => setState((s) => ({ ...s, data, error: null, at: Date.now() })), []),
  };
}

/**
 * One save at a time, with one key per intent: the key only changes after the server has answered
 * with success, so tapping again after a dropped connection can never record the same thing twice.
 */
export function useSaver(say: Say) {
  const key = useRef(newIdempotencyKey());
  const running = useRef(false);
  const alive = useRef(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const run = async <T,>(job: (headers: { 'Idempotency-Key': string }) => Promise<T>, onDone?: (value: T) => void, onError?: (e: unknown) => boolean): Promise<void> => {
    if (running.current) return;
    running.current = true; setBusy(true); setError(null);
    let done: { value: T } | null = null;
    try {
      done = { value: await job({ 'Idempotency-Key': key.current }) };
      key.current = newIdempotencyKey();
    } catch (e) {
      if (code(e) === InventoryErrorCode.IDEMPOTENCY_KEY_REUSED) key.current = newIdempotencyKey();
      if (!onError?.(e) && alive.current) setError(problemText(e, say));
    } finally {
      running.current = false;
      if (alive.current) setBusy(false);
    }
    if (done) onDone?.(done.value);
  };
  return { busy, error, setError, run };
}
export const post = <T,>(path: string, body: unknown, headers: Record<string, string> = {}, method = 'POST') => apiFetch<T>(path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

// ---------- Words and numbers ----------

/** A unit or a kind of stock change in the reader's language. */
export const wordFor = (code: string, hi: boolean): string => (hi ? hiText(inventoryWord(code, 'hi')) : inventoryWord(code, 'en'));
export const unitName = (unit: string, custom: string | null | undefined, hi: boolean): string => (unit === 'OTHER' && custom ? custom : wordFor(unit, hi));
export const qtyText = (value: string | number, unit: string, custom: string | null | undefined, hi: boolean): string => `${Number(trimDecimal(String(value))).toLocaleString('en-IN', { maximumFractionDigits: 3 })} ${unitName(unit, custom, hi)}`;
export const signedQty = (value: string, unit: string, custom: string | null | undefined, hi: boolean): string => `${Number(value) > 0 ? '+' : ''}${qtyText(value, unit, custom, hi)}`;
export const money = (value: string | number | null | undefined, currency: string | null | undefined): string => moneyText(typeof value === 'number' ? value.toFixed(2) : value, currency);
export function dayText(iso: string | null | undefined, locale: string): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', ...(iso.length === 10 ? { timeZone: 'UTC' } : {}) });
}
export const timeText = (iso: string | number, locale: string): string => new Date(iso).toLocaleString(locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const levelTone = (level: StockLevel): 'good' | 'warning' | 'critical' => (level === 'OUT' ? 'critical' : level === 'LOW' ? 'warning' : 'good');

/** Digits as people type them: ₹, commas, spaces and Hindi digits. Empty = null; not a number = undefined. */
export function readNumber(text: string, decimals = 3): number | null | undefined {
  const t = text.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d))).replace(/[₹,\s]/g, '');
  if (!t) return null;
  if (!/^\d+(\.\d*)?$/.test(t) && !/^\.\d+$/.test(t)) return undefined;
  const n = Number(t);
  return Math.abs(n * 10 ** decimals - Math.round(n * 10 ** decimals)) < 1e-6 ? Math.round(n * 10 ** decimals) / 10 ** decimals : undefined;
}
/** 31/12/2026, 31-12-26, 5 Nov 2026 or 2026-12-31 → 2026-12-31. Empty = null; unreadable = undefined. */
export const readDay = (text: string): string | null | undefined => (text.trim() ? (readPrintedDate(text.trim()) ?? undefined) : null);

/** Downloads a report through the signed-in connection and opens the phone's share sheet. */
export async function shareDownload(path: string, fileName: string, mimeType: string): Promise<void> {
  const uri = await apiDownloadFile(path, fileName);
  if (!(await Sharing.isAvailableAsync())) throw new Error('SHARE_UNAVAILABLE');
  await Sharing.shareAsync(uri, { mimeType, dialogTitle: fileName });
}
