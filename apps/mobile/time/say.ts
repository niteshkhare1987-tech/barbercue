import { readsHindi, type Language } from '@barbercue/shared';
import { useMemo } from 'react';
import { dateLocaleFor } from '../lib/date-locale';
import { hiText } from '../lib/hi-text';
import { useLanguage } from '../lib/language-context';

/** Every text of these screens is written in English and Hindi side by side; Hinglish is made from the Hindi. */
export type Say = (english: string, hindi: string) => string;
export function useSay(): { say: Say; mid: Say; hi: boolean; language: Language; locale: string } {
  const { language } = useLanguage();
  return useMemo(() => {
    const hi = readsHindi(language);
    const say = (english: string, hindi: string): string => (hi ? hiText(hindi) : english);
    // Words that go on after a big number: Hinglish starts every line with a capital letter, these must not.
    const mid = (english: string, hindi: string): string => say(english, hindi).replace(/^\s*[A-Z]/gm, (first) => first.toLowerCase());
    return { hi, language, locale: dateLocaleFor(language), say, mid };
  }, [language]);
}
