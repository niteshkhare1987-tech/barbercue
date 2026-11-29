# Razorpay account activation — checklist for FastQue's authorised representative

For the person legally authorised to act for **FastQue Digital Technology Private Limited**. Every
step below is done by that person in Razorpay's own website or Dashboard. Engineers must not do
these steps, and must never receive passwords, OTPs or live keys in chat or email.

Facts marked (docs) were checked on razorpay.com/docs on 29 Nov 2026 (see RAZORPAY_NOTES.md).
Anything Razorpay asks for that is not listed here: follow Razorpay's Dashboard, not this list.

## A. Before you start (company side)

- [ ] Decide who the authorised signatory is and that they can receive OTPs on the company phone/email.
- [ ] Have the company's statutory documents ready in the form Razorpay's Dashboard asks for
      (company registration, PAN, GST if registered, bank account in the company's name, signatory ID).
      The exact list is shown by Razorpay during activation — this repository does not record it.
- [ ] Publish the policy pages after legal review (see POLICY_PAGES.md): Terms, Privacy, Cancellation &
      Refund, Shipping & Delivery, Contact. Fill in the missing company details listed there first.
      Live keys need verified website details (docs: API keys page).
- [ ] Confirm the business model you will describe to Razorpay matches what FastQue does: a platform
      collecting payments for salons, home-service providers and product sellers, and for its own plans
      and products, with a commission. Ask Razorpay which products this needs (Payment Gateway, Route).

## B. Create and activate the account

- [ ] Sign up at razorpay.com with a company email the business controls (not an employee's personal one).
- [ ] Turn on two-factor authentication for the owner login.
- [ ] Complete the activation form and KYC in the Dashboard; upload the documents it asks for.
- [ ] Add the website `https://fastque.com` and the app details exactly as published.
- [ ] Wait for Razorpay's approval email. Record the date here: ________
- [ ] Ask Razorpay to enable **Route** (marketplace settlements to salons and providers) and confirm in
      writing whether your account type needs any further approval for it.

## C. Team access (least privilege)

- [ ] Invite finance/ops people with their own logins. Only Owner/Admin roles can see API keys (docs).
- [ ] Do not share the owner login. Remove people who leave.

## D. Test mode first (what this build supports)

- [ ] Switch the Dashboard to **Test Mode** → Account & Settings → API Keys → Generate Key (docs).
      The key secret is shown only once (docs).
- [ ] Give the test key id and secret to the person who manages FastQue's server environment through
      the hosting provider's secret settings — never by chat, email, a ticket or the git repository.
      Variables: `RAZORPAY_MODE=test`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`.
- [ ] Test Mode → Account & Settings → Webhooks → Add New Webhook (docs):
  - URL: `https://<staging API host>/api/v1/pay/webhooks/razorpay`
  - Secret: a new long random value → server variable `RAZORPAY_WEBHOOK_SECRET` (separate from the key secret, docs)
  - Events: `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.created`,
    `refund.processed`, `refund.failed`, `transfer.processed`, `transfer.failed`, `settlement.processed`
  - Razorpay may ask for an OTP when setting up a test-mode webhook; the docs list a fixed test OTP on the webhook validation page.
- [ ] Payment Capture setting: keep **auto-capture** (Dashboard default for Orders API payments, docs).
      Uncaptured payments are auto-refunded by Razorpay after the timeout (docs).
- [ ] Route (test mode): create one test linked account for a demo salon, copy its `acc_…` id, and enter it in
      FastQue Admin → Online Payments → Commission & settlement. Whether Route works in test mode was
      **not** confirmed in the docs read — confirm with Razorpay.
- [ ] Run the staging test plan (PRODUCTION_READINESS.md §Test plan) with test UPI `success@razorpay` /
      `failure@razorpay` (docs) and the test cards on Razorpay's integration page. Note: cancelling a UPI
      payment in test mode counts as success (docs).

## E. Before any live payment (NOT supported by this build)

This build refuses live keys. Going live needs a separate, reviewed code change plus:

- [ ] Written sign-off on commission rates per purpose, refund rules, and who approves refunds.
- [ ] Accountant sign-off on GST treatment of commission, invoices/receipts, and settlement accounting.
- [ ] Legal sign-off on all policy pages and on any RBI/payment-aggregator implications of collecting
      for salons and providers (ask Razorpay and your advisers; not determined here).
- [ ] Generate **live** keys in Live Mode (requires verified website details, docs) and a live webhook
      with a new secret. Never reuse test secrets.
- [ ] Each salon/provider receiving settlements completes Route linked-account KYC with Razorpay.
- [ ] A small, real, internal test transaction and refund, approved in writing by the business.

## F. Ongoing

- [ ] Rotate keys if anyone with access leaves (regenerating deactivates the old key, docs).
- [ ] Watch Razorpay's webhook-failure emails: after 24 hours of failures Razorpay disables the webhook (docs);
      FastQue's reconciliation still recovers payments, but re-enable the webhook in the Dashboard.
- [ ] Review Admin → Online Payments → Reconciliation weekly; investigate every "to check" item.
