// Enums mirrored from DATABASE.md / STATE_MACHINES.md. This package holds shapes only — no I/O,
// no framework imports — so it can be consumed unmodified by NestJS, Next.js, and Expo alike.
//
// Deliberately `as const` objects + derived union types, NOT TypeScript `enum`s. Prisma generates
// its own enums as string-literal unions (e.g. `type Role = "CUSTOMER" | "SALON_STAFF" | ...`),
// which are NOT structurally assignable to a real TS `enum` even with identical values — TS
// enums are nominal. Using the same union-type shape here means a value read from Prisma
// (`user.roles[0].role`) is directly assignable to this package's `Role` with no cast anywhere
// in the codebase, while `Role.CUSTOMER` etc. still works exactly like an enum at every call site.

export const Role = {
  CUSTOMER: 'CUSTOMER',
  SALON_STAFF: 'SALON_STAFF',
  SALON_OWNER: 'SALON_OWNER',
  FIELD_EXECUTIVE: 'FIELD_EXECUTIVE',
  PLATFORM_ADMIN: 'PLATFORM_ADMIN',
  CO_FOUNDER: 'CO_FOUNDER',
  HR_ADMIN: 'HR_ADMIN',
  SALES_ADMIN: 'SALES_ADMIN',
  PLATFORM_VIEWER: 'PLATFORM_VIEWER',
  WORK_REVIEWER: 'WORK_REVIEWER',
} as const;
export type Role = (typeof Role)[keyof typeof Role];

// Auth security fix (session-audience scoping) — which login SURFACE a session was authenticated
// through, never inferred from which Role rows a User happens to hold. Mirrors the backend's own
// Prisma `SessionAudience` enum (apps/backend/prisma/schema.prisma); kept as an independent
// declaration here the same way `Role` above is, since packages/shared has no Prisma dependency.
// A session's audience caps which roles that session's token may ever carry — see
// TokenService.issueTokenPair/rotateRefreshToken, the only places that decide this.
export const SessionAudience = {
  CUSTOMER: 'CUSTOMER',
  STAFF: 'STAFF',
  EMPLOYEE: 'EMPLOYEE',
  ADMIN: 'ADMIN',
} as const;
export type SessionAudience = (typeof SessionAudience)[keyof typeof SessionAudience];

export const UserStatus = {
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
} as const;
export type UserStatus = (typeof UserStatus)[keyof typeof UserStatus];

/**
 * A non-customer account deletion is a request, not an immediate destructive operation. The
 * resolution is derived from the account's current server-side roles and relationships.
 */
export const AccountDeletionRequestStatus = {
  REQUESTED: 'REQUESTED',
  CANCELLED: 'CANCELLED',
} as const;
export type AccountDeletionRequestStatus =
  (typeof AccountDeletionRequestStatus)[keyof typeof AccountDeletionRequestStatus];

export const AccountDeletionResolution = {
  CUSTOMER_DIRECT_DELETE: 'CUSTOMER_DIRECT_DELETE',
  EMPLOYMENT_RESOLUTION_REQUIRED: 'EMPLOYMENT_RESOLUTION_REQUIRED',
  OWNER_TRANSFER_REQUIRED: 'OWNER_TRANSFER_REQUIRED',
  ADMIN_GOVERNANCE_REVIEW_REQUIRED: 'ADMIN_GOVERNANCE_REVIEW_REQUIRED',
  MIXED_ROLE_RESOLUTION_REQUIRED: 'MIXED_ROLE_RESOLUTION_REQUIRED',
  ACCOUNT_ROLE_REVIEW_REQUIRED: 'ACCOUNT_ROLE_REVIEW_REQUIRED',
} as const;
export type AccountDeletionResolution =
  (typeof AccountDeletionResolution)[keyof typeof AccountDeletionResolution];

// Phase 14 (Localization & Voice Operations). Deliberately tiny — every entry is a language the
// platform actually has real translated voice-announcement/UI strings for (see
// packages/shared/src/i18n). Adding a language means adding both an enum value here AND a
// complete VoiceAnnouncements implementation in i18n/index.ts — never a code without strings.
export const Language = {
  EN: 'EN',
  HI: 'HI',
} as const;
export type Language = (typeof Language)[keyof typeof Language];

export const OtpPurpose = {
  LOGIN: 'LOGIN',
  SIGNUP: 'SIGNUP',
  OWNER_LOGIN: 'OWNER_LOGIN',
  PHONE_LINK: 'PHONE_LINK',
} as const;
export type OtpPurpose = (typeof OtpPurpose)[keyof typeof OtpPurpose];

// Customer auth is provider-based (AuthIdentity, one row per linked account). GOOGLE and APPLE
// are live social providers; WHATSAPP remains reserved for a future OtpSender-style implementation.
// Phone OTP itself stays on User.phone directly, unchanged — only additional linked identities
// go through AuthIdentity.
export const AuthProvider = {
  GOOGLE: 'GOOGLE',
  APPLE: 'APPLE',
  WHATSAPP: 'WHATSAPP',
} as const;
export type AuthProvider = (typeof AuthProvider)[keyof typeof AuthProvider];

export const SalonStatus = {
  PENDING: 'PENDING',
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
} as const;
export type SalonStatus = (typeof SalonStatus)[keyof typeof SalonStatus];

export const SalonLocationSource = {
  GPS: 'GPS',
  MAP_PIN: 'MAP_PIN',
  MANUAL: 'MANUAL',
} as const;
export type SalonLocationSource = (typeof SalonLocationSource)[keyof typeof SalonLocationSource];

export const SalonLocationProposalStatus = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  SUPERSEDED: 'SUPERSEDED',
} as const;
export type SalonLocationProposalStatus = (typeof SalonLocationProposalStatus)[keyof typeof SalonLocationProposalStatus];

