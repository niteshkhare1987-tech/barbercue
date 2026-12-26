import { createPurchaseSchema, nameSimilarity, orderMessage, parseInvoiceText, parseSpokenProduct, purchaseTotals, quickAddProductSchema, readPrintedDate, SIMILAR_NAME, stockActionSchema, stockUnitsFrom, updateBatchSchema, whatsAppNumber } from "../inventory-suite";

const id = "11111111-1111-4111-8111-111111111111";
const purchase = (over: object) => createPurchaseSchema.parse({ status: "RECEIVED", lines: [{ productId: id, purchaseQuantity: 2, unitsPerPurchaseUnit: 6, purchaseUnitPrice: 500 }], ...over });

describe("unit conversion and purchase money", () => {
  it("2 boxes of 6 kits are 12 kits, and the cost comes back to the invoice", () => {
    expect(stockUnitsFrom(2, 6)).toBe(12);
    const t = purchaseTotals(purchase({}));
    expect(t.lines[0]).toMatchObject({ quantity: 12, unitCost: 83.3333 });
    expect(Math.round(t.lines[0].unitCost! * 12 * 100) / 100).toBe(1000);
    expect(t.total).toBe(1000);
  });
  it("shares discount and charges by value and treats GST as chosen", () => {
    const lines = [{ productId: id, purchaseQuantity: 10, purchaseUnitPrice: 100, gstRatePercent: 18 }, { productId: id, purchaseQuantity: 10, purchaseUnitPrice: 300, gstRatePercent: 0 }];
    const withGst = purchaseTotals(purchase({ lines, discountAmount: 400, otherCharges: 40 }));
    expect(withGst).toMatchObject({ subtotal: 4000, gstAmount: 162, total: 3802 });
    expect(withGst.lines.map((l) => l.unitCost)).toEqual([107.2, 273]);
    expect(purchaseTotals(purchase({ lines, discountAmount: 400, otherCharges: 40, gstInCost: false })).lines[0].unitCost).toBe(91);
  });
  it("keeps an unknown price unknown", () => {
    expect(purchaseTotals(purchase({ lines: [{ productId: id, purchaseQuantity: 1 }] })).lines[0].unitCost).toBeNull();
  });
});

describe("adding a product", () => {
  const base = { name: "Gel", unit: "EACH", usage: "BOTH", quantity: 2 };
  it("needs a cost or an explicit unknown", () => {
    expect(quickAddProductSchema.safeParse(base).success).toBe(false);
    expect(quickAddProductSchema.safeParse({ ...base, costUnknown: true }).success).toBe(true);
    expect(quickAddProductSchema.safeParse({ ...base, costUnknown: true, unitCost: 5 }).success).toBe(false);
    expect(quickAddProductSchema.safeParse({ ...base, quantity: 0 }).success).toBe(true);
    expect(quickAddProductSchema.safeParse({ ...base, unitCost: 0.35, unit: "OTHER" }).success).toBe(false);
  });
  it("refuses impossible dates", () => {
    expect(quickAddProductSchema.safeParse({ ...base, unitCost: 1, expiryDate: "2027-02-30" }).success).toBe(false);
    expect(updateBatchSchema.safeParse({ manufacturedOn: "2027-02-02", expiryDate: "2027-01-01" }).success).toBe(false);
  });
  it("a write-off needs a reason", () => {
    expect(stockActionSchema.safeParse({ kind: "DAMAGE", quantity: 1 }).success).toBe(false);
    expect(stockActionSchema.safeParse({ kind: "CONSUMPTION", quantity: 1 }).success).toBe(true);
  });
  it("finds the same product under another spelling but not another size", () => {
    expect(nameSimilarity("Gold Facial Kit", "gold facial  kit")).toBe(1);
    expect(nameSimilarity("Gold Facial Kit", "Gold Facial Kits")).toBeGreaterThan(SIMILAR_NAME);
    expect(nameSimilarity("Shampoo 100 ml", "Shampoo 200 ml")).toBe(0);
    expect(nameSimilarity("Gold Facial Kit", "Beard Oil")).toBeLessThan(0.4);
  });
});

