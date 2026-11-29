import { PaymentReceipt } from "../../../../../components/pay/CustomerPayments";

export default async function PaymentReceiptPage({ params }: { params: Promise<{ intentId: string }> }) {
  const { intentId } = await params;
  return <PaymentReceipt intentId={intentId} />;
}