export const SalonType = {
  GENTS: 'GENTS',
  LADIES: 'LADIES',
  UNISEX: 'UNISEX',
} as const;
export type SalonType = (typeof SalonType)[keyof typeof SalonType];

export const SalonStaffRole = {
  OWNER: 'OWNER',
  MANAGER: 'MANAGER',
  BARBER: 'BARBER',
} as const;
export type SalonStaffRole = (typeof SalonStaffRole)[keyof typeof SalonStaffRole];

export const StaffMemberStatus = {
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
} as const;
export type StaffMemberStatus = (typeof StaffMemberStatus)[keyof typeof StaffMemberStatus];

// FastQue internal field CRM — kept separate from salon/customer CRM concepts. These values
// describe the employee sales/onboarding pipeline only.
export const CrmLeadStatus = {
  NEW: 'NEW',
  CONTACTED: 'CONTACTED',
  INTERESTED: 'INTERESTED',
  DEMO_SCHEDULED: 'DEMO_SCHEDULED',
  FOLLOW_UP: 'FOLLOW_UP',
  ONBOARDED: 'ONBOARDED',
  LOST: 'LOST',
  // CRM 2.0 (labels and groups in crm.ts)
  ASSIGNED: 'ASSIGNED',
  CALL_PENDING: 'CALL_PENDING',
  CONTACT_ATTEMPTED: 'CONTACT_ATTEMPTED',
  NO_ANSWER: 'NO_ANSWER',
  CALLBACK_REQUESTED: 'CALLBACK_REQUESTED',
  MEETING_COMPLETED: 'MEETING_COMPLETED',
  ONBOARDING_STARTED: 'ONBOARDING_STARTED',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  DUPLICATE: 'DUPLICATE',
  INVALID_CONTACT: 'INVALID_CONTACT',
} as const;
export type CrmLeadStatus = (typeof CrmLeadStatus)[keyof typeof CrmLeadStatus];

export const CrmLeadSource = {
  FIELD_VISIT: 'FIELD_VISIT',
  REFERRAL: 'REFERRAL',
  COLD_CALL: 'COLD_CALL',
  WHATSAPP: 'WHATSAPP',
  SOCIAL_MEDIA: 'SOCIAL_MEDIA',
  INBOUND: 'INBOUND',
  OTHER: 'OTHER',
} as const;
export type CrmLeadSource = (typeof CrmLeadSource)[keyof typeof CrmLeadSource];

export const CrmVisitOutcome = {
  CONTACTED: 'CONTACTED',
  INTERESTED: 'INTERESTED',
  DEMO_COMPLETED: 'DEMO_COMPLETED',
  FOLLOW_UP_REQUIRED: 'FOLLOW_UP_REQUIRED',
  NOT_INTERESTED: 'NOT_INTERESTED',
  ONBOARDING_ASSISTED: 'ONBOARDING_ASSISTED',
  OTHER: 'OTHER',
} as const;
export type CrmVisitOutcome = (typeof CrmVisitOutcome)[keyof typeof CrmVisitOutcome];

export const CrmFollowUpChannel = {
  CALL: 'CALL',
  WHATSAPP: 'WHATSAPP',
  VISIT: 'VISIT',
  EMAIL: 'EMAIL',
  OTHER: 'OTHER',
} as const;
export type CrmFollowUpChannel = (typeof CrmFollowUpChannel)[keyof typeof CrmFollowUpChannel];

export const CrmFollowUpStatus = {
  OPEN: 'OPEN',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
} as const;
export type CrmFollowUpStatus = (typeof CrmFollowUpStatus)[keyof typeof CrmFollowUpStatus];

export const CrmErrorCode = {
  LEAD_NOT_FOUND: 'LEAD_NOT_FOUND',
  VISIT_NOT_FOUND: 'VISIT_NOT_FOUND',
  FOLLOW_UP_NOT_FOUND: 'FOLLOW_UP_NOT_FOUND',
  SALON_NOT_FOUND: 'SALON_NOT_FOUND',
  SALON_ALREADY_ATTRIBUTED: 'SALON_ALREADY_ATTRIBUTED',
  INVALID_LEAD_TRANSITION: 'INVALID_LEAD_TRANSITION',
  ADMIN_CURSOR_INVALID: 'ADMIN_CURSOR_INVALID',
  ADMIN_CURSOR_UNAVAILABLE: 'ADMIN_CURSOR_UNAVAILABLE',
  ADMIN_DATE_RANGE_TOO_LARGE: 'ADMIN_DATE_RANGE_TOO_LARGE',
} as const;
export type CrmErrorCode = (typeof CrmErrorCode)[keyof typeof CrmErrorCode];

export const ChairStatus = {
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
  MAINTENANCE: 'MAINTENANCE',
} as const;
export type ChairStatus = (typeof ChairStatus)[keyof typeof ChairStatus];

export const PhotoType = {
  COVER: 'COVER',
  GALLERY: 'GALLERY',
} as const;
export type PhotoType = (typeof PhotoType)[keyof typeof PhotoType];

export const PrepaymentRequirement = {
  NONE: 'NONE',
  OPTIONAL: 'OPTIONAL',
  PARTIAL: 'PARTIAL',
  FULL: 'FULL',
} as const;
export type PrepaymentRequirement = (typeof PrepaymentRequirement)[keyof typeof PrepaymentRequirement];

// FastQue Credits / Wallet V1 — see schema.prisma's CreditTransactionType doc comment for what
// each value means and why this is a separate concept from LedgerReason/LedgerStatus above. There
// is deliberately no EARNED value: completing a service never automatically grants credit in this
// product — see PROMO_GRANT.
export const CreditTransactionType = {
  PROMO_GRANT: 'PROMO_GRANT',
  REDEEMED: 'REDEEMED',
  RESTORED: 'RESTORED',
  MANUAL_ADJUSTMENT: 'MANUAL_ADJUSTMENT',
} as const;
export type CreditTransactionType = (typeof CreditTransactionType)[keyof typeof CreditTransactionType];

