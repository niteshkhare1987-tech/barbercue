# FastQue Pay

FastQue's central payment layer. One provider-agnostic module handles every online money flow;
Razorpay is the first provider and runs **in test mode only** in this build. Everything is off by
default.

- Step 0 audit: [AUDIT.md](AUDIT.md)
- Razorpay facts verified against razorpay.com/docs: [RAZORPAY_NOTES.md](RAZORPAY_NOTES.md)
- Razorpay account activation checklist: [RAZORPAY_ACTIVATION_CHECKLIST.md](RAZORPAY_ACTIVATION_CHECKLIST.md)
- Production readiness report: [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md)
- Policy pages audit: [POLICY_PAGES.md](POLICY_PAGES.md)

## Switches

| Where | Variable | Default | Effect |
|---|---|---|---|
| API | `PAY_ENABLED` | off | Every `/pay`, `/admin/pay`, `/owner/pay` route answers 404 (`PAY_DISABLED`) until `true`. `GET /pay/config` always answers. |
| API | `PAY_PROVIDER` | none | `razorpay` (test mode only), `simulator` (local only, refused when `NODE_ENV=production`), anything else fails closed (503 `PAY_NOT_CONFIGURED`). |
| API | `PAY_PURPOSES` | none | Comma list or `ALL`. A purpose that is not listed cannot create payments. |
| API | `PAY_ROUTE_ENABLED` | off | Transfer payee shares with Razorpay Route after capture. |
| API | `PAY_AUTO_REFUND_FULFILMENT_FAILURE` | on | Paid-but-unfulfilled items are refunded without manual approval (audited). |
| API | `PAY_CAPTURE` | auto | `manual` makes FastQue capture authorized payments itself. |
| API | `PAY_RECONCILE_INTERVAL_SECONDS` | 300 | Reconciliation interval; `0` disables the timer (admins can still run it). |
| API | `RAZORPAY_MODE` | — | Must be exactly `test`. Live mode is refused at startup. |
| API | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | — | Server-side only. A key id starting `rzp_live_` is refused. |
| API | `PAY_SIMULATOR_SECRET`, `PAY_SIMULATOR_WEBHOOK_SECRET` | — | Simulator only, 16+ characters. |
| Web | `NEXT_PUBLIC_PAY_ENABLED` | off | Shows Account → Payments, "Pay advance online" on bookings, the owner Online payments panel, Admin → Finance → Online Payments, and the payment wording in the privacy policy. |
| Web | `NEXT_PUBLIC_POLICY_PAGES_ENABLED` | off | `/terms`, `/cancellation-refund-policy`, `/shipping-policy` (404 until on; `noindex`). |
| Salon | `salon_payment_policies.gatewayEnabled` | false | Per-salon opt-in (owner toggle). Only then does a PARTIAL/FULL prepayment policy hold bookings for online payment through FastQue Pay. |

With every switch off, nothing changes for existing users: bookings, queue, marketplace, home
services and commerce behave exactly as before (covered by the first e2e test and the full suites).

## Architecture

```
apps/backend/src/pay/
  gateway/pay-gateway.ts         PayGateway interface (provider-neutral) + Unconfigured (fail closed)
  gateway/razorpay.gateway.ts    Razorpay adapter: Orders, checkout + webhook signatures, payments,
                                 capture, refunds (X-Refund-Idempotency), Route transfers/reversals,
                                 settlement recon. fetch-based, injectable transport, GET-only retries.
  gateway/simulator.gateway.ts   Local simulator using Razorpay's signature formulas and payload shapes
  payables/*.ts                  One resolver per money flow: computes the amount from server records,
                                 checks who may pay, fulfils inside the PAID transaction, reacts to refunds
  pay-intents.service.ts         create intent → provider order; verify checkout; settle; webhooks
  pay-refunds.service.ts         request → approve/reject → provider → processed/failed
  pay-route.service.ts           commission rules, Route transfers, proportional reversals
  pay-reconciliation.service.ts  recovery, expiry, refund/transfer retries, settlement comparison
  pay-admin.service.ts           analytics, lists, configuration, salon summary
  pay.controllers.ts             customer, webhook, admin, owner and simulator controllers
packages/shared/src/pay.ts       enums, zod schemas, DTOs, pure money rules (tested)
apps/web/components/pay/*        PayButton (Razorpay Checkout or simulator), customer payments and
                                 receipts, owner panel, admin dashboard
```

