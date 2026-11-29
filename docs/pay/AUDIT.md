# FastQue Pay (Razorpay, test mode) — Step 0 audit

Razorpay facts: see `RAZORPAY_NOTES.md` in this folder.

## Repository
- npm workspaces: `apps/backend` (NestJS 11, Prisma 5.22, Postgres), `apps/web` (Next 16; AGENTS.md: read `node_modules/next/dist/docs` first), `apps/mobile`, `packages/shared` (zod DTOs, pure domain functions, `export *` from `index.ts`).
- Global JWT guard + `@Public()`, `@Roles(...)`, `@CurrentUser()`; `ZodValidationPipe`; `AppException(code, message, status)`; `AllExceptionsFilter`.
- `SalonAccessService` (global): `assertOwnerOrAdminAccess(userId, salonId)` etc.
- Roles: CUSTOMER, SALON_STAFF, SALON_OWNER, FIELD_EXECUTIVE, PLATFORM_ADMIN, CO_FOUNDER, HR_ADMIN, SALES_ADMIN, PLATFORM_VIEWER, WORK_REVIEWER. Session audiences (CUSTOMER/STAFF/EMPLOYEE/ADMIN) cap roles.
- `main.ts`: no raw body today → must add `rawBody: true` for webhook signature (adds `req.rawBody`, no behaviour change).
- Scheduler: `DbDeadlineSchedulerService.register({name, domain, nextDueAt, runDue})`.
- QA fixture guard: `src/common/qa-database-target.ts` (loopback + disposable name). E2E pattern: `DATABASE_URL` must be localhost and end `_e2e`, else `describe.skip`.

## Existing payment-related code (nothing calls a real gateway today)
- `Payment` / `Refund` / `PaymentProvider{RAZORPAY}` / `PaymentStatus` tables: **schema-only, unused** (PAYMENTS.md design never coded). Left untouched.
- `PAYMENTS.md`: Razorpay confirmed as vendor behind an interface; UPI-only V1; webhook-only state changes; idempotency key; refunds ≤ paid; "no platform commission in V1"; "no payout/settlement system". This task deliberately extends that (commission + Route), all flag-gated.
- Salon bookings: `SalonPaymentPolicy.prepaymentRequirement` NONE|OPTIONAL|PARTIAL|FULL, `prepaymentPercentage`; `BookingsService.create` sets PENDING_PAYMENT only when PARTIAL/FULL **and** the salon has a payment QR (`paymentQrImageUrl`, manual UPI). `Booking.prepaymentRequiredAmount` snapshot (rupees Decimal). `BookingExpiryService` expires PENDING_PAYMENT after 10 min (DB deadline scheduler) → a payment captured after that is "booking failed after payment".
- Salon invoices (`Invoice`, `InvoicePayment` kind PAYMENT|REFUND, method CASH|UPI|CARD|OTHER) for BOOKING and QUEUE_ENTRY sources — this is where live-queue / pay-at-counter balances live.
- Home services: `HomeBooking.totalPaise`, `paymentStatus` NOT_DUE|PENDING|PARTIAL|CONFIRMED|DISPUTED, `paymentMethod` CASH|DIRECT_UPI|OTHER_OFFLINE, `HomePaymentRecord`, `HomeRefundRecord` (offline only).
- Salon product marketplace (`shop`): `ShopOrder.paymentMethod` PAY_AT_SALON|ONLINE, `paymentStatus` UNPAID|PAID_AT_SALON|PAID_ONLINE|REFUNDED — ONLINE never produced today.
- FastQue direct sales (`commerce`): COD only; `CommercePaymentStatus` COD_* / SETTLEMENT_* / REFUND_PENDING / REFUNDED_OFFLINE / VOID; own coupon engine (`CommerceCoupon`), courier settlement imports.
- Salon plans: `Plan.priceMonthly`, `Salon.planId` (B2B billing inert in V1). Customer membership: `CustomerPremiumPlan.priceInr` + `CustomerSubscription` (activated only by `activateForDevelopment`).
- Salon offers (`Offer*`) and commerce coupons are domain-specific; there is no platform coupon.
- Work marketplace (`src/work/payments`): provider interface, sandbox provider (HMAC, timestamp, refused in production), manual bank provider, webhook events table keyed by provider event id, append-only double-entry ledger. Pattern reused; tables not shared (Work is a separate money domain).
- Finance (`src/finance`): company expenses/funding/contributors, `hasFinancePermission(roles, …)`. Gateway revenue is not written into Finance (separate follow-up).
- Policy pages: `/privacy-policy` (says "FastQue is not a payment gateway… UPI app and salon" — must be updated when Pay goes live), `/contact-us`, `/about-us`, `/account-deletion`, `/hr-policy`. **Missing:** terms of service, cancellation & refund policy, shipping & delivery policy.
- Verified company facts in repo: legal name "FastQue Digital Technology Private Limited" (homepage JSON-LD; HR policy page), brand FastQue, website fastque.com, email support@fastque.com, area served India. **Not in repo:** registered office address, CIN, GSTIN, phone number, grievance officer name/contact, refund timelines approved by the business, shipping partners/timelines, governing-law city.

