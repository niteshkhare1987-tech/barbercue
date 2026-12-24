import type { Metadata } from "next";
import { REFUND_POLICY } from "@barbercue/shared/dist/legal/documents";
import { LegalPage } from "../../../components/legal/LegalPage";
import { legalMetadata } from "../../../lib/legal-metadata";

export const metadata: Metadata = legalMetadata(REFUND_POLICY, "How to cancel a salon booking on FastQue, when a charge can apply and who returns your money.");

export default function Page() {
  return <LegalPage doc={REFUND_POLICY} />;
}
