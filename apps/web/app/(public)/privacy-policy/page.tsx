import type { Metadata } from "next";
import { privacyPolicy } from "@barbercue/shared/dist/legal/documents";
import { LegalPage } from "../../../components/legal/LegalPage";
import { payLinksEnabled } from "../../../lib/dashboard-flags";
import { legalMetadata } from "../../../lib/legal-metadata";

const POLICY = privacyPolicy(payLinksEnabled());

export const metadata: Metadata = legalMetadata(
  POLICY,
  "How FastQue handles your personal data, your rights under India's Digital Personal Data Protection Act, 2023, and how to raise a privacy complaint.",
);

export default function PrivacyPolicyPage() {
  return <LegalPage doc={POLICY} />;
}
