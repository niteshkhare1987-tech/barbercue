import Link from "next/link";
import { StyleAdvisorFlow } from "../../../components/style-advisor/StyleAdvisorFlow";
import styles from "../../../components/style-advisor/style-advisor.module.css";

// AI Style Advisor (9 Dec, owner request): only the Advisor here. Ready looks live on their own
// page, /style-gallery. Auth gating (RequireRole) and the CustomerShell live in layout.tsx.
export default function StyleAdvisorPage() {
  return (
    <main className={styles.page} data-keep-colors>
      <header className={styles.studioHeader}>
        <div>
          <h1 className={styles.pageTitle}>AI Style Advisor</h1>
          <p className={styles.pageSubtitle}>Try a new cut, colour or finish on your own photo.</p>
        </div>
        <Link href="/style-gallery">Browse the Style Gallery →</Link>
      </header>
      <StyleAdvisorFlow />
    </main>
  );
}
