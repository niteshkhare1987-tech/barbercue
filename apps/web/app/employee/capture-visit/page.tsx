import { notFound } from "next/navigation";
import { CaptureVisit } from "../../../components/crm/CaptureVisit";
import { CrmShell } from "../../../components/crm/CrmShell";
import { fieldTrackingEnabled } from "../../../lib/dashboard-flags";

export default function CaptureVisitPage() {
  if (!fieldTrackingEnabled()) notFound();
  return (
    <CrmShell title="Capture Salon Visit" sub="A live photo of the shop front, with its name board in the picture.">
      <CaptureVisit />
    </CrmShell>
  );
}