describe("invoice text", () => {
  const text = `SHREE BEAUTY TRADERS
GSTIN: 07ABCDE1234F1Z5  Ph: 9812345678
TAX INVOICE
Invoice No: SB/2026/114   Date: 05/11/2026
1 Gold Facial Kit 33049910 12 Pcs 500.00 6,000.00
2 Shampoo 500 ml 10 btl 220.50 2205.00 18%
3 Hair Wax Batch: HW22 Exp: 08/2027 5 90.00 450.00
4 Smudged Item 7 xx 99.00
CGST 9% 540.00
Grand Total 9,995.00`;
  const d = parseInvoiceText(text, 88.4);
  it("reads the heading", () => expect(d).toMatchObject({ supplierName: "SHREE BEAUTY TRADERS", supplierGstin: "07ABCDE1234F1Z5", invoiceNumber: "SB/2026/114", invoiceDate: "2026-11-05", total: 9995, confidence: 88 }));
  it("reads lines that add up, keeping the size in the name", () => {
    expect(d.lines[0]).toMatchObject({ name: "Gold Facial Kit", quantity: 12, unit: "EACH", unitPrice: 500, lineTotal: 6000, hsnCode: "33049910", checked: true });
    expect(d.lines[1]).toMatchObject({ name: "Shampoo 500 ml", quantity: 10, unit: "BOTTLE", unitPrice: 220.5, gstRatePercent: 18, checked: true });
    expect(d.lines[2]).toMatchObject({ name: "Hair Wax", quantity: 5, unitPrice: 90, batchNumber: "HW22", checked: true });
  });
  it("never invents: nothing readable gives an empty draft", () => expect(parseInvoiceText("~~ .. 12")).toMatchObject({ supplierName: null, invoiceNumber: null, total: null, lines: [] }));
  it("reads dates day first", () => { expect(readPrintedDate("5-Nov-26")).toBe("2026-11-05"); expect(readPrintedDate("31/02/2026")).toBeNull(); });
});

describe("speech", () => {
  it("English", () => {
    expect(parseSpokenProduct("Add twelve gold facial kits at 500 rupees each for salon")).toMatchObject({ name: "Gold facial kits", quantity: 12, unitCost: 500, usage: "PROFESSIONAL" });
    expect(parseSpokenProduct("10 bottles shampoo 500 ml cost 220 selling price 350 for retail")).toMatchObject({ name: "Shampoo 500 ml", quantity: 10, unit: "BOTTLE", unitCost: 220, sellingPrice: 350, usage: "RETAIL" });
  });
  it("Hindi and Hinglish", () => {
    expect(parseSpokenProduct("बारह पीस गोल्ड फेशियल पाँच सौ रुपये")).toMatchObject({ name: "गोल्ड फेशियल", quantity: 12, unit: "EACH", unitCost: 500 });
    expect(parseSpokenProduct("ढाई सौ ग्राम वैक्स")).toMatchObject({ name: "वैक्स", quantity: 250, unit: "GRAM" });
    expect(parseSpokenProduct("das bottle shampoo do sau pachas rupaye")).toMatchObject({ name: "Shampoo", quantity: 10, unit: "BOTTLE", unitCost: 250 });
  });
  it("leaves out what was not said", () => expect(parseSpokenProduct("beard oil")).toMatchObject({ name: "Beard oil", quantity: null, unit: null, unitCost: null, sellingPrice: null, usage: null }));
});

describe("WhatsApp order", () => {
  it("adds the country code only when it knows it", () => {
    expect(whatsAppNumber("098123 45678")).toBe("919812345678");
    expect(whatsAppNumber("12345")).toBeNull();
    expect(orderMessage("My Salon", [{ name: "Gel", quantity: "3", unit: "tubes" }], 7)).toContain("1. Gel - 3 tubes");
  });
});