Adding Cashfree, PhonePe or another provider = one class implementing `PayGateway` plus a branch in
`createPayGateway()`. Business code never calls a provider directly.

### Purposes

| Purpose | Reference | Who pays | Payee | On paid |
|---|---|---|---|---|
| `SALON_BOOKING` (ADVANCE / FULL / BALANCE) | booking id | the booking's customer | salon | `PENDING_PAYMENT → CONFIRMED` (compare-and-set) |
| `SALON_INVOICE` (live queue, counter bill, balance) | invoice id | the invoice's customer | salon | `InvoicePayment` row (method from provider: UPI/CARD/OTHER) |
| `HOME_BOOKING` | home booking id | its customer | home provider | `paymentStatus = CONFIRMED` |
| `SHOP_ORDER` (salon marketplace) | shop order id | its customer | salon | `paymentMethod = ONLINE`, `paymentStatus = PAID_ONLINE` |
| `COMMERCE_ORDER` (FastQue direct sales) | commerce order id | its customer | seller | `paymentMethod = ONLINE`, `paymentStatus = PAID_ONLINE` (new enum value) |
| `SALON_SUBSCRIPTION` | salon id + plan id | the salon owner | FastQue | `pay_salon_plan_periods` row (30 days), `salons.planId` |
| `CUSTOMER_MEMBERSHIP` | own user id + plan id | the customer | FastQue | `CustomerSubscription` (1 year) + credit allocation |

"Pay at salon" stays the default: nothing is created unless a customer chooses to pay online or the
salon has opted in and its policy requires prepayment.

### Payment flow

1. `POST /pay/intents` with `Idempotency-Key`. The resolver computes the amount; coupons and the
   commission snapshot are applied; a provider order is created outside any DB transaction; the
   intent is stored. Same key → same intent; a second tab → the live intent is resumed; at most one
   live intent per (purpose, reference, kind) is enforced by a partial unique index.
2. The browser opens Razorpay Checkout (`checkout.js`, loaded only on click) with our order id.
3. `POST /pay/intents/:id/verify` with the handler fields. The server checks the signature against
   **its stored order id**, then fetches the payment from Razorpay and checks order id, amount,
   currency and status; captures if only authorized.
4. Webhooks (`POST /pay/webhooks/razorpay`) are verified over the raw body, stored once per
   `x-razorpay-event-id`, and drive the same idempotent `settle()`.
5. `settleCaptured()` runs under the intent's row lock: records the payment (unique provider id),
   marks PAID, fulfils in the same transaction. A duplicate capture or a second paid order is
   refunded automatically; a failed fulfilment (expired hold, cancelled order) is refunded
   automatically (flag) and audited.
6. After commit: refunds are sent and Route transfers created; reconciliation retries anything that
   failed.

### Refunds

`REQUESTED → APPROVED | REJECTED → PROCESSING → PROCESSED | FAILED`. Customers request on their own
payments, owners on their salon's, finance roles on any. PLATFORM_ADMIN or CO_FOUNDER approve,
never their own request. The refundable balance is checked under the row lock. The provider call
carries an idempotency key derived from the refund id. "Processed" comes only from the provider.
A processed refund reverses the same share of the payee's Route transfer.

### Reconciliation and failed-payment recovery

