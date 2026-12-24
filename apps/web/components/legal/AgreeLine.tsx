"use client";

import Link from "next/link";
import { TERMS_PAGE, legalText, type LegalText, type TermsDocument } from "@barbercue/shared";
import { useSiteLanguage } from "../../lib/site-language/use-site-language";
import own from "./legal.module.css";

/** The sentence under a sign-in, sign-up or join button. */
export function AgreeLine({ document }: { document: TermsDocument }) {
  const { language } = useSiteLanguage();
  const t = (text: LegalText) => legalText(text, language);
  return (
    <p className={own.agree} translate="no">
      {t(["By continuing you agree to the", "आगे बढ़ने का मतलब है कि आप सहमत हैं:"])}{" "}
      <Link href={TERMS_PAGE[document]}>{document === "OWNER_TERMS" ? t(["Terms for Shop Owners", "दुकान मालिकों की शर्तें"]) : t(["Terms for Customers", "ग्राहकों की शर्तें"])}</Link>.{" "}
      {t(["How we use your data:", "हम आपके डेटा का क्या करते हैं:"])} <Link href="/privacy-policy">{t(["Privacy Policy", "प्राइवेसी पॉलिसी"])}</Link>.
    </p>
  );
}