// FastQue Credits / Wallet V1 — see schema.prisma's CreditFundingSource doc comment. Only
// FASTQUE_FUNDED is ever actually produced by any code in this phase.
export const CreditFundingSource = {
  FASTQUE_FUNDED: 'FASTQUE_FUNDED',
  SHOP_FUNDED: 'SHOP_FUNDED',
} as const;
export type CreditFundingSource = (typeof CreditFundingSource)[keyof typeof CreditFundingSource];

// FastQue Credits / Wallet V1 — see schema.prisma's PlatformShopSubsidyEntry doc comment.
export const SubsidyLedgerStatus = {
  OUTSTANDING: 'OUTSTANDING',
  SETTLED: 'SETTLED',
  VOIDED: 'VOIDED',
} as const;
export type SubsidyLedgerStatus = (typeof SubsidyLedgerStatus)[keyof typeof SubsidyLedgerStatus];

export const BookingStatus = {
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  CONFIRMED: 'CONFIRMED',
  CANCELLED: 'CANCELLED',
  COMPLETED: 'COMPLETED',
  NO_SHOW: 'NO_SHOW',
  EXPIRED: 'EXPIRED',
} as const;
export type BookingStatus = (typeof BookingStatus)[keyof typeof BookingStatus];

export const BookingSource = {
  APP: 'APP',
  WEB: 'WEB',
  WALK_IN: 'WALK_IN',
  // Owner-operations mission: an appointment a shop operator created for someone without a
  // FastQue account (user-facing label: "In-shop appointment").
  IN_SHOP: 'IN_SHOP',
} as const;
export type BookingSource = (typeof BookingSource)[keyof typeof BookingSource];

/**
 * Owner-reporting attribution projection. The persisted BookingSource enum remains unchanged;
 * social/chat values are derived only from a server-issued, salon-scoped campaign token.
 */
export const BookingAttributionSource = {
  FASTQUE_WEB: 'FASTQUE_WEB',
  FASTQUE_APP: 'FASTQUE_APP',
  WALK_IN: 'WALK_IN',
  IN_SHOP: 'IN_SHOP',
  FACEBOOK: 'FACEBOOK',
  INSTAGRAM: 'INSTAGRAM',
  CHATGPT: 'CHATGPT',
  OTHER: 'OTHER',
  UNKNOWN: 'UNKNOWN',
} as const;
export type BookingAttributionSource = (typeof BookingAttributionSource)[keyof typeof BookingAttributionSource];

export const BOOKING_ATTRIBUTION_SOURCES = Object.values(BookingAttributionSource) as BookingAttributionSource[];

export const QueueEntrySource = {
  WALK_IN: 'WALK_IN',
  APPOINTMENT: 'APPOINTMENT',
} as const;
export type QueueEntrySource = (typeof QueueEntrySource)[keyof typeof QueueEntrySource];

export const QueueEntryStatus = {
  WAITING: 'WAITING',
  CALLED: 'CALLED',
  IN_SERVICE: 'IN_SERVICE',
  COMPLETED: 'COMPLETED',
  NO_SHOW: 'NO_SHOW',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
} as const;
export type QueueEntryStatus = (typeof QueueEntryStatus)[keyof typeof QueueEntryStatus];

export const ServiceSessionStatus = {
  ACTIVE: 'ACTIVE',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
} as const;
export type ServiceSessionStatus = (typeof ServiceSessionStatus)[keyof typeof ServiceSessionStatus];

export const ChargeType = {
  FLAT: 'FLAT',
  PERCENTAGE: 'PERCENTAGE',
} as const;
export type ChargeType = (typeof ChargeType)[keyof typeof ChargeType];

export const PaymentType = {
  BOOKING_PAYMENT: 'BOOKING_PAYMENT',
  CANCELLATION_CHARGE: 'CANCELLATION_CHARGE',
} as const;
export type PaymentType = (typeof PaymentType)[keyof typeof PaymentType];

export const PaymentProvider = {
  RAZORPAY: 'RAZORPAY',
} as const;
export type PaymentProvider = (typeof PaymentProvider)[keyof typeof PaymentProvider];

export const PaymentStatus = {
  CREATED: 'CREATED',
  PENDING: 'PENDING',
  SUCCESS: 'SUCCESS',
  FAILED: 'FAILED',
  EXPIRED: 'EXPIRED',
  REFUNDED: 'REFUNDED',
  PARTIALLY_REFUNDED: 'PARTIALLY_REFUNDED',
} as const;
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

export const RefundStatus = {
  INITIATED: 'INITIATED',
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
} as const;
export type RefundStatus = (typeof RefundStatus)[keyof typeof RefundStatus];

export const LedgerReason = {
  CANCELLATION_CHARGE: 'CANCELLATION_CHARGE',
  NO_SHOW_CHARGE: 'NO_SHOW_CHARGE',
} as const;
export type LedgerReason = (typeof LedgerReason)[keyof typeof LedgerReason];

export const LedgerStatus = {
  OUTSTANDING: 'OUTSTANDING',
  SETTLED: 'SETTLED',
  WAIVED: 'WAIVED',
} as const;
export type LedgerStatus = (typeof LedgerStatus)[keyof typeof LedgerStatus];

