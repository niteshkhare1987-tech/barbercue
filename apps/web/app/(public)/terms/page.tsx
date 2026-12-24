import type { Metadata } from "next";
import { CUSTOMER_TERMS } from "@barbercue/shared/dist/legal/documents";
import { LegalPage } from "../../../components/legal/LegalPage";
import { legalMetadata } from "../../../lib/legal-metadata";

export const metadata: Metadata = legalMetadata(CUSTOMER_TERMS, "The terms for customers who find, book or queue at a salon with FastQue: who is responsible for the service, payments, cancellation, reviews and complaints.");

export default function Page() {
  return <LegalPage doc={CUSTOMER_TERMS} />;
}
