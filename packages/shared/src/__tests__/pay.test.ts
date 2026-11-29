import {
  PAY_MIN_AMOUNT_PAISE,
  Role,
  computeAdvancePaise,
  computeCommissionPaise,
  computeCouponDiscountPaise,
  computePayeeSharePaise,
  computeReversalPaise,
  hasPayPermission,
  intentStatusAfterRefunds,
  payCouponSchema,
  payCreateIntentSchema,
  payReceipt,
  payRefundRequestSchema,
  payVerifyCheckoutSchema,
  refundablePaise,
} from "../index";

describe("FastQue Pay money rules", () => {
  it("computes commission in integer paise with half-up rounding and caps it at the amount", () => {
    expect(computeCommissionPaise(10_000, { bps: 1000, flatPaise: 0 })).toBe(1000);
    expect(computeCommissionPaise(999, { bps: 250, flatPaise: 0 })).toBe(25); // 24.975 → 25
    expect(computeCommissionPaise(10_000, { bps: 500, flatPaise: 200 })).toBe(700);
    expect(computeCommissionPaise(150, { bps: 0, flatPaise: 500 })).toBe(150);
    expect(computeCommissionPaise(10_000, null)).toBe(0);
  });

  it("computes an advance as a ceiling percentage, never below ₹1 or above the total", () => {
    expect(computeAdvancePaise(50_000, 20)).toBe(10_000);
    expect(computeAdvancePaise(33_333, 10)).toBe(3334);
    expect(computeAdvancePaise(300, 10)).toBe(PAY_MIN_AMOUNT_PAISE);
    expect(computeAdvancePaise(80, 10)).toBe(80);
    expect(computeAdvancePaise(10_000, 150)).toBe(10_000);
  });

  it("applies coupons without letting the payable drop below the provider minimum", () => {
    const pct = { kind: "PERCENT" as const, value: 10, maxDiscountPaise: 5_000, minAmountPaise: 20_000 };
    expect(computeCouponDiscountPaise(50_000, pct)).toBe(5_000);
    expect(computeCouponDiscountPaise(100_000, pct)).toBe(5_000); // capped
    expect(computeCouponDiscountPaise(10_000, pct)).toBe(0); // below minimum order
    const fixed = { kind: "FIXED" as const, value: 50_000, maxDiscountPaise: null, minAmountPaise: 0 };
    expect(computeCouponDiscountPaise(20_000, fixed)).toBe(20_000 - PAY_MIN_AMOUNT_PAISE);
  });

  it("splits payee share and reverses transfers proportionally on refunds", () => {
    expect(computePayeeSharePaise(10_000, 1_000)).toBe(9_000);
    expect(computeReversalPaise(9_000, 10_000, 5_000)).toBe(4_500);
    expect(computeReversalPaise(9_000, 10_000, 10_000)).toBe(9_000);
    expect(computeReversalPaise(9_000, 0, 10)).toBe(0);
  });

  it("never lets committed refunds exceed what was paid", () => {
    const refunds = [
      { amountPaise: 3_000, status: "PROCESSED" as const },
      { amountPaise: 2_000, status: "REQUESTED" as const },
      { amountPaise: 9_000, status: "REJECTED" as const },
      { amountPaise: 9_000, status: "FAILED" as const },
    ];
    expect(refundablePaise(10_000, refunds)).toBe(5_000);
    expect(refundablePaise(4_000, refunds)).toBe(0);
    expect(intentStatusAfterRefunds(10_000, 0)).toBe("PAID");
    expect(intentStatusAfterRefunds(10_000, 3_000)).toBe("PARTIALLY_REFUNDED");
    expect(intentStatusAfterRefunds(10_000, 10_000)).toBe("REFUNDED");
  });

  it("builds a provider receipt within Razorpay's 40-character limit", () => {
    const r = payReceipt("CUSTOMER_MEMBERSHIP", "6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b");
    expect(r).toBe("FQCM-6f1c2a9e3b4d4e5f8a7b9c0d1e2f3a4b");
    expect(r.length).toBeLessThanOrEqual(40);
  });
});

describe("FastQue Pay permissions", () => {
  it("limits refund approval and configuration to the right roles", () => {
    expect(hasPayPermission([Role.PLATFORM_ADMIN], "configure")).toBe(true);
    expect(hasPayPermission([Role.CO_FOUNDER], "approveRefunds")).toBe(true);
    expect(hasPayPermission([Role.CO_FOUNDER], "configure")).toBe(false);
    expect(hasPayPermission([Role.PLATFORM_VIEWER], "viewPlatform")).toBe(true);
    expect(hasPayPermission([Role.PLATFORM_VIEWER], "approveRefunds")).toBe(false);
    expect(hasPayPermission([Role.SALON_OWNER, Role.CUSTOMER], "viewPlatform")).toBe(false);
  });
});

describe("FastQue Pay schemas", () => {
  it("never accepts an amount from the client when creating an intent", () => {
    const parsed = payCreateIntentSchema.parse({
      purpose: "SALON_BOOKING",
      referenceId: "6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b",
      amountPaise: 1,
      couponCode: " welcome10 ",
    });
    expect(parsed).not.toHaveProperty("amountPaise");
    expect(parsed.kind).toBe("FULL");
    expect(parsed.couponCode).toBe("WELCOME10");
  });

  it("validates checkout handler fields strictly", () => {
    const ok = {
      razorpay_payment_id: "pay_29QQoUBi66xm2f",
      razorpay_order_id: "order_9A33XWu170gUtm",
      razorpay_signature: "a".repeat(64),
    };
    expect(payVerifyCheckoutSchema.safeParse(ok).success).toBe(true);
    expect(payVerifyCheckoutSchema.safeParse({ ...ok, razorpay_signature: "zz" }).success).toBe(false);
    expect(payVerifyCheckoutSchema.safeParse({ ...ok, razorpay_payment_id: "pay_<script>" }).success).toBe(false);
  });

  it("rejects refunds below ₹1 and percent coupons above 100", () => {
    expect(payRefundRequestSchema.safeParse({ amountPaise: 50, reason: "OTHER" }).success).toBe(false);
    expect(payRefundRequestSchema.safeParse({ reason: "CUSTOMER_REQUEST" }).success).toBe(true);
    expect(payCouponSchema.safeParse({ code: "BIG", kind: "PERCENT", value: 150, purposes: ["SHOP_ORDER"] }).success).toBe(false);
    expect(payCouponSchema.safeParse({ code: "OK10", kind: "PERCENT", value: 10, purposes: ["SHOP_ORDER"] }).success).toBe(true);
  });
});