// Customer-facing Premium subscription (Basic/Pro/Max, AI credits) — distinct from the existing
// SubscriptionStatus enum above, which is salon (B2B) billing, inert in V1. Deliberately no
// TRIALING/PAST_DUE/PILOT here: a customer's Premium subscription is only ever ACTIVE, EXPIRED
// (lazily computed — periodEnd has passed), or CANCELLED (superseded by a newer activation).
export const CustomerSubscriptionStatus = {
  ACTIVE: 'ACTIVE',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
} as const;
export type CustomerSubscriptionStatus = (typeof CustomerSubscriptionStatus)[keyof typeof CustomerSubscriptionStatus];

// Every balance-affecting event on a CustomerSubscription's AI credits — see AiCreditTransaction
// in schema.prisma and AiCreditService, the only writer of this table.
export const AiCreditTransactionType = {
  ALLOCATION: 'ALLOCATION',
  RESERVATION: 'RESERVATION',
  CONSUMPTION: 'CONSUMPTION',
  RELEASE: 'RELEASE',
  MANUAL_ADJUSTMENT: 'MANUAL_ADJUSTMENT',
} as const;
export type AiCreditTransactionType = (typeof AiCreditTransactionType)[keyof typeof AiCreditTransactionType];

export const SubscriptionStatus = {
  PILOT: 'PILOT',
  TRIALING: 'TRIALING',
  ACTIVE: 'ACTIVE',
  PAST_DUE: 'PAST_DUE',
  EXPIRED: 'EXPIRED',
} as const;
export type SubscriptionStatus = (typeof SubscriptionStatus)[keyof typeof SubscriptionStatus];

export const NotificationChannel = {
  SMS: 'SMS',
  PUSH: 'PUSH',
  EMAIL: 'EMAIL',
  // Phase 11 (Notification Center) — see the Prisma schema's own doc comment on this value.
  IN_APP: 'IN_APP',
  // Phase 13 (Communication Preferences) — architecture-only, see the Prisma schema's doc comment.
  WHATSAPP: 'WHATSAPP',
} as const;
export type NotificationChannel = (typeof NotificationChannel)[keyof typeof NotificationChannel];

export const NotificationStatus = {
  PENDING: 'PENDING',
  SENT: 'SENT',
  FAILED: 'FAILED',
} as const;
export type NotificationStatus = (typeof NotificationStatus)[keyof typeof NotificationStatus];

// Phase 13 (Communication Preferences) — see NotificationPreference's own schema.prisma doc
// comment for what "no row" (the default) means for each category.
export const NotificationCategory = {
  BOOKING_UPDATES: 'BOOKING_UPDATES',
  QUEUE_UPDATES: 'QUEUE_UPDATES',
  REMINDERS: 'REMINDERS',
  PROMOTIONAL: 'PROMOTIONAL',
} as const;
export type NotificationCategory = (typeof NotificationCategory)[keyof typeof NotificationCategory];

// Stable machine-readable error codes for authentication — API.md's convention: clients branch on
// `error.code`, never on `error.message`. Shared so backend and every client agree on the exact
// strings.
// Stable machine-readable error codes for the booking flow — same convention as AuthErrorCode.
export const BookingErrorCode = {
  BOOKINGS_PAUSED: 'BOOKINGS_PAUSED',
  SALON_NOT_FOUND: 'SALON_NOT_FOUND',
  SERVICE_NOT_FOUND: 'SERVICE_NOT_FOUND',
  STAFF_NOT_FOUND: 'STAFF_NOT_FOUND',
  STAFF_NOT_QUALIFIED: 'STAFF_NOT_QUALIFIED',
  SALON_TIMEZONE_REQUIRED: 'SALON_TIMEZONE_REQUIRED',
  BOOKING_NOT_FOUND: 'BOOKING_NOT_FOUND',
  SLOT_IN_PAST: 'SLOT_IN_PAST',
  OUTSIDE_OPERATING_HOURS: 'OUTSIDE_OPERATING_HOURS',
  SLOT_FULL: 'SLOT_FULL',
  // A specific customer-selected barber (Booking.preferredStaffId) already has a conflicting
  // booking at this time — distinct from SLOT_FULL, which is about salon-wide pool capacity.
  // Pool capacity can have room while this one named barber is still unavailable, and vice versa.
  STAFF_SLOT_UNAVAILABLE: 'STAFF_SLOT_UNAVAILABLE',
  // The customer already holds another active booking (any salon) whose time overlaps this one.
  CUSTOMER_BOOKING_OVERLAP: 'CUSTOMER_BOOKING_OVERLAP',
  // The customer already holds MAX_BOOKINGS_PER_SALON_PER_DAY active bookings at this salon that day.
  CUSTOMER_DAILY_BOOKING_LIMIT: 'CUSTOMER_DAILY_BOOKING_LIMIT',
  OUTSTANDING_BALANCE: 'OUTSTANDING_BALANCE',
  BOOKING_NOT_CANCELLABLE: 'BOOKING_NOT_CANCELLABLE',
  BOOKING_NOT_RESCHEDULABLE: 'BOOKING_NOT_RESCHEDULABLE',
  CANCELLATION_POLICY_MISSING: 'CANCELLATION_POLICY_MISSING',
  IDEMPOTENCY_KEY_REQUIRED: 'IDEMPOTENCY_KEY_REQUIRED',
  IDEMPOTENCY_KEY_REUSED: 'IDEMPOTENCY_KEY_REUSED',
  REQUEST_IN_PROGRESS: 'REQUEST_IN_PROGRESS',
  // Owner booking dashboard: an unrecognized `filter` query value was supplied.
  INVALID_FILTER: 'INVALID_FILTER',
  // Customer CRM history paging cannot safely issue or validate its signed cursor without the
  // application access-token signing secret.
  CUSTOMER_HISTORY_CURSOR_UNAVAILABLE: 'CUSTOMER_HISTORY_CURSOR_UNAVAILABLE',
  // Customer CRM directory/service pagination fails closed if the cursor signing key is unavailable.
  CUSTOMER_DIRECTORY_CURSOR_UNAVAILABLE: 'CUSTOMER_DIRECTORY_CURSOR_UNAVAILABLE',
  // Customer dues + cancellation policy mission — owner ledger waive/restore mutations.
  LEDGER_ENTRY_NOT_FOUND: 'LEDGER_ENTRY_NOT_FOUND',
  // Attempted to waive a ledger entry that isn't an OUTSTANDING NO_SHOW_CHARGE, or whose customer
  // no longer qualifies for the New Customer Grace waiver (3+ COMPLETED bookings at this salon).
  LEDGER_ENTRY_NOT_WAIVABLE: 'LEDGER_ENTRY_NOT_WAIVABLE',
  // Attempted to restore a ledger entry that isn't currently WAIVED.
  LEDGER_ENTRY_NOT_RESTORABLE: 'LEDGER_ENTRY_NOT_RESTORABLE',
  // FastQue Credits / Wallet V1: an ONLINE (APP/WEB-sourced) booking was attempted at a salon with
  // no payment QR configured (SalonPaymentPolicy.paymentQrImageUrl is null). Enforced server-side
  // in BookingsService.create, never left to client-side validation alone. WALK_IN bookings never
  // trigger this — a walk-in pays the shop in person, no QR needed.
  PAYMENT_QR_REQUIRED: 'PAYMENT_QR_REQUIRED',
  // Multi-service booking core mission — the same service id was submitted more than once in a
  // single serviceIds[] selection. Distinct from SERVICE_NOT_FOUND (a missing/foreign/inactive id):
  // this selection is well-formed data pointing at real services, just an invalid combination.
  DUPLICATE_SERVICE_SELECTION: 'DUPLICATE_SERVICE_SELECTION',
  // P0 arrival-alert mission — BookingNoShowService.markNoShow's manual/operator gate: the booking
  // isn't CONFIRMED, already has a QueueEntry (arrived), or the salon's arrival grace hasn't
  // elapsed yet. Replaces the removed automatic sweep's silent skip with an explicit, actionable
  // rejection for the operator who tried to act too early/on the wrong booking.
  NO_SHOW_NOT_ELIGIBLE: 'NO_SHOW_NOT_ELIGIBLE',
  // P0 arrival-alert mission — BookingNoShowService.correctToCompleted's gate: only a currently
  // NO_SHOW booking can be corrected this way.
  BOOKING_NOT_NO_SHOW: 'BOOKING_NOT_NO_SHOW',
} as const;
export type BookingErrorCode = (typeof BookingErrorCode)[keyof typeof BookingErrorCode];

