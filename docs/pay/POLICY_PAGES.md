# Policy pages audit (FastQue Pay)

Only company facts found in this repository were used. Nothing was invented.

## Verified in the repository

| Fact | Value | Source |
|---|---|---|
| Legal name | FastQue Digital Technology Private Limited | homepage Organization JSON-LD (`apps/web/app/(public)/page.tsx`); HR policy page spells it "Fastque Digital Technology Private Limited" — **confirm the exact registered spelling** |
| Brand | FastQue | `packages/shared/src/brand.ts` |
| Website | fastque.com | contact page, privacy policy |
| Support email | support@fastque.com | contact page, privacy policy |
| Area served | India | homepage JSON-LD |

## Pages

| Page | Route | State |
|---|---|---|
| Privacy Policy | `/privacy-policy` | Existing, live. With `NEXT_PUBLIC_PAY_ENABLED=true` it describes Razorpay processing and what FastQue does/doesn't store; with the flag off the original wording ("FastQue is not a payment gateway…") is unchanged. |
| Contact Us | `/contact-us` | Existing, live. Email only. |
| Terms of Use | `/terms` | **New**, behind `NEXT_PUBLIC_POLICY_PAGES_ENABLED` (404 until on), `noindex`. |
| Cancellation & Refund Policy | `/cancellation-refund-policy` | **New**, same gating. Describes behaviour the code implements (automatic refunds for paid-but-unfulfilled and duplicates; approval workflow; refunds to original method; Razorpay normal refund timing per docs). |
| Shipping & Delivery Policy | `/shipping-policy` | **New**, same gating. Pickup for salon marketplace, delivery with checkout-shown estimates for FastQue direct sales. |

The existing footer links were not changed; add links to the new pages when they are switched on.

## Missing — must be supplied by the business before publishing

- Registered office address (Razorpay and Indian e-commerce rules commonly expect it on the website).
- CIN and GSTIN (if they are to be shown).
- A customer support phone number, if one exists.
- Grievance officer name and contact (Consumer Protection (E-Commerce) Rules expectation — confirm with counsel).
- Governing law / jurisdiction city for the Terms.
- Business-decided refund windows (how long after payment a customer may request a refund) and
  per-purpose rules (memberships, salon plans, product returns) — the pages describe only what the
  code does today.
- Delivery partners, serviceable areas and typical timelines for FastQue direct product sales.
- Legal review of all text. The new pages are deliberately minimal and must not be read as legal advice.
