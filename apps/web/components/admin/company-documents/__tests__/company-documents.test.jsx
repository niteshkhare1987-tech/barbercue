import { Role, COMPANY_DOCUMENT_SLOTS } from "@barbercue/shared";
import { canOpenAdminPath } from "../../../../lib/admin-route-access";
import { adminNavFor } from "../../shell/admin-nav";

const PATH = "/dashboard/admin/company-documents";

describe("Company Documents access", () => {
  test("only platform admins and co-founders may open the page or see the nav item", () => {
    for (const role of [Role.PLATFORM_ADMIN, Role.CO_FOUNDER]) {
      expect(canOpenAdminPath([role], PATH)).toBe(true);
      expect(adminNavFor([role]).some((i) => i.id === "company-documents")).toBe(true);
    }
    for (const role of [Role.PLATFORM_VIEWER, Role.HR_ADMIN, Role.SALES_ADMIN, Role.CUSTOMER, Role.SALON_OWNER]) {
      expect(canOpenAdminPath([role], PATH)).toBe(false);
      expect(adminNavFor([role]).some((i) => i.id === "company-documents")).toBe(false);
    }
  });

  test("has a box for each core company document", () => {
    const types = COMPANY_DOCUMENT_SLOTS.map((s) => s.type);
    expect(types).toEqual(expect.arrayContaining(["AOA", "MOA", "INCORPORATION_CERTIFICATE", "PAN", "TAN", "GST_CERTIFICATE", "BANK_DETAILS"]));
    expect(new Set(types).size).toBe(types.length);
  });
});