// Stable machine-readable error codes for the queue/check-in engine — same convention as
// BookingErrorCode/AuthErrorCode. Reuses BookingErrorCode.{STAFF_NOT_FOUND,STAFF_NOT_QUALIFIED,
// BOOKING_NOT_FOUND} rather than duplicating them.
export const QueueErrorCode = {
  CHAIR_NOT_FOUND: 'CHAIR_NOT_FOUND',
  CHAIR_INACTIVE: 'CHAIR_INACTIVE',
  CHAIR_ALREADY_OCCUPIED: 'CHAIR_ALREADY_OCCUPIED',
  STAFF_ALREADY_OCCUPIED: 'STAFF_ALREADY_OCCUPIED',
  SALON_ACCESS_DENIED: 'SALON_ACCESS_DENIED',
  QUEUE_ENTRY_NOT_FOUND: 'QUEUE_ENTRY_NOT_FOUND',
  SERVICE_SESSION_NOT_FOUND: 'SERVICE_SESSION_NOT_FOUND',
  INVALID_QUEUE_TRANSITION: 'INVALID_QUEUE_TRANSITION',
  ALREADY_CHECKED_IN: 'ALREADY_CHECKED_IN',
  ALREADY_IN_QUEUE: 'ALREADY_IN_QUEUE',
  CHECK_IN_TOO_EARLY: 'CHECK_IN_TOO_EARLY',
  NOT_YOUR_STAFF_PROFILE: 'NOT_YOUR_STAFF_PROFILE',
  SERVICE_REQUIRED: 'SERVICE_REQUIRED',
  // Live Queue join: no phone could be resolved (neither supplied with the join nor on the account),
  // so the entry would be uncontactable. The client must collect a mobile number and retry.
  CONTACT_PHONE_REQUIRED: 'CONTACT_PHONE_REQUIRED',
  // Booking/queue resource-reservation mission — assign()/reassign() target staff member has an
  // overlapping appointment Booking reservation (CONFIRMED/PENDING_PAYMENT, or COMPLETED still
  // within its booked slotEnd) for the candidate service interval. Distinct from
  // STAFF_ALREADY_OCCUPIED (an ACTIVE ServiceSession right now): this is a booked-but-not-yet-
  // started (or already-finished-but-still-reserved) future/current appointment window.
  STAFF_RESERVED_FOR_APPOINTMENT: 'STAFF_RESERVED_FOR_APPOINTMENT',
  // assign()'s normal path on an APPOINTMENT-sourced queue entry must go to the customer's own
  // Booking.preferredStaffId when one is set — a customer who explicitly chose a barber must never
  // silently receive a different one through the same control a walk-in uses. An explicit
  // reassignment/override workflow is a deliberate follow-up (see PR description), not implemented
  // here; normal assignment to any other staff member is rejected outright.
  APPOINTMENT_STAFF_LOCKED: 'APPOINTMENT_STAFF_LOCKED',
  // Live-visit add-on mission (17 Nov 2026). QUEUE_CLOSED: the shop is outside today's opening hours
  // (or closed today) so a Live Queue join is refused. QUEUE_CLOSING: the shop is open, but the
  // current queue plus this service cannot finish before today's closing time.
  QUEUE_CLOSED: 'QUEUE_CLOSED',
  QUEUE_CLOSING: 'QUEUE_CLOSING',
  // An add-on can only be added to a visit that is still waiting, assigned or in service.
  ADD_ON_NOT_ALLOWED: 'ADD_ON_NOT_ALLOWED',
  // The add-on service is already part of this visit (as its main service or as an add-on).
  ADD_ON_DUPLICATE: 'ADD_ON_DUPLICATE',
  // A visit can carry at most MAX_QUEUE_ADD_ONS add-ons.
  ADD_ON_LIMIT: 'ADD_ON_LIMIT',
} as const;
export type QueueErrorCode = (typeof QueueErrorCode)[keyof typeof QueueErrorCode];

