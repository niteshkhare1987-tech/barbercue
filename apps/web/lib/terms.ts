"use client";

import { useCallback, useEffect, useState } from "react";
import { LEGAL_PATHS, LEGAL_VERSION, termsFor, type AcceptTermsInput, type TermsDocument, type TermsStatusDto } from "@barbercue/shared";
import { apiFetch } from "./api";
import { useAuth } from "./auth-context";

/** An owner's dashboard stays covered while the answer is on its way, but never longer than this. */
const WAIT_MS = 4000;
const AGAIN_MS = 60_000;
/** One entry for each person and document: a shop owner can also be a customer on the same device. */
const KEY = "fq-terms:";

function remembered(who: string, version: string): boolean {
  try {
    return window.localStorage.getItem(KEY + who) === version;
  } catch {
    return false;
  }
}
function remember(who: string, version: string) {
  try {
    window.localStorage.setItem(KEY + who, version);
  } catch {
    /* asked again on the next page load; the server knows the answer */
  }
}

/**
 * Whether the signed-in person still has to accept their terms. "ask" only when the server says so:
 * if it cannot be reached, nobody is locked out of a running shop.
 */
export function useTerms(): { document: TermsDocument | null; state: "none" | "checking" | "ask"; accept: (input: Pick<AcceptTermsInput, "language">) => Promise<void> } {
  const { user } = useAuth();
  const userId = user?.id;
  const document = termsFor(user);
  const version = document && LEGAL_VERSION[document];
  const who = userId && document ? `${userId}:${document}` : null;
  const [answer, setAnswer] = useState<{ who: string; ask: boolean } | null>(null);

  useEffect(() => {
    if (!who || !version || remembered(who, version)) return undefined;
    let gone = false;
    const check = () =>
      apiFetch<TermsStatusDto>(`${LEGAL_PATHS.root}/${LEGAL_PATHS.terms}`)
        .then((status) => {
          if (status.accepted) remember(who, version);
          // An older or newer server than this page: only its own version can be accepted here.
          if (!gone) setAnswer({ who, ask: !status.accepted && status.version === version });
        })
        .catch(() => {
          if (!gone) setAnswer((a) => a ?? { who, ask: false });
        });
    void check();
    const giveUp = setTimeout(() => !gone && setAnswer((a) => a ?? { who, ask: false }), WAIT_MS);
    // Accepted on another device (a shop's screen has no keyboard): let this one go on by itself.
    const again = setInterval(() => void check(), AGAIN_MS);
    return () => {
      gone = true;
      clearTimeout(giveUp);
      clearInterval(again);
    };
  }, [who, version]);

  const accept = useCallback(
    async ({ language }: Pick<AcceptTermsInput, "language">) => {
      if (!who || !document || !version) return;
      await apiFetch<TermsStatusDto>(`${LEGAL_PATHS.root}/${LEGAL_PATHS.accept}`, {
        method: "POST",
        body: JSON.stringify({ document, version, language, channel: "WEB" } satisfies AcceptTermsInput),
      });
      remember(who, version);
      setAnswer({ who, ask: false });
    },
    [document, version, who],
  );

  if (!who || !version || (answer?.who !== who && remembered(who, version))) return { document, state: "none", accept };
  return { document, state: answer?.who !== who ? "checking" : answer.ask ? "ask" : "none", accept };
}
