import { useSyncExternalStore } from 'react';

/**
 * `window.confirm()` and `window.prompt()` stop a web page until the person answers; a phone app
 * cannot stop. So a question breaks off the tap that asked it, and once it is answered the same tap
 * is played again with the answer in hand. In `async` code the build step waits for the answer
 * instead (site/tools/babel-plugin.js).
 */
export interface Question { kind: 'alert' | 'confirm' | 'prompt'; text: string; preset?: string; answer: (value: boolean | string | null) => void }

const queue: Question[] = [];
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
let shown: Question | null = null;

export function askLater(kind: Question['kind'], text: unknown, preset?: string): Promise<never> {
  return new Promise((done) => {
    queue.push({ kind, text: String(text ?? ''), preset, answer: (value) => { shown = queue.shift() && queue[0] ? queue[0] : null; changed(); done(value as never); } });
    shown = queue[0];
    changed();
  });
}

export const useQuestion = (): Question | null => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => shown, () => null);

interface Tap { play: () => void; answers: Array<boolean | string | null>; asked: number }
let tap: Tap | null = null;
const WAITING = new Error('waiting for an answer');

/** Runs what a tap does; questions asked straight away by it can be answered. */
export function interact(play: () => void, answers: Tap['answers'] = []): void {
  const before = tap;
  tap = { play, answers, asked: 0 };
  try {
    play();
  } catch (error) {
    if (error !== WAITING) throw error;
  } finally {
    tap = before;
  }
}
export const isWaiting = (error: unknown): boolean => error === WAITING;

function askNow(kind: 'confirm' | 'prompt', text: unknown, preset?: string): boolean | string | null {
  const mine = tap;
  if (!mine) {
    void askLater('alert', text);
    return kind === 'confirm' ? false : null;
  }
  if (mine.asked < mine.answers.length) return mine.answers[mine.asked++];
  void askLater(kind, text, preset).then((answer) => interact(mine.play, [...mine.answers, answer]));
  throw WAITING;
}
export const confirm = (text?: unknown): boolean => askNow('confirm', text) as boolean;
export const prompt = (text?: unknown, preset?: string): string | null => askNow('prompt', text, preset) as string | null;
export const alert = (text?: unknown): void => void askLater('alert', text);
