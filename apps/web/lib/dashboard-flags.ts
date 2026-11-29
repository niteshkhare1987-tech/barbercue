// Customer dashboard feature flags. Build-time public env vars; anything not explicitly "true" is OFF.
//
// GIFT CARDS stay OFF until merchant settlement, accounting, GST treatment and RBI prepaid-payment-
// instrument applicability have been reviewed and a payment flow exists. With the flag off, the
// Rewards page explains the feature is not yet available and no purchase/issuance UI is reachable.
// Even with the flag on, this web build only previews a gift card: there is no issuance backend.

export function giftCardsEnabled(env: string | undefined = process.env.NEXT_PUBLIC_FEATURE_GIFT_CARDS): boolean {
  return env === "true";
}

/** FastQue Work (student gigs) entry points on the public site — the homepage hero link and banner.
 *  Keep OFF until the backend runs with WORK_MARKETPLACE_ENABLED=true, otherwise /work answers 404. */
export function workMarketplaceLinksEnabled(env: string | undefined = process.env.NEXT_PUBLIC_WORK_MARKETPLACE_ENABLED): boolean {
  return env === "true";
}

/** FastQue Home entry points on the website (landing page, customer and owner menus, /home-services).
 *  Keep OFF until the backend runs with FASTQUE_HOME_ENABLED=true. The admin section is always listed. */
/** Visitor Intelligence (tracking, cookie banner, admin section): off until NEXT_PUBLIC_VISITOR_INTEL_ENABLED=true. */
export function visitorIntelEnabled(env: string | undefined = process.env.NEXT_PUBLIC_VISITOR_INTEL_ENABLED): boolean {
  return env === "true";
}

/** FastQue Connect (booking chat) entry points. Keep OFF until the backend runs with FASTQUE_CONNECT_ENABLED=true. */
export function connectLinksEnabledFlag(env: string | undefined = process.env.NEXT_PUBLIC_FASTQUE_CONNECT_ENABLED): boolean {
  return env === "true";
}

export function homeServicesLinksEnabled(env: string | undefined = process.env.NEXT_PUBLIC_FASTQUE_HOME_ENABLED): boolean {
  return env === "true";
}

/** FastQue Commerce in the admin sidebar. Keep OFF until the backend runs with
 *  FASTQUE_DIRECT_COMMERCE_ENABLED=true (the API answers 404 until then). */
export function directCommerceLinksEnabled(env: string | undefined = process.env.NEXT_PUBLIC_FASTQUE_DIRECT_COMMERCE_ENABLED): boolean {
  return env === "true";
}

/** Growth AI → Customer Acquisition in the admin sidebar. Keep OFF until the backend runs with
 *  GROWTH_AI_ENABLED=true (the API answers 404 until then). */
export function growthAiLinksEnabled(env: string | undefined = process.env.NEXT_PUBLIC_GROWTH_AI_ENABLED): boolean {
  return env === "true";
}

/** Map tiles. Defaults to OpenStreetMap's public tiles (fine for development; set a commercial
 *  provider for production traffic — OSM's tile policy forbids heavy use). */
export const MAP_TILE_URL = process.env.NEXT_PUBLIC_MAP_TILE_URL ?? "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
export const MAP_TILE_ATTRIBUTION =
  process.env.NEXT_PUBLIC_MAP_TILE_ATTRIBUTION ?? '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/** FastQue Pay (online payments) entry points: customer Payments, booking "Pay advance", owner online
 *  payments panel, admin Online Payments. Keep OFF until the backend runs with PAY_ENABLED=true. */
export function payLinksEnabled(env: string | undefined = process.env.NEXT_PUBLIC_PAY_ENABLED): boolean {
  return env === "true";
}

/** Public policy pages written for payment-gateway activation (terms, cancellation & refunds,
 *  shipping). OFF until the business has reviewed the text and supplied the missing company details. */
export function policyPagesEnabled(env: string | undefined = process.env.NEXT_PUBLIC_POLICY_PAGES_ENABLED): boolean {
  return env === "true";
}
