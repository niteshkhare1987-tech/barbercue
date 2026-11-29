import { PaymentsPanel } from "../../../../../../components/owner/FinancePanels";
import { OwnerPayPanel } from "../../../../../../components/pay/OwnerPayPanel";

export default async function Page({ params }: { params: Promise<{ salonId: string }> }) {
  const { salonId } = await params;
  return (
    <main aria-label="Payments">
      <PaymentsPanel salonId={salonId} />
      {/* FastQue Pay online payments; renders nothing unless NEXT_PUBLIC_PAY_ENABLED=true. */}
      <OwnerPayPanel salonId={salonId} />
    </main>
  );
}
