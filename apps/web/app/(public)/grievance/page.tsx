import type { Metadata } from "next";
import { GRIEVANCE_POLICY } from "@barbercue/shared/dist/legal/documents";
import { LegalPage } from "../../../components/legal/LegalPage";
import { legalMetadata } from "../../../lib/legal-metadata";

export const metadata: Metadata = legalMetadata(GRIEVANCE_POLICY, "How to complain to FastQue, how long an answer takes and where else you can go.");

export default function Page() {
  return <LegalPage doc={GRIEVANCE_POLICY} />;
}
