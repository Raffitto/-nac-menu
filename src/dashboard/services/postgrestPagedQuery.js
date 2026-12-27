/**
 * PostgREST defaults to db_max_rows = 1000. A single .limit(20000) still
 * returns at most 1,000 rows, which silently drops the newest dates when the
 * query is ordered ascending. Page with .range() until a short page arrives.
 */

export const POSTGREST_PAGE_SIZE = 1000;
export const POSTGREST_MAX_ROWS = 50000;

export async function fetchAllPagedRows(buildQuery, {
  pageSize = POSTGREST_PAGE_SIZE,
  maxRows = POSTGREST_MAX_ROWS,
} = {}) {
  if (typeof buildQuery !== "function") {
    return { data: null, error: { message: "Paged query builder is required." } };
  }

  const rows = [];
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const query = buildQuery();
    if (!query || typeof query.range !== "function") {
      return { data: null, error: { message: "Paged query must support range()." } };
    }
    const res = await query.range(offset, offset + pageSize - 1);
    if (res?.error) {
      return { data: null, error: res.error };
    }
    const page = Array.isArray(res?.data) ? res.data : [];
    rows.push(...page);
    if (page.length < pageSize) {
      return { data: rows, error: null, truncated: false };
    }
  }

  return {
    data: rows,
    error: null,
    truncated: true,
  };
}
