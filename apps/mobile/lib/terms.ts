import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { LEGAL_PATHS, LEGAL_VERSION, termsFor, type AcceptTermsInput, type Language, type TermsDocument, type TermsStatusDto } from '@barbercue/shared';
import { apiFetch } from './api';
import { useAuth } from './auth-context';
import { getItem, setItem } from './secure-storage';

/** The screen behind stays covered while the answer is on its way, but never longer than this. */
const WAIT_MS = 4000;
/** One entry for each person and document: a shop owner can also be a customer on the same phone. */
const key = (userId: string, document: TermsDocument): string => `fq-terms.${userId}.${document}`;

export type TermsState = 'none' | 'checking' | 'ask';

/**
 * Whether the signed-in person still has to accept their terms (the same rules as the website's
 * lib/terms.ts). "ask" only when the server says so: without a connection nobody is locked out.
 */
export function useTerms(): { document: TermsDocument | null; state: TermsState; accept: (language: Language) => Promise<void> } {
  const { user } = useAuth();
  const userId = user?.id;
  const document = termsFor(user);
  const version = document && LEGAL_VERSION[document];
  const who = userId && document ? `${userId}:${document}` : null;
  const [answer, setAnswer] = useState<{ who: string; ask: boolean } | null>(null);

  useEffect(() => {
    if (!who || !userId || !document || !version) return undefined;
    let gone = false;
    const done = (ask: boolean) => { if (!gone) setAnswer((now) => (now?.who === who ? now : { who, ask })); };
    const giveUp = setTimeout(() => done(false), WAIT_MS);
    void (async () => {
      if ((await getItem(key(userId, document)).catch(() => null)) === version) return done(false);
      try {
        const status = await apiFetch<TermsStatusDto>(`${LEGAL_PATHS.root}/${LEGAL_PATHS.terms}`);
        if (status.accepted) void setItem(key(userId, document), version).catch(() => undefined);
        // An older or newer server than this app: only the app's own version can be accepted here.
        const ask = !status.accepted && status.version === version;
        if (!gone) setAnswer({ who, ask });
      } catch { done(false); }
    })();
    return () => { gone = true; clearTimeout(giveUp); };
  }, [who, userId, document, version]);

  const accept = useCallback(async (language: Language) => {
    if (!who || !userId || !document || !version) return;
    await apiFetch<TermsStatusDto>(`${LEGAL_PATHS.root}/${LEGAL_PATHS.accept}`, {
      method: 'POST',
      body: JSON.stringify({ document, version, language, channel: Platform.OS === 'ios' ? 'IOS' : 'ANDROID' } satisfies AcceptTermsInput),
    });
    void setItem(key(userId, document), version).catch(() => undefined);
    setAnswer({ who, ask: false });
  }, [who, userId, document, version]);

  return { document, state: !who ? 'none' : answer?.who !== who ? 'checking' : answer.ask ? 'ask' : 'none', accept };
}