## Design decisions
1. New module `apps/backend/src/pay` ("FastQue Pay"), new `pay_*` tables (additive migration). Legacy `payments`/`refunds` untouched.
2. Provider interface `PayGateway` (orders, checkout signature, webhook verify, fetch payment / order payments, capture, refund w/ idempotency, Route transfers + reversal, settlement recon). Adapters: `RazorpayGateway` (fetch + Basic auth, **test mode only**: refuses `RAZORPAY_MODE` ≠ `test` and key ids starting `rzp_live_`), `SimulatorGateway` (same HMAC algorithms, in-process state, refused in production; used by e2e and local browser QA because no Razorpay test keys are available to this session), `Unconfigured` (fail closed 503).
3. Purposes via resolvers: SALON_BOOKING (ADVANCE/FULL), SALON_INVOICE (live queue / counter balance), HOME_BOOKING, SHOP_ORDER, COMMERCE_ORDER, SALON_SUBSCRIPTION, CUSTOMER_MEMBERSHIP. Each resolver computes the amount server-side and fulfils in the same DB transaction that marks the intent PAID.
4. State changes only after server checks: checkout signature (HMAC of stored order id | payment id) **and** provider fetch (amount, currency, order id, captured) or a signature-verified webhook. Dedupe on `x-razorpay-event-id` (unique) and `providerPaymentId` (unique); intent row lock (`FOR UPDATE`).
5. Fulfilment failure after capture (expired/cancelled booking, cancelled order) → intent `fulfilment=FAILED`, system refund auto-approved (flag) and executed; audited.
6. Refunds: REQUESTED → APPROVED/REJECTED (approver ≠ requester; PLATFORM_ADMIN/CO_FOUNDER) → PROCESSING → PROCESSED/FAILED via webhook or reconciliation. Sum of live refunds ≤ paid, checked under lock. Provider idempotency header derived from refund id.
7. Route: `pay_linked_accounts` (acc_ id entered by admin after Razorpay KYC in dashboard), `pay_commission_rules` (purpose / payee specific, bps + flat, most specific wins), commission snapshot on intent, transfer after capture (`PAY_ROUTE_ENABLED`), proportional reversal on refund.
8. Reconciliation job + manual trigger: stale CREATED/ATTEMPTED intents → fetch order payments (recover missed webhooks, capture authorized, expire); PROCESSING refunds → fetch; paid-but-unfulfilled → refund; records runs and mismatches.
9. Platform coupons `pay_coupons` (percent/fixed, caps, per-customer, purposes), reserved on intent creation, released if the intent expires/fails.
10. Append-only `pay_audit_logs` (DB trigger). Never stores card data, UPI PIN, OTP, or raw method details beyond provider `method` string.
11. Flags (all off): backend `PAY_ENABLED`, `PAY_PROVIDER`, `PAY_PURPOSES`, `PAY_ROUTE_ENABLED`; web `NEXT_PUBLIC_PAY_ENABLED`. Salon opt-in `SalonPaymentPolicy.gatewayEnabled` (default false) so bookings keep today's behaviour.
