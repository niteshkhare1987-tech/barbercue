import type { Language } from '@barbercue/shared';
import { useLanguage } from '../../lib/language-context';

/** One language for the app: the same choice the older screens and the account use. */
export function useSiteLanguage(): { language: 'EN' | 'HI' | 'HINGLISH'; choose: (language: 'EN' | 'HI' | 'HINGLISH') => void } {
  const { language, setLanguage } = useLanguage();
  return { language: language as 'EN' | 'HI' | 'HINGLISH', choose: (next) => setLanguage(next as Language) };
}
export function useSaveSiteLanguage(): void {}