export const AuthErrorCode = {
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  ACCOUNT_SUSPENDED: 'ACCOUNT_SUSPENDED',
  OTP_INVALID: 'OTP_INVALID',
  OTP_EXPIRED: 'OTP_EXPIRED',
  OTP_MAX_ATTEMPTS: 'OTP_MAX_ATTEMPTS',
  OTP_RATE_LIMITED: 'OTP_RATE_LIMITED',
  // The generated/hashed/stored OTP is fine — only SMS delivery via the configured OtpSender
  // (e.g. TwoFactorOtpSender in production) failed. Distinct from OTP_INVALID/OTP_EXPIRED, which
  // are about what the user typed, not whether the code ever reached them.
  OTP_DELIVERY_FAILED: 'OTP_DELIVERY_FAILED',
  PHONE_ALREADY_LINKED: 'PHONE_ALREADY_LINKED',
  // Google ID token failed verification (expired, malformed, wrong audience, or the provider's
  // own email_verified claim was false) — never distinguishes *which* check failed to the client.
  GOOGLE_TOKEN_INVALID: 'GOOGLE_TOKEN_INVALID',
  // POST auth/staff/google: the ID token verified fine, but no existing SALON_OWNER/SALON_STAFF
  // account is linked to (or matches the verified email of) this Google account. Deliberately
  // distinct from GOOGLE_TOKEN_INVALID — the token itself was genuine, the account just isn't
  // authorized for this login path. Never distinguishes "no such account" from "account exists
  // but isn't staff/owner" to the client, for the same reason INVALID_CREDENTIALS doesn't reveal
  // which part of email+password was wrong.
  GOOGLE_ACCOUNT_NOT_STAFF: 'GOOGLE_ACCOUNT_NOT_STAFF',
  GOOGLE_ACCOUNT_NOT_ADMIN: 'GOOGLE_ACCOUNT_NOT_ADMIN',
  APPLE_TOKEN_INVALID: 'APPLE_TOKEN_INVALID',
  APPLE_PROVIDER_UNAVAILABLE: 'APPLE_PROVIDER_UNAVAILABLE',
  APPLE_ACCOUNT_NOT_STAFF: 'APPLE_ACCOUNT_NOT_STAFF',
  TOTP_REQUIRED: 'TOTP_REQUIRED',
  TOTP_INVALID: 'TOTP_INVALID',
  TOTP_SETUP_REQUIRED: 'TOTP_SETUP_REQUIRED',
  REFRESH_TOKEN_INVALID: 'REFRESH_TOKEN_INVALID',
  REFRESH_TOKEN_EXPIRED: 'REFRESH_TOKEN_EXPIRED',
  // Too many failed password attempts for this email / employee code in a short window. Returned
  // for unknown identifiers too, so it never reveals whether an account exists.
  ACCOUNT_TEMPORARILY_LOCKED: 'ACCOUNT_TEMPORARILY_LOCKED',
  RESET_TOKEN_INVALID: 'RESET_TOKEN_INVALID',
  RESET_TOKEN_EXPIRED: 'RESET_TOKEN_EXPIRED',
  PASSWORD_ALREADY_CONFIGURED: 'PASSWORD_ALREADY_CONFIGURED',
  EMAIL_DELIVERY_UNAVAILABLE: 'EMAIL_DELIVERY_UNAVAILABLE',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN_ROLE: 'FORBIDDEN_ROLE',
  ACCOUNT_DELETION_CUSTOMER_FLOW_REQUIRED: 'ACCOUNT_DELETION_CUSTOMER_FLOW_REQUIRED',
} as const;
export type AuthErrorCode = (typeof AuthErrorCode)[keyof typeof AuthErrorCode];

// Stable machine-readable error codes for the AI Style Advisor (major-upgrade phase) — same
// convention as AuthErrorCode/BookingErrorCode.
// Admin AI Video Studio (admin/video-studio). Never a fake or placeholder video.
export const VideoStudioErrorCode = {
  // VIDEO_STUDIO_ENABLED is not "true", or GEMINI_API_KEY is unset.
  NOT_CONFIGURED: 'VIDEO_STUDIO_NOT_CONFIGURED',
  // The prompt names a real person, a celebrity, a minor, or other content the studio refuses.
  PROMPT_REJECTED: 'VIDEO_STUDIO_PROMPT_REJECTED',
  // The estimate the admin confirmed doesn't match the server's estimate (prices or settings changed).
  ESTIMATE_MISMATCH: 'VIDEO_STUDIO_ESTIMATE_MISMATCH',
  DAILY_CAP_REACHED: 'VIDEO_STUDIO_DAILY_CAP_REACHED',
  MONTHLY_CAP_REACHED: 'VIDEO_STUDIO_MONTHLY_CAP_REACHED',
  // Too many jobs are already queued or running.
  BUSY: 'VIDEO_STUDIO_BUSY',
  JOB_NOT_FOUND: 'VIDEO_STUDIO_JOB_NOT_FOUND',
  VIDEO_NOT_READY: 'VIDEO_STUDIO_VIDEO_NOT_READY',
  PUBLISH_FAILED: 'VIDEO_STUDIO_PUBLISH_FAILED',
} as const;
export type VideoStudioErrorCode = (typeof VideoStudioErrorCode)[keyof typeof VideoStudioErrorCode];

