import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PolicyPage } from "../../../components/landing/PolicyPage";
import { policyPagesEnabled } from "../../../lib/dashboard-flags";
import { absoluteUrl } from "../../../lib/seo";

export const metadata: Metadata = {
  title: "Shipping & Delivery Policy",
  description: "How products ordered on FastQue are delivered or collected.",
  alternates: { canonical: absoluteUrl("/shipping-policy") },
  robots: { index: false, follow: true },
};

export default function ShippingPolicyPage() {
  if (!policyPagesEnabled()) notFound();
  return (
    <PolicyPage
      eyebrow="FastQue legal information"
      title="Shipping & Delivery Policy"
      updated="December 1, 2026"
      lead="How products ordered on FastQue reach you."
    >
      <h2>Services</h2>
      <p>
        Salon appointments, live queues and home services are services, not shipped goods. Home services are performed
        at the address you choose when booking.
      </p>
      <h2>Products from a salon (Marketplace)</h2>
      <p>
        Products ordered from a salon on the FastQue Marketplace are collected from that salon. The salon accepts the
        order and marks it ready for pickup, and you can follow its status in your account. An order the salon does not
        accept in time expires, and any online payment for it is refunded.
      </p>
      <h2>Products sold by FastQue</h2>
      <ul>
        <li>Orders are delivered to the address you enter at checkout, in the areas FastQue currently serves.</li>
        <li>The estimated delivery window and any delivery charge are shown at checkout before you place the order.</li>
        <li>You can follow the order status (confirmed, packed, shipped, out for delivery, delivered) in your account.</li>
        <li>If an order cannot be delivered, or is cancelled before dispatch, any online payment for it is refunded as described in the Cancellation &amp; Refund Policy.</li>
      </ul>
      <h2>Returns</h2>
      <p>Returns follow the return policy shown for the product. Approved returns of online payments are refunded to the original payment method.</p>
    </PolicyPage>
  );
}
