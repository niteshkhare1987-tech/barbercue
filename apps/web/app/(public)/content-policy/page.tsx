import type { Metadata } from "next";
import { CONTENT_POLICY } from "@barbercue/shared/dist/legal/documents";
import { LegalPage } from "../../../components/legal/LegalPage";
import { legalMetadata } from "../../../lib/legal-metadata";

export const metadata: Metadata = legalMetadata(CONTENT_POLICY, "What may be written, shown or sent on FastQue, how reviews work and how to report something.");

export default function Page() {
  return <LegalPage doc={CONTENT_POLICY} />;
}