export const StyleAdvisorErrorCode = {
  // No AiImageProvider is configured (GEMINI_API_KEY unset) — see UnconfiguredAiImageProvider.
  // Never a fake result.
  AI_PROVIDER_NOT_CONFIGURED: 'AI_PROVIDER_NOT_CONFIGURED',
  IMAGE_REQUIRED: 'IMAGE_REQUIRED',
  INVALID_IMAGE: 'INVALID_IMAGE',
  // A real provider is configured but the generation call itself failed (provider auth error,
  // malformed/empty response, network/timeout) — distinct from "not configured at all".
  AI_GENERATION_FAILED: 'AI_GENERATION_FAILED',
  // The provider's own rate limit was hit — distinct from a generic failure since it's expected
  // to be transient (try again shortly), not a persistent error.
  AI_RATE_LIMITED: 'AI_RATE_LIMITED',
  // Premium phase: caller has no active CustomerSubscription at all. Distinct from
  // AI_CREDITS_EXHAUSTED (has Premium, but zero credits left) so the client can show the right
  // upsell ("go Premium" vs. "you're out of credits this period").
  PREMIUM_REQUIRED: 'PREMIUM_REQUIRED',
  AI_CREDITS_EXHAUSTED: 'AI_CREDITS_EXHAUSTED',
} as const;
export type StyleAdvisorErrorCode = (typeof StyleAdvisorErrorCode)[keyof typeof StyleAdvisorErrorCode];

// Owner-generated salon description drafts remain unavailable until an approved provider is wired.
export const SalonDescriptionErrorCode = {
  PROVIDER_NOT_CONFIGURED: 'SALON_DESCRIPTION_PROVIDER_NOT_CONFIGURED',
  PROVIDER_TIMEOUT: 'SALON_DESCRIPTION_PROVIDER_TIMEOUT',
  GENERATION_FAILED: 'SALON_DESCRIPTION_GENERATION_FAILED',
  INVALID_PROVIDER_RESPONSE: 'SALON_DESCRIPTION_INVALID_PROVIDER_RESPONSE',
  INPUT_TOO_LARGE: 'SALON_DESCRIPTION_INPUT_TOO_LARGE',
} as const;
export type SalonDescriptionErrorCode = (typeof SalonDescriptionErrorCode)[keyof typeof SalonDescriptionErrorCode];

// Stable machine-readable error codes for the Premium plans/subscription module — same convention
// as StyleAdvisorErrorCode.
// Stable machine-readable error codes for owner-side salon setup (Phase 11) — services, chairs,
// staff roster, and salon activation. Reuses QueueErrorCode.SALON_ACCESS_DENIED (the existing
// SalonAccessService failure) and BookingErrorCode.{SALON_NOT_FOUND,SERVICE_NOT_FOUND,
// STAFF_NOT_FOUND,CHAIR_NOT_FOUND} rather than duplicating them.
export const SalonSetupErrorCode = {
  SERVICE_ALREADY_EXISTS: 'SERVICE_ALREADY_EXISTS',
  // Another SalonStaff row at this salon is already linked to that email's User account.
  STAFF_ALREADY_EXISTS: 'STAFF_ALREADY_EXISTS',
  // The email belongs to a User that is suspended — linking would create an unusable barber.
  STAFF_ACCOUNT_UNAVAILABLE: 'STAFF_ACCOUNT_UNAVAILABLE',
  // Phone and email each resolve to a different existing User. Identities are never silently
  // merged; the owner must correct one of them.
  STAFF_IDENTITY_CONFLICT: 'STAFF_IDENTITY_CONFLICT',
  // Owner tried to open a PENDING salon that can't serve anyone yet. The error's `details` carry
  // a SalonSetupReadinessDto so the UI can tick off what's done and name what's missing, rather
  // than repeating a generic sentence.
  SALON_SETUP_INCOMPLETE: 'SALON_SETUP_INCOMPLETE',
  SHOP_PHOTOS_REQUIRED: 'SHOP_PHOTOS_REQUIRED',
} as const;
export type SalonSetupErrorCode = (typeof SalonSetupErrorCode)[keyof typeof SalonSetupErrorCode];

// Stable machine-readable error codes for Ratings & Reviews (Phase 16) — same convention as
// BookingErrorCode. Reuses QueueErrorCode.SALON_ACCESS_DENIED for the owner-response permission
// check (the existing SalonAccessService failure) rather than duplicating it.
export const ReviewErrorCode = {
  BOOKING_NOT_FOUND: 'BOOKING_NOT_FOUND',
  // Only a COMPLETED booking can be reviewed — the service was actually received.
  BOOKING_NOT_COMPLETED: 'BOOKING_NOT_COMPLETED',
  REVIEW_ALREADY_EXISTS: 'REVIEW_ALREADY_EXISTS',
  REVIEW_NOT_FOUND: 'REVIEW_NOT_FOUND',
  // The review exists, but the caller isn't the customer who wrote it.
  NOT_YOUR_REVIEW: 'NOT_YOUR_REVIEW',
  INVALID_REVIEW_SOURCE: 'INVALID_REVIEW_SOURCE',
} as const;
export type ReviewErrorCode = (typeof ReviewErrorCode)[keyof typeof ReviewErrorCode];

// Source attribution for salon review listings. Third-party links are presentation-only until a
// provider connector is separately configured; LINK_ONLY never means external reviews were fetched.
export const ReviewSource = {
  FASTQUE: 'FASTQUE',
  GOOGLE: 'GOOGLE',
  FACEBOOK: 'FACEBOOK',
  INSTAGRAM: 'INSTAGRAM',
} as const;
export type ReviewSource = (typeof ReviewSource)[keyof typeof ReviewSource];

