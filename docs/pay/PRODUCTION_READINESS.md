# FastQue Pay — production readiness report

Status (29 Nov 2026): **built and tested against the local simulator; not yet exercised against
Razorpay's real test-mode API.** Live mode is deliberately impossible in this build. Not pushed,
not deployed.

## What was verified

| Check | Result |
|---|---|
| Shared tests (`packages/shared`, full) | 800/800 pass (incl. 10 new pay tests) |
| Backend unit (full, `--maxWorkers=4`) | 2383 pass, 9 skipped (incl. 11 new gateway tests) |
| Pay e2e (`test/pay.e2e-spec.ts`, DB `fastque_pay_e2e`) | 12/12, run three times |
| Web tests (full) | 1584 pass; 5 fail — the known pre-existing `ArrivalAlertOverlay` failures (6 new pay tests pass) |
| Typecheck backend + web; eslint on touched web files | clean |
| Other e2e suites | `booking.e2e-spec.ts` and `queue.e2e-spec.ts` do not compile on master (stale `signAccessToken` calls, pre-existing); commerce/home e2e need their own named databases owned by other sessions and were not run |
| Migration chain (`verify-migration-chain.sh`) on fresh DBs | passes; no drift in `pay_*` tables |
| Browser (simulator, seeded `fastque_pay_qa`) | booking created PENDING_PAYMENT via the real booking API → failed test payment → retry succeeds → booking CONFIRMED → Payments list + receipt → refund request → co-founder approves → co-founder refused reconciliation (403) → admin runs reconciliation, refund processed → admin overview figures match DB → owner online-payments panel → policy page at 375 px, no horizontal scroll |

## Remaining manual steps (in order)

1. Business: complete RAZORPAY_ACTIVATION_CHECKLIST.md sections A–D.
2. Engineering, staging only: set `PAY_PROVIDER=razorpay`, `RAZORPAY_MODE=test` and the three test
   secrets in the host's secret store; register the test webhook; run the test plan below against
   real Razorpay test mode. Fix anything the real API does differently (see "Unverified").
3. Business + accountant + counsel: commission rates, refund rules, GST on commission, receipts vs tax
   invoices, payment-aggregator/RBI questions for collecting on behalf of salons, policy text and the
   missing company details (POLICY_PAGES.md).
4. Product: decide per purpose which to enable first (`PAY_PURPOSES`), and turn on salons one by one
   (owner toggle `gatewayEnabled`).
5. A separate reviewed change to allow live mode, then section E of the checklist.

## Test plan for Razorpay test mode (staging)

1. Advance for a booking with test UPI `success@razorpay` → booking confirmed, receipt correct.
2. `failure@razorpay` → failure shown, retry on the same order succeeds.
3. Close the Checkout window after paying (or block the verify call) → webhook confirms; with the
   webhook disabled, reconciliation confirms.
4. Let the 10-minute booking hold expire, then pay → automatic full refund appears in the Razorpay Dashboard.
5. Partial refund approved by a second admin → `refund.processed` webhook → status updates.
6. Commission rule + test linked account → Route transfer visible in Dashboard; refund → reversal.
7. Replay a webhook from the Dashboard → acknowledged, no double effect.
8. Card test payments with the cards on Razorpay's integration page.

## Unverified against the real Razorpay API (verify in step 2)

- Exact `order.paid` payload shape (docs page not found; code only uses `payload.payment.entity`).
- Whether Route transfers and linked accounts work in test mode.
- `speed: "optimum"` vs `"normal"` (code sends `normal`, documented on both pages).
- `rzp_test_` / `rzp_live_` key prefixes (not stated in the pages read; used only as an extra guard —
  `RAZORPAY_MODE=test` is the real gate).
- Real Checkout popup (`checkout.js`) was never opened in this session: no test keys were available.

## Known gaps and risks

| Area | Gap / risk | Suggested handling |
|---|---|---|
| Booking cancellations | A customer cancelling a prepaid booking does not trigger an automatic refund; the cancellation-charge rules (PAYMENTS.md "reduced refund") are not wired to FastQue Pay. Refund is requested and approved manually. | Wire `BookingsService.cancel` to request a refund of `paid − charge` (auto-approve within policy). |
| Hold vs payment window | Booking hold is 10 min; an intent stays payable 30 min. Late payments are refunded automatically, but customers may be confused. | Extend the hold while a checkout is ATTEMPTED, or shorten `PAY_INTENT_TTL_MINUTES`. |
| Paid then cancelled (shop, commerce, home) | Refund happens at the next reconciliation run (≤ 5 min), not immediately. | Call the refund from the cancel paths. |
| Multi-instance | Reconciliation's "already running" guard is per process; with several API replicas runs can overlap (operations are idempotent, but wasteful). | Add a Postgres advisory lock or run reconciliation on one worker. |
| Simulator state | In memory, per process; only for local/e2e. Refused in production. | — |
| Home services | Online payment sets `paymentStatus = CONFIRMED` but writes no `HomePaymentRecord`; earnings/payout logic was not reviewed for online-paid visits. | Review with the Home module owners before enabling `HOME_BOOKING`. |
| Commerce | No e2e for `COMMERCE_ORDER` / `SHOP_ORDER` / `HOME_BOOKING` (their fixtures are heavy); resolvers are typechecked and small. | Add to those modules' e2e suites before enabling. |
| Finance module | Gateway collections, fees, commission and refunds are not posted to Admin → Finance. | Add a finance export/ledger feed. |
| Notifications | No push/in-app notifications for payment success, failure or refunds. | Add notification keys. |
| Mobile app | Not integrated (web only). | Razorpay's React Native SDK or a web checkout hand-off. |
| Settlement recon | Compares today's settled payments with our records; fee/tax reconciliation reporting and settlement UTR views are not built. | Add a settlement report. |
| Coupons | Platform-funded only; no budget cap or funding accounting. | Add budgets before large campaigns. |
| Policies | The pages lack the company's address, phone, CIN/GSTIN and grievance officer. | See POLICY_PAGES.md. |
| Webhook reachability | Needs a public HTTPS URL; Razorpay disables a webhook after 24 h of failures (docs). | Monitoring + reconciliation already covers missed events. |

## Dependencies

- No new npm packages (Razorpay is called over HTTPS with `fetch`; Checkout script loaded from
  `https://checkout.razorpay.com/v1/checkout.js` only when a customer clicks pay).
- Postgres features: partial unique indexes, CHECK constraints, a trigger (append-only audit).
- Migration `20261201090000_fastque_pay` (additive: new tables/enums, one column
  `salon_payment_policies.gatewayEnabled DEFAULT false`, two new `CommercePaymentStatus` values).
- `main.ts`: `rawBody: true` (adds `req.rawBody`; JSON parsing unchanged).
