import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PolicyPage } from "../../../components/landing/PolicyPage";
import { policyPagesEnabled } from "../../../lib/dashboard-flags";
import { absoluteUrl } from "../../../lib/seo";

export const metadata: Metadata = {
  title: "Cancellation & Refund Policy",
  description: "How cancellations, failed bookings and refunds of online payments work on FastQue.",
  alternates: { canonical: absoluteUrl("/cancellation-refund-policy") },
  robots: { index: false, follow: true },
};

export default function RefundPolicyPage() {
  if (!policyPagesEnabled()) notFound();
  return (
    <PolicyPage
      eyebrow="FastQue legal information"
      title="Cancellation & Refund Policy"
      updated="December 1, 2026"
      lead="How cancelling works, and how money paid online through FastQue is refunded."
    >
      <h2>Cancelling a booking</h2>
      <p>
        You can cancel an upcoming booking from My Appointments. Each business sets its own cancellation window and any
        late-cancellation or no-show charge; FastQue shows that policy before you book and applies it as the business
        configured it.
      </p>
      <h2>When FastQue refunds automatically</h2>
      <ul>
        <li>You paid, but the booking could not be confirmed (for example, the booking hold had already expired) or the order had already been cancelled: the full amount is refunded automatically.</li>
        <li>The same booking or order was paid twice: the extra payment is refunded in full.</li>
      </ul>
      <h2>Asking for a refund</h2>
      <p>
        You can request a refund of an online payment from Account → Payments. Businesses can also request a refund of a
        payment made to them. Every refund request is reviewed and approved by FastQue before it is sent, and you can
        follow its status on the same page.
      </p>
      <h2>How refunds are paid</h2>
      <ul>
        <li>Refunds go back to the original payment method, through our payment partner Razorpay.</li>
        <li>Razorpay&apos;s normal refunds typically reach the customer in 5-7 working days after the refund is processed. Your bank may take longer to show it.</li>
        <li>A refund can be full or partial, but never more than the amount you paid.</li>
        <li>When a cancellation charge applies, the refund is the amount paid minus that charge.</li>
      </ul>
      <h2>Payments made directly to a business</h2>
      <p>
        Payments you make directly to a business (cash, or UPI to the business&apos;s own QR code) are not processed by
        FastQue. Contact the business about refunds of those payments.
      </p>
    </PolicyPage>
  );
}