export const ReviewSourceState = {
  CONNECTED: 'CONNECTED',
  LINK_ONLY: 'LINK_ONLY',
  UNAVAILABLE: 'UNAVAILABLE',
} as const;
export type ReviewSourceState = (typeof ReviewSourceState)[keyof typeof ReviewSourceState];

// Phase 18 (Shop / Barber Verification Foundation) — foundation only: manual PLATFORM_ADMIN
// review of owner-supplied evidence, never automated KYC/identity verification. See
// VerificationRequest's own schema.prisma doc comment for the full lifecycle rationale.
export const VerificationSubjectType = {
  SHOP: 'SHOP',
  PROFESSIONAL: 'PROFESSIONAL',
} as const;
export type VerificationSubjectType = (typeof VerificationSubjectType)[keyof typeof VerificationSubjectType];

// Contact-list import preview only. These attestations are not independently verified consent.
export const ContactConsentSource = {
  OWNER_ATTESTED: 'OWNER_ATTESTED',
  IN_PERSON: 'IN_PERSON',
  VERBAL: 'VERBAL',
  WRITTEN: 'WRITTEN',
  WEBSITE_FORM: 'WEBSITE_FORM',
} as const;
export type ContactConsentSource = (typeof ContactConsentSource)[keyof typeof ContactConsentSource];

export const ContactImportValidationStatus = {
  VALIDATED_FOR_REVIEW: 'VALIDATED_FOR_REVIEW',
  INVALID_PHONE: 'INVALID_PHONE',
  CONSENT_REQUIRED: 'CONSENT_REQUIRED',
  CONSENT_EVIDENCE_INCOMPLETE: 'CONSENT_EVIDENCE_INCOMPLETE',
  CONSENT_TIMESTAMP_INVALID: 'CONSENT_TIMESTAMP_INVALID',
  DUPLICATE_IN_BATCH: 'DUPLICATE_IN_BATCH',
} as const;
export type ContactImportValidationStatus = (typeof ContactImportValidationStatus)[keyof typeof ContactImportValidationStatus];

// NOT_SUBMITTED is never a stored value — see VerificationRequest's own doc comment: absence of a
// row IS "not submitted," the same "no row = default" convention used elsewhere in this schema.
export const VerificationStatus = {
  SUBMITTED: 'SUBMITTED',
  UNDER_REVIEW: 'UNDER_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
} as const;
export type VerificationStatus = (typeof VerificationStatus)[keyof typeof VerificationStatus];

export const VerificationErrorCode = {
  SALON_NOT_FOUND: 'SALON_NOT_FOUND',
  STAFF_NOT_FOUND: 'STAFF_NOT_FOUND',
  VERIFICATION_NOT_FOUND: 'VERIFICATION_NOT_FOUND',
  // A SUBMITTED or UNDER_REVIEW request already exists for this subject — resubmission is only
  // allowed after a REJECTED outcome (or before any submission at all).
  VERIFICATION_ALREADY_PENDING: 'VERIFICATION_ALREADY_PENDING',
  // Already APPROVED — re-verifying something already approved isn't a supported flow here.
  VERIFICATION_ALREADY_APPROVED: 'VERIFICATION_ALREADY_APPROVED',
  // e.g. deciding a request that isn't UNDER_REVIEW, or starting review on one that isn't SUBMITTED.
  INVALID_VERIFICATION_TRANSITION: 'INVALID_VERIFICATION_TRANSITION',
} as const;
export type VerificationErrorCode = (typeof VerificationErrorCode)[keyof typeof VerificationErrorCode];

export const LocationVerificationErrorCode = {
  PROPOSAL_NOT_FOUND: 'LOCATION_PROPOSAL_NOT_FOUND',
  PROPOSAL_CONFLICT: 'LOCATION_PROPOSAL_CONFLICT',
  REVIEWER_MUST_DIFFER: 'LOCATION_REVIEWER_MUST_DIFFER',
  CURSOR_INVALID: 'LOCATION_CURSOR_INVALID',
} as const;
export type LocationVerificationErrorCode = (typeof LocationVerificationErrorCode)[keyof typeof LocationVerificationErrorCode];

export const PremiumErrorCode = {
  PLAN_NOT_FOUND: 'PLAN_NOT_FOUND',
  // The dev-only test-activation endpoint was called outside a non-production environment — see
  // PremiumController's dev-activate route, which is unreachable in production by design.
  DEV_ACTIVATION_DISABLED: 'DEV_ACTIVATION_DISABLED',
} as const;
export type PremiumErrorCode = (typeof PremiumErrorCode)[keyof typeof PremiumErrorCode];

// FastQue Credits / Wallet V1 — stable machine-readable error codes for CustomerCreditsService's
// admin-grant path (AdminCreditsController). Same convention as every other ErrorCode block in
// this file. Redemption itself never rejects for "not enough credits" — it silently clamps to
// whatever is actually redeemable (see CustomerCreditsService.redeemUpTo's own doc comment) — so
// there is deliberately no INSUFFICIENT_CREDITS code here.
export const CreditsErrorCode = {
  // The grant's target customerId does not resolve to an existing User.
  CUSTOMER_NOT_FOUND: 'CUSTOMER_NOT_FOUND',
  // The same Idempotency-Key was reused for a grant with different customerId/amount/reason —
  // a genuinely different request, not a retry of the same one, so it cannot be silently replayed
  // the way an exact-match retry can.
  GRANT_IDEMPOTENCY_KEY_REUSED: 'GRANT_IDEMPOTENCY_KEY_REUSED',
} as const;
export type CreditsErrorCode = (typeof CreditsErrorCode)[keyof typeof CreditsErrorCode];
