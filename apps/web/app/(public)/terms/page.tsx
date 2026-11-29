import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { COMPANY, PolicyPage } from "../../../components/landing/PolicyPage";
import { policyPagesEnabled } from "../../../lib/dashboard-flags";
import { absoluteUrl } from "../../../lib/seo";

export const metadata: Metadata = {
  title: "Terms of Use",
  description: "Terms for using FastQue to discover salons, book appointments, join live queues, order products and pay online.",
  alternates: { canonical: absoluteUrl("/terms") },
  // Not indexed until the business has reviewed the text.
  robots: { index: false, follow: true },
};

export default function TermsPage() {
  if (!policyPagesEnabled()) notFound();
  return (
    <PolicyPage
      eyebrow="FastQue legal information"
      title="Terms of Use"
      updated="December 1, 2026"
      lead={<>These terms apply when you use the FastQue app or {COMPANY.website}. {COMPANY.brand} is operated by {COMPANY.legalName}.</>}
    >
      <h2>What FastQue does</h2>
      <p>
        FastQue helps customers discover salons and other grooming and beauty businesses, book appointments, join
        participating live queues, order products and book home services. Businesses use FastQue to manage their
        services, staff, bookings and queues. The business you book with provides the service and sets its prices,
        hours and cancellation rules.
      </p>
      <h2>Your account</h2>
      <p>
        Keep your sign-in details private. You are responsible for activity on your account. Never share a password,
        OTP or payment PIN with anyone, including people who say they are from FastQue.
      </p>
      <h2>Bookings and queues</h2>
      <p>
        A booking is confirmed when FastQue shows it as confirmed. Some businesses ask for an advance or full payment
        online before a booking is confirmed; if it is not paid within the time shown, the booking hold expires. Queue
        positions and waiting times are estimates and can change.
      </p>
      <h2>Prices and payments</h2>
      <ul>
        <li>The amount to pay is calculated by FastQue from the business&apos;s listed prices, applicable offers, coupons and credits, and is shown before you pay.</li>
        <li>Online payments are processed by our payment partner, Razorpay. FastQue does not see or store your card number, CVV, UPI PIN or OTP.</li>
        <li>A payment counts as made only after FastQue has confirmed it with the payment partner.</li>
        <li>Where the business allows it, you can choose to pay at the venue instead.</li>
        <li>FastQue may charge businesses a commission on online payments. It is not added to the amount you pay.</li>
      </ul>
      <h2>Cancellations and refunds</h2>
      <p>
        See the Cancellation &amp; Refund Policy. If you paid but your booking or order could not be completed, FastQue
        refunds the full amount automatically.
      </p>
      <h2>Acceptable use</h2>
      <p>
        Do not misuse FastQue: no fake bookings, no attempts to access other people&apos;s accounts or data, no interference
        with the service, and no unlawful content in reviews or messages.
      </p>
      <h2>Changes</h2>
      <p>FastQue may update these terms. The current version is always published on this page.</p>
    </PolicyPage>
  );
}