Every run (timer or Admin → Online Payments → Reconciliation → Run now):
unpaid intents → provider lookup (settles lost webhooks / closed tabs, captures authorized
payments, records failures, expires and releases coupons); approved-but-unsent refunds → resend;
processing refunds → lookup; paid-but-unfulfilled → refund; paid items cancelled afterwards (shop,
commerce, home) → refund (auto for business-side cancellations, review for customer cancellations);
missing/failed transfers → (re)send; today's settlement recon lines vs our records. Results and
mismatches are stored per run.

## Security

- Secrets only in server env vars; `.env.example` holds empty placeholders. The browser receives the
  public key id only.
- Checkout signature: HMAC-SHA256(key secret, `stored order id|payment id`), constant-time compare.
  Webhook signature: HMAC-SHA256(webhook secret, raw body). Raw body via `NestFactory.create(..., { rawBody: true })`.
- Amount, currency, order id and capture status are always re-checked with the provider (or come in
  a signed webhook). Signed but mismatching events are acknowledged, audited, never applied.
- Idempotency: `Idempotency-Key` per intent; unique provider order, payment, refund and transfer
  ids; unique webhook event id; partial unique index for live intents; row locks.
- RBAC: customer/owner/admin endpoints enforce ownership server-side; configuration and
  reconciliation are PLATFORM_ADMIN only; refund approval PLATFORM_ADMIN/CO_FOUNDER with no
  self-approval; PLATFORM_VIEWER is read-only.
- Audit: append-only `pay_audit_logs` (a DB trigger refuses UPDATE/DELETE).
- No card numbers, CVV, UPI PINs, OTPs, VPAs or contact details are stored; webhook payloads are
  stored redacted to ids, statuses and amounts. `pay_payments` has no card/VPA/PIN/OTP columns (tested).
- DB checks: positive paise amounts, refunds ≤ amount, commission ≤ amount, INR only.

## Running locally

1. Apply the migration chain to a disposable database (`apps/backend/scripts/verify-migration-chain.sh`).
2. API env: `PAY_ENABLED=true PAY_PROVIDER=simulator PAY_PURPOSES=ALL PAY_SIMULATOR_SECRET=… PAY_SIMULATOR_WEBHOOK_SECRET=…`.
   For Razorpay test mode instead: `PAY_PROVIDER=razorpay RAZORPAY_MODE=test RAZORPAY_KEY_ID=… RAZORPAY_KEY_SECRET=… RAZORPAY_WEBHOOK_SECRET=…`
   and point a Razorpay test-mode webhook at a public HTTPS URL that forwards to `/api/v1/pay/webhooks/razorpay`
   (Razorpay cannot reach localhost; some tunnel domains are blocked by Razorpay).
3. Web env: `NEXT_PUBLIC_PAY_ENABLED=true` (and `NEXT_PUBLIC_POLICY_PAGES_ENABLED=true` to view the policy pages).
4. Demo data: `apps/backend/prisma/seed-pay-demo.ts` (refuses anything but a local `*_qa` database;
   writes browser sessions to a file outside the repo, never a password).

## Tests

- `packages/shared/src/__tests__/pay.test.ts` — money rules, permissions, schemas.
- `apps/backend/src/pay/gateway/pay-gateway.spec.ts` — Razorpay signatures and webhook verification,
  test-mode refusal, HTTP calls (orders, refunds with idempotency header, retries, Route), simulator,
  configuration.
- `apps/backend/test/pay.e2e-spec.ts` — real AppModule on a database whose name ends in `_e2e`:
  flags off; advance payment with server amount, idempotency, forged signatures; webhook dedupe and
  tampering; failed attempt then webhook-only success; lost webhook recovered by reconciliation;
  booking expired after payment → automatic refund; refund approvals, no self-approval, no
  over-refund; commission + Route transfer + reversal; coupons and their release on expiry; counter
  bill, membership and salon plan; provider outage and concurrency; analytics, append-only audit, RBAC.
- `apps/web/components/pay/__tests__/pay.test.jsx` — flags, route access, PayButton success /
  failure / paid-but-unfulfilled, admin refund approval.
