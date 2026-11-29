# Razorpay facts verified against razorpay.com/docs (29 Nov 2026)

Paraphrased. "UNVERIFIED" = not found on an official page that was read.

## Orders — https://razorpay.com/docs/api/orders/create/
- POST https://api.razorpay.com/v1/orders, HTTP Basic key_id:key_secret.
- amount (int, paise, required), currency (required), receipt (optional, <=40 chars, unique — duplicate gives 400 "Duplicate request"), notes (<=15 pairs, 256 chars each), partial_payment (bool, default false), first_payment_min_amount (only with partial_payment).
- Response: id, entity, amount, amount_paid, amount_due, currency, receipt, status (created|attempted|paid), attempts, notes, created_at. Many attempts per order, only one can succeed. `paid` stays even after refunds.
- Route transfers via orders: `transfers` array on the order; no partial_payment, INR only — https://razorpay.com/docs/api/payments/route/create-transfers-orders.md

## Standard Checkout — https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/
- Script https://checkout.razorpay.com/v1/checkout.js; `new Razorpay(options).open()`.
- Options: key, amount, currency, name, description, image, order_id, prefill{name,email,contact}, notes, theme{color}, handler, modal{ondismiss,...}, retry, timeout.
- handler gets razorpay_payment_id, razorpay_order_id, razorpay_signature. `rzp.on('payment.failed', fn)` → response.error{code,description,source,step,reason,metadata{order_id,payment_id}}.
- Signature: HMAC-SHA256(key_secret, `<server order_id>|<razorpay_payment_id>`) hex; use OUR stored order id.
- Webhooks recommended for server-side confirmation.

## Webhooks — https://razorpay.com/docs/webhooks/validate-test/ , /best-practices/ , /webhooks/payments.md , /webhooks/refunds.md , /webhooks/route.md
- Header X-Razorpay-Signature = HMAC-SHA256(webhook secret, RAW body) hex. Webhook secret ≠ API key secret.
- Header x-razorpay-event-id: unique per event; use for dedupe. At-least-once delivery; order NOT guaranteed.
- 2xx within 5 s = success; retries with exponential backoff for 24 h, then webhook disabled.
- Envelope: {entity:"event", account_id, event, contains[], payload:{payment:{entity}, refund:{entity}, transfer:{entity}, settlement:{entity}}, created_at}.
- Payment events: payment.authorized, payment.captured, payment.failed, payment.pending (COD), payment.downtime.*. order.paid exists (payload has order + payment; order shape UNVERIFIED).
- A payment.failed can be followed by payment.captured for the same payment (UPI retry). Never treat failed as terminal-over-captured.
- Localhost can't receive webhooks; ngrok.io / webhook.site / requestbin.com are blacklisted. Test-mode webhook setup OTP is documented on validate-test page.
- Refund events: refund.created, refund.processed, refund.failed, refund.speed_changed (payload.refund.entity + payload.payment.entity). Auto-refunds also fire them (payment.captured=false).
- Route events: transfer.processed, transfer.failed, settlement.processed, account.* / product.route.*. transfer.reversed NOT documented.

## Payments — /docs/api/payments/fetch-with-id/ , /capture/ , /payments/payments/capture-settings/
- Statuses: created, authorized, captured, refunded, failed. GET /v1/payments/{id}.
- Capture: POST /v1/payments/{id}/capture {amount, currency}; amount must equal authorized; only authorized can be captured.
- Default = auto-capture (Orders API payments). Uncaptured authorized payments auto-refund after timeout (max 3 days).

## Refunds — /docs/api/refunds/create-normal/ , /docs/api/refunds/normal-refunds-idempotent.md
- POST /v1/payments/{id}/refund {amount?, speed, notes, receipt}; no amount = full. Multiple partials until fully refunded. Payment must be captured. Normal refunds fail after 6 months.
- Statuses pending | processed | failed.
- Idempotency header X-Refund-Idempotency (>=10 chars [A-Za-z0-9_-]); same key+different body → 409.
- speed: create-normal page says "normal"; idempotent page says normal|optimum (conflict — use "normal").

## Route — /docs/api/payments/route/create-transfers-payments.md , reverse-a-transfer.md , create-linked-account.md
- POST /v1/payments/{id}/transfers {transfers:[{account:"acc_…", amount (>=100), currency:"INR", notes, linked_account_notes, on_hold, on_hold_until}]}.
- Transfer status: created|pending|processed|failed|reversed|partially_reversed; settlement_status pending|on_hold|settled.
- Reversal POST /v1/transfers/{id}/reversals {amount?, notes}.
- Linked account POST /v2/accounts type "route" (email, phone, legal_business_name, business_type, profile...). Test-mode availability UNVERIFIED.

## Settlements — /docs/api/settlements/fetch-recon/
- GET /v1/settlements, /v1/settlements/{id}; recon GET /v1/settlements/recon/combined?year&month[&day&count&skip]. Items: entity_id, type (payment|refund|transfer|adjustment), amount, fee, tax, settled, settlement_id, settlement_utr, order_id, payment_id.

## Test mode
- Test mode moves no real money (api-keys page). Keys generated per mode in Dashboard → Account & Settings → API Keys (Owner/Admin). Secret shown once.
- Test UPI: success@razorpay / failure@razorpay (https://razorpay.com/docs/payments/payments/test-upi-details.md). Cancelling UPI in test mode = success.
- Test cards listed on the integration-steps page.
- Key id prefixes rzp_test_/rzp_live_: UNVERIFIED in docs read. Code uses it only as an extra guard, not as the only one.

## Errors / rate limits — /docs/api/understand/
- Body {error:{code,description,source,step,reason,metadata,field}}. Expect 429/5xx; backoff with jitter.
