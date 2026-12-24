import type { Metadata } from "next";
import { RANKING_POLICY } from "@barbercue/shared/dist/legal/documents";
import { LegalPage } from "../../../components/legal/LegalPage";
import { legalMetadata } from "../../../lib/legal-metadata";

export const metadata: Metadata = legalMetadata(RANKING_POLICY, "What decides the order in which FastQue shows salons. No shop can pay for a higher place.");

export default function Page() {
  return <LegalPage doc={RANKING_POLICY} />;
}
