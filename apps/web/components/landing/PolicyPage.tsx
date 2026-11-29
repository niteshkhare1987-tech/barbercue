import type { ReactNode } from "react";
import Link from "next/link";
import { CustomerShell } from "../layout/CustomerShell";
import styles from "./info-page.module.css";

/** Verified company facts only (from the repository: homepage JSON-LD and published pages). */
export const COMPANY = {
  legalName: "FastQue Digital Technology Private Limited",
  brand: "FastQue",
  website: "fastque.com",
  email: "support@fastque.com",
} as const;

/** Shared layout for the payment-related policy pages (terms, cancellation & refunds, shipping). */
export function PolicyPage({ eyebrow, title, updated, lead, children }: { eyebrow: string; title: string; updated: string; lead: ReactNode; children: ReactNode }) {
  return (
    <CustomerShell>
      <main className={styles.page}>
        <section className={styles.hero}>
          <p className={styles.eyebrow}>{eyebrow}</p>
          <h1>{title}</h1>
          <p className={styles.lead}>{lead}</p>
          <p className={styles.lead}>Last updated: {updated}</p>
        </section>
        <section className={styles.section}>
          <div className={styles.story}>
            <div>{children}</div>
          </div>
        </section>
        <section className={styles.section}>
          <div className={styles.story}>
            <div>
              <h2>Contact</h2>
              <p>
                {COMPANY.brand} is operated by {COMPANY.legalName}. For questions about this policy, email{" "}
                <a className={styles.inlineLink} href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a>. See also our{" "}
                <Link className={styles.inlineLink} href="/terms">Terms of Use</Link>,{" "}
                <Link className={styles.inlineLink} href="/cancellation-refund-policy">Cancellation &amp; Refund Policy</Link>,{" "}
                <Link className={styles.inlineLink} href="/shipping-policy">Shipping &amp; Delivery Policy</Link> and{" "}
                <Link className={styles.inlineLink} href="/privacy-policy">Privacy Policy</Link>.
              </p>
            </div>
          </div>
        </section>
      </main>
    </CustomerShell>
  );
}
