"use client";

import Link from "next/link";
import { COMPANY_DETAILS, legalText, type LegalDocument, type LegalText } from "@barbercue/shared";
import type { ReactNode } from "react";
import { useSiteLanguage } from "../../lib/site-language/use-site-language";
import { CustomerShell } from "../layout/CustomerShell";
import { CookiePreferencesLink } from "../privacy/ConsentBanner";
import { AskFastQueOnWhatsApp } from "../whatsapp/AskOnWhatsApp";
import styles from "../../app/(public)/privacy-policy/privacy-policy.module.css";
import own from "./legal.module.css";
import { LegalBody } from "./LegalBody";

const LOCALE: Record<string, string> = { HI: "hi-IN" };

/** One look for every policy. The words are already in the reader's language, so the page translator leaves them alone. */
export function LegalShell({ title, lead, updated, language, children }: { title: string; lead: string; updated?: string; language: string; children: ReactNode }) {
  const t = (text: LegalText) => legalText(text, language);
  return (
    <CustomerShell>
      <main className={styles.page} translate="no">
        <article className={styles.article}>
          <header className={styles.hero}>
            <p className={styles.eyebrow}>{t(["Terms and policies", "नियम और नीतियाँ"])}</p>
            <h1 className={own.title}>{title}</h1>
            {updated && (
              <p className={styles.updated}>
                {t(["Last updated", "आख़िरी बदलाव"])}: {new Date(`${updated}T00:00:00Z`).toLocaleDateString(LOCALE[language] ?? "en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}
              </p>
            )}
            <p className={styles.lead}>{lead}</p>
          </header>
          {children}
          <Company language={language} />
        </article>
      </main>
    </CustomerShell>
  );
}

/** Company details the law wants on the page. Details the company has not supplied yet are left out, never guessed. */
function Company({ language }: { language: string }) {
  const t = (text: LegalText) => legalText(text, language);
  const c = COMPANY_DETAILS;
  const rows: Array<[string, ReactNode]> = [
    [t(["Company", "कंपनी"]), c.legalName],
    [t(["Registered office", "रजिस्टर्ड ऑफ़िस"]), c.address],
    ["CIN", c.cin],
    ["GSTIN", c.gstin],
    [t(["Email", "ईमेल"]), <a key="e" href={`mailto:${c.email}`}>{c.email}</a>],
    [t(["Phone", "फ़ोन"]), c.phone && <a key="p" href={`tel:${c.phone}`}>{c.phone}</a>],
    [t(["Grievance officer", "शिकायत अधिकारी"]), c.grievanceOfficer],
  ];
  return (
    <section id="company">
      <h2>{t(["Who we are", "हम कौन हैं"])}</h2>
      <dl className={own.company}>
        {rows.filter(([, value]) => value).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
      </dl>
      <p className={own.more}>
        <AskFastQueOnWhatsApp />
        <Link href="/legal">{t(["All terms and policies", "सभी नियम और नीतियाँ"])}</Link>
      </p>
    </section>
  );
}

export function LegalPage({ doc }: { doc: LegalDocument }) {
  const { language } = useSiteLanguage();
  const t = (text: LegalText) => legalText(text, language);
  return (
    <LegalShell title={t(doc.title)} lead={t(doc.lead)} updated={doc.updated} language={language}>
      {doc.short.length > 0 && (
        <section className={own.short}>
          <h2>{t(["In short", "थोड़े शब्दों में"])}</h2>
          <ul>{doc.short.map((point, i) => <li key={i}>{t(point)}</li>)}</ul>
        </section>
      )}
      {doc.sections.length > 5 && (
        <nav className={styles.contents} aria-label={t(["Contents", "विषय सूची"])}>
          {doc.sections.map((s) => <a key={s.id} href={`#${s.id}`}>{t(s.title)}</a>)}
        </nav>
      )}
      <LegalBody doc={doc} language={language} cookieChoice={<CookiePreferencesLink />} />
    </LegalShell>
  );
}

/** "Terms and policies": the list of all of them. */
export function LegalIndex({ items }: { items: ReadonlyArray<{ path: string; title: LegalText; about: LegalText }> }) {
  const { language } = useSiteLanguage();
  const t = (text: LegalText) => legalText(text, language);
  return (
    <LegalShell title={t(["Terms and Policies", "नियम और नीतियाँ"])} lead={t(["Everything that applies when you use FastQue, in English, Hindi and Hinglish.", "FastQue इस्तेमाल करने पर जो कुछ लागू होता है, अंग्रेज़ी, हिंदी और हिंग्लिश में।"])} language={language}>
      <ul className={own.index}>
        {items.map((item) => (
          <li key={item.path}>
            <Link href={item.path}><strong>{t(item.title)}</strong><span>{t(item.about)}</span></Link>
          </li>
        ))}
      </ul>
    </LegalShell>
  );
}
