import type { Metadata } from "next";
import { LEGAL_INDEX } from "@barbercue/shared/dist/legal/documents";
import { LegalIndex } from "../../../components/legal/LegalPage";
import { absoluteUrl } from "../../../lib/seo";

export const metadata: Metadata = {
  title: "Terms and Policies",
  description: "All FastQue terms and policies: customers, shop owners, privacy, refunds, delivery, reviews, ranking and complaints.",
  alternates: { canonical: absoluteUrl("/legal") },
};

export default function Page() {
  return <LegalIndex items={LEGAL_INDEX} />;
}
