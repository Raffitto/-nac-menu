import { fetchAllPagedRows, POSTGREST_PAGE_SIZE } from "./postgrestPagedQuery";

function pagedClient(allRows, { maxRows = POSTGREST_PAGE_SIZE } = {}) {
  return {
    from() {
      const state = { from: 0, to: maxRows - 1 };
      const chain = {
        select() { return chain; },
        eq() { return chain; },
        gte() { return chain; },
        lte() { return chain; },
        order() { return chain; },
        range(from, to) {
          state.from = from;
          state.to = to;
          const cappedTo = Math.min(to, from + maxRows - 1);
          return Promise.resolve({
            data: allRows.slice(from, cappedTo + 1),
            error: null,
          });
        },
      };
      return chain;
    },
  };
}

describe("fetchAllPagedRows", () => {
  test("returns every row when the result set exceeds the PostgREST 1,000-row cap", async () => {
    const allRows = Array.from({ length: 3787 }, (_, i) => ({
      id: i + 1,
      business_date: i < 3000 ? "2026-11-01" : "2026-12-26",
      status: i % 17 === 0 ? "open" : "completed",
    }));
    const client = pagedClient(allRows);
    const result = await fetchAllPagedRows(() =>
      client.from("commerce_orders").select("id").order("business_date", { ascending: true }),
    );
    expect(result.error).toBeNull();
    expect(result.data).toHaveLength(3787);
    expect(result.data[0].id).toBe(1);
    expect(result.data[3786].id).toBe(3787);
    expect(result.data.filter((row) => row.business_date === "2026-12-26")).toHaveLength(787);
    expect(result.data.some((row) => row.status === "open")).toBe(true);
    expect(result.truncated).toBe(false);
  });

  test("does not treat a full first page as the complete result", async () => {
    const allRows = Array.from({ length: 1000 }, (_, i) => ({ id: i + 1 }));
    const client = pagedClient(allRows);
    const result = await fetchAllPagedRows(() => client.from("commerce_orders").select("id"));
    expect(result.data).toHaveLength(1000);
  });
});
