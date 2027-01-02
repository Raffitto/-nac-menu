import { fetchVersionAuditRows, INVENTORY_READINESS_SELECTS, scopeReadinessPurchaseEvidence } from "./inventoryReadinessApi";

describe("inventory readiness query contracts", () => {
  test("readiness selects are explicit and never star", () => {
    expect(Object.values(INVENTORY_READINESS_SELECTS).every((value) => !value.includes("*"))).toBe(true);
    expect(INVENTORY_READINESS_SELECTS.VERSION_AUDIT_SELECT).toContain("status");
    expect(INVENTORY_READINESS_SELECTS.RECEIPT_LINE_SELECT).toContain("unit_cost_canonical");
    expect(INVENTORY_READINESS_SELECTS.INVOICE_LINE_SELECT).toContain("conversion_factor");
  });

  test("fetchVersionAuditRows falls back to created_at when inventory_recipe_versions.updated_at is missing (42703)", async () => {
    const selects = [];
    const mockClient = {
      from: jest.fn((table) => {
        expect(table).toBe("inventory_recipe_versions");
        return {
          select: jest.fn((cols) => {
            selects.push(cols);
            if (cols.includes("updated_at")) {
              return Promise.resolve({
                data: null,
                error: { code: "42703", message: "column inventory_recipe_versions.updated_at does not exist" },
              });
            }
            return Promise.resolve({
              data: [
                { id: "v1", recipe_id: "r1", version_number: 1, status: "active", yield_percentage: 100, created_at: "2026-08-01T09:00:00Z" },
                { id: "v2", recipe_id: "r2", version_number: 1, status: "draft", yield_percentage: 100, created_at: null },
              ],
              error: null,
            });
          }),
        };
      }),
    };

    const rows = await fetchVersionAuditRows(mockClient);
    expect(selects).toHaveLength(2);
    expect(selects[1]).toContain("created_at");
    expect(selects[1]).not.toContain("updated_at");
    expect(rows).toEqual([
      {
        id: "v1",
        recipe_id: "r1",
        version_number: 1,
        status: "active",
        yield_percentage: 100,
        created_at: "2026-08-01T09:00:00Z",
        updated_at: "2026-08-01T09:00:00Z",
        documentation: {},
      },
      {
        id: "v2",
        recipe_id: "r2",
        version_number: 1,
        status: "draft",
        yield_percentage: 100,
        created_at: null,
        updated_at: null,
        documentation: {},
      },
    ]);
  });
});

test("scoped purchase evidence excludes missing parents, rejected/duplicate invoices, and unposted/cross-branch receipts",()=>{
  const data={
    invoices:[{id:"i-ok",branch_id:"khobar",status:"needs_review"},{id:"i-dup",branch_id:"khobar",status:"duplicate"},{id:"i-no",branch_id:"khobar",status:"rejected"},{id:"i-other",branch_id:"riyadh",status:"posted"}],
    invoiceLines:["i-ok","i-dup","i-no","i-other","missing"].map(invoice_id=>({invoice_id})),
    receipts:[{id:"r-ok",branch_id:"khobar",effective_at:"2026-12-01",status:"posted"},{id:"r-other",branch_id:"riyadh",status:"posted"},{id:"r-draft",branch_id:"khobar",status:"draft"}],
    receiptLines:["r-ok","r-other","r-draft","missing"].map(receipt_id=>({receipt_id,unit_cost_canonical:"2"})),
  };
  const branch=scopeReadinessPurchaseEvidence({...data,branchId:"khobar"});
  expect(branch.invoiceLines.map(row=>row.invoice_id)).toEqual(["i-ok"]);
  expect(branch.receiptLines).toEqual([{receipt_id:"r-ok",unit_cost_canonical:"2",branch_id:"khobar",effective_at:"2026-12-01"}]);
  const network=scopeReadinessPurchaseEvidence({...data,rbacProfile:{authenticated:true,allBranches:false,branchScope:"riyadh"}});
  expect(network.receiptLines.map(row=>row.receipt_id)).toEqual(["r-other"]);
  expect(network.invoiceLines.map(row=>row.invoice_id)).toEqual(["i-other"]);
});
