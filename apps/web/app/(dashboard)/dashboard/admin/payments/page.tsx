import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AdminPay } from "../../../../../components/pay/AdminPay";
import { payLinksEnabled } from "../../../../../lib/dashboard-flags";

export default function AdminPaymentsPage() {
  // Hidden until NEXT_PUBLIC_PAY_ENABLED=true; the API also answers 404 until PAY_ENABLED=true.
  if (!payLinksEnabled()) notFound();
  return (
    <Suspense fallback={null}>
      <AdminPay />
    </Suspense>
  );
}
