import type { Metadata } from "next";
import { OWNER_TERMS } from "@barbercue/shared/dist/legal/documents";
import { LegalPage } from "../../../components/legal/LegalPage";
import { legalMetadata } from "../../../lib/legal-metadata";

export const metadata: Metadata = legalMetadata(OWNER_TERMS, "The agreement between FastQue and every shop owner: service on time, prices, refunds, licences, staff, customer data and responsibility.");

export default function Page() {
  return <LegalPage doc={OWNER_TERMS} />;
}
