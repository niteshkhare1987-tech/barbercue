import { legalText, type LegalDocument } from "@barbercue/shared";
import type { ReactNode } from "react";
import { Linked } from "./LegalText";

/** The numbered sections of a legal text, on its page and on the acceptance screen. */
export function LegalBody({ doc, language, cookieChoice, idPrefix = "" }: { doc: LegalDocument; language: string; cookieChoice?: ReactNode; idPrefix?: string }) {
  return (
    <>
      {doc.sections.map((section, n) => (
        <section key={section.id} id={idPrefix + section.id}>
          <h2>{n + 1}. {legalText(section.title, language)}</h2>
          {section.body.map((block, i) => {
            if ("list" in block) return <ul key={i}>{block.list.map((item, k) => <li key={k}><Linked text={legalText(item, language)} /></li>)}</ul>;
            if ("heading" in block) return <h3 key={i}>{legalText(block.heading, language)}</h3>;
            if ("cookieChoice" in block) return cookieChoice ? <p key={i}>{cookieChoice}</p> : null;
            return <p key={i}><Linked text={legalText(block, language)} /></p>;
          })}
        </section>
      ))}
    </>
  );
}
