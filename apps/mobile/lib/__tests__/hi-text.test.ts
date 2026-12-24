import * as fs from 'fs';
import * as path from 'path';
import { Language, toHinglish } from '@barbercue/shared';
import { setCurrentLanguage } from '../current-language';
import { hiDateLocale, hiText } from '../hi-text';

const root = path.join(__dirname, '..', '..');
const DEVANAGARI = /[\u0900-\u097f]/;
const walk = (dir: string): string[] =>
  fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (e.name === '__tests__' ? [] : e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));
const sources = ['components', 'screens', 'navigation', 'lib', 'time'].flatMap(walk);

afterEach(() => setCurrentLanguage(Language.EN));

test('Hindi readers get Hindi as written; Hinglish readers get Roman letters', () => {
  setCurrentLanguage(Language.HI);
  expect(hiText('दुकान')).toBe('दुकान');
  expect(hiDateLocale()).toBe('hi-IN');
  setCurrentLanguage(Language.HINGLISH);
  expect(hiText('दुकान')).toBe('Dukaan');
  expect(hiText(['आज', 'कल'])).toHaveLength(2);
  expect(hiText({ f: (n: number) => `${n} मिनट` }).f(2)).toBe('2 minute');
  expect(hiText(undefined)).toBeUndefined();
  expect(hiDateLocale()).toBe('en-IN');
});

test('a rendered element passes through untouched', () => {
  setCurrentLanguage(Language.HINGLISH);
  const element = { $$typeof: Symbol.for('react.element'), props: {} };
  expect(hiText(element)).toBe(element);
});

test('no app wording keeps a Hindi letter in Hinglish', () => {
  const left = sources.flatMap((f) => [...fs.readFileSync(path.join(root, f), 'utf8').matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)].map((m) => m[2]).filter((s) => DEVANAGARI.test(s) && DEVANAGARI.test(toHinglish(s))).map((s) => `${f}: ${s.slice(0, 60)}`));
  expect(left).toEqual([]);
});

// New screens: write `hi ? hiText('…') : '…'`, and use readsHindi(language) instead of comparing with HI.
test('Hindi wording chosen in a condition goes through hiText, and Hinglish counts as reading Hindi', () => {
  const skip = /voice|language-context|current-language|speech-output|AssistantScreen/;
  const bad = sources.filter((f) => !skip.test(f)).flatMap((f) => fs.readFileSync(path.join(root, f), 'utf8').split('\n').flatMap((line, i) => (/\b(hi|hindi|isHindi|hiLang) \? ['"`][^'"`]*[\u0900-\u097f]/.test(line) || /=== (Language\.HI\b|'HI')/.test(line) ? [`${f}:${i + 1}`] : [])));
  expect(bad).toEqual([]);
});
