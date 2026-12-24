import type { Metadata } from "next";
import type { LegalDocument } from "@barbercue/shared";
import { absoluteUrl } from "./seo";

/** Search engines read the English version. */
export function legalMetadata(doc: LegalDocument, description: string): Metadata {
  const title = doc.title[0];
  const url = absoluteUrl(doc.path);
  return { title, description, alternates: { canonical: url }, openGraph: { title: `${title} | FastQue`, description, url, type: "website" } };
}
