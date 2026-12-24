import type { Metadata } from "next";
import { DELIVERY_POLICY } from "@barbercue/shared/dist/legal/documents";
import { LegalPage } from "../../../components/legal/LegalPage";
import { legalMetadata } from "../../../lib/legal-metadata";

export const metadata: Metadata = legalMetadata(DELIVERY_POLICY, "How services and products booked on FastQue reach you, and how to return a product.");

export default function Page() {
  return <LegalPage doc={DELIVERY_POLICY} />;
}
