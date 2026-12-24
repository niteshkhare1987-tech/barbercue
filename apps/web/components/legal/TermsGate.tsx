"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { legalText, type Language, type LegalDocument, type LegalText, type TermsDocument } from "@barbercue/shared";
import { ApiError } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useTerms } from "../../lib/terms";
import { useSiteLanguage } from "../../lib/site-language/use-site-language";
import { BrandLockup } from "../ui/BrandLockup";
import { LegalBody } from "./LegalBody";
import styles from "./terms-gate.module.css";

/** Pages that stay open without accepting: the texts themselves, help, and leaving FastQue. */
const OPEN = /^\/(legal|terms|business-terms|privacy-policy|privacy|cancellation-refund-policy|shipping-policy|content-policy|how-salons-are-ranked|grievance|contact-us|account-deletion)(\/|$)/;

const LANGUAGES: Array<[Language, string]> = [["EN", "English"], ["HI", "हिंदी"], ["HINGLISH", "Hinglish"]];

const WORDS: Record<TermsDocument, { why: LegalText; tick: LegalText }> = {
  OWNER_TERMS: {
    why: ["Please read this once and accept it. Your dashboard opens right after.", "कृपया इसे एक बार पढ़कर स्वीकार करें। उसके तुरंत बाद आपका डैशबोर्ड खुल जाएगा।"],
    tick: ["I have read the Terms for Shop Owners and agree to them. I own this business or am allowed to accept for it.", "मैंने दुकान मालिकों के नियम और शर्तें पढ़ ली हैं और उनसे सहमत हूँ। यह व्यवसाय मेरा है या मुझे इसकी तरफ़ से स्वीकार करने का अधिकार है।"],
  },
  CUSTOMER_TERMS: {
    why: ["Please read this once and accept it to go on.", "आगे बढ़ने के लिए कृपया इसे एक बार पढ़कर स्वीकार करें।"],
    tick: ["I am 18 or older. I have read the Terms for Customers and agree to them.", "मेरी उम्र 18 साल या ज़्यादा है। मैंने ग्राहकों के नियम और शर्तें पढ़ ली हैं और उनसे सहमत हूँ।"],
  },
};

/** Shows the terms once, over the page, until they are accepted. Mounted in the root layout. */
export function TermsGate() {
  const pathname = usePathname() ?? "/";
  const { document, state, accept } = useTerms();
  if (!document || state === "none" || OPEN.test(pathname)) return null;
  if (state === "checking") return document === "OWNER_TERMS" && pathname.startsWith("/dashboard") ? <div className={styles.cover} role="status" aria-label="Loading" /> : null;
  return <Ask key={document} document={document} accept={accept} />;
}

function Ask({ document, accept }: { document: TermsDocument; accept: ReturnType<typeof useTerms>["accept"] }) {
  const { logout } = useAuth();
  const site = useSiteLanguage();
  const [language, setLanguage] = useState<Language>(site.language);
  const [doc, setDoc] = useState<LegalDocument | null>(null);
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const t = (text: LegalText) => legalText(text, language);
  const words = WORDS[document];

  useEffect(() => {
    let gone = false;
    import("@barbercue/shared/dist/legal/documents")
      .then((m) => !gone && setDoc(m.TERMS[document]))
      .catch(() => !gone && setTimeout(() => setFailed((n) => n + 1), 2000));
    return () => {
      gone = true;
    };
  }, [document, failed]);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return undefined;
    if (!el.open) el.showModal();
    // Otherwise the first button, "Sign out", would be waiting for the Enter key.
    page.current?.focus();
    // A browser may close a dialog on the second press of Escape whatever the page says.
    const reopen = () => el.isConnected && !el.open && el.showModal();
    el.addEventListener("close", reopen);
    return () => el.removeEventListener("close", reopen);
  }, []);

  async function go() {
    if (!ticked || busy) return;
    setBusy(true);
    setError(null);
    try {
      await accept({ language });
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === "TERMS_CHANGED"
          ? t(["The terms have changed. Please reload the page and read the new version.", "शर्तें बदल गई हैं। कृपया पेज फिर से खोलें और नया संस्करण पढ़ें।"])
          : t(["This could not be saved. Please check your internet and try again.", "यह सेव नहीं हो पाया। कृपया इंटरनेट देखें और फिर कोशिश करें।"]),
      );
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className={styles.gate} aria-labelledby="terms-title" onCancel={(e) => e.preventDefault()} translate="no">
      <div className={styles.top}>
        <BrandLockup compact canonicalArtwork />
        <button type="button" className={styles.out} onClick={() => void logout()}>{t(["Sign out", "साइन आउट"])}</button>
      </div>
      <div ref={page} className={styles.scroll} tabIndex={0} role="region" aria-labelledby="terms-title">
        <div className={styles.text}>
          <div className={styles.languages} role="radiogroup" aria-label="Language / भाषा">
            {LANGUAGES.map(([id, name]) => (
              <button key={id} type="button" role="radio" aria-checked={language === id} className={language === id ? styles.on : undefined} onClick={() => setLanguage(id)}>{name}</button>
            ))}
          </div>
          {doc ? (
            <>
              <h1 id="terms-title">{t(doc.title)}</h1>
              <p className={styles.why}>{t(words.why)}</p>
              <div className={styles.short}>
                <h2>{t(["In short", "थोड़े शब्दों में"])}</h2>
                <ul>{doc.short.map((point, i) => <li key={i}>{t(point)}</li>)}</ul>
              </div>
              <p>{t(doc.lead)}</p>
              <LegalBody doc={doc} language={language} idPrefix="gate-" />
            </>
          ) : (
            <h1 id="terms-title">{t(["Loading the terms…", "शर्तें खुल रही हैं…"])}</h1>
          )}
        </div>
      </div>
      <div className={styles.foot}>
        <div className={styles.footIn}>
          {error && <p className={styles.error} role="alert">{error}</p>}
          <label className={styles.tick}>
            <input type="checkbox" checked={ticked} disabled={!doc} onChange={(e) => setTicked(e.target.checked)} />
            <span>{t(words.tick)}</span>
          </label>
          <button type="button" className={styles.go} disabled={!ticked || busy || !doc} onClick={() => void go()}>
            {busy ? t(["Saving…", "सेव हो रहा है…"]) : t(["Accept and continue", "स्वीकार करें और आगे बढ़ें"])}
          </button>
          <p className={styles.note}>
            {t(["How we use your data is explained separately in the", "हम आपके डेटा का क्या करते हैं, यह अलग से लिखा है:"])}{" "}
            <Link href="/privacy-policy" target="_blank">{t(["Privacy Policy", "प्राइवेसी पॉलिसी"])}</Link>. <Link href="/legal" target="_blank">{t(["All policies", "सभी नीतियाँ"])}</Link>
          </p>
        </div>
      </div>
    </dialog>
  );
}
