# Astra → King/Grok: management recovery, 31 Dec 2026

Base: PR #106 head 44b5e8e72074f0dd8be303480bf7b7276a44aec8.
Isolated follow-up. Do not merge/deploy without Raffi's approval. No production, guest menu, QR, Hettin publication, stock or accounting changes.

## Changes
- Selected weekly orders read independently of historical orders, so a history timeout cannot erase the selected week. Source failure names are retained; history remains incomplete rather than zero.
- Explicit pagination of menu/creator observations, weekly order items and inventory movements; cap failures not cached as complete.
- Independently bounded source reads; Drive auth does not block freshness, optional source error not treated as successful cache entry. In-flight invalidation cannot overwrite a new refresh.
- Commercial period labels and Last Sun–Sat use exact end-date cache scope; rankings use selected dates, avg per check vs guest separate, reconciliation stale warning only when behind. Detailed commercial/guest sections collapsed and secondary fetches deferred.
- Food Bible line counts restricted to visible working version IDs in bounded batches; retry and explicit error states, retain same-scope data on refresh, reject late branch response. No recipe or cost mutations.
- Branch cards honor allowedBranchIds, missing records not converted to zeros and null conversion not formatted as null%.
- Overview explicitly displays V3 mapped waste entries for last completed week, not fictional SAR cost. Intelligence shows pending/error separately.

## Local verification
94 tests passed across 23 suites (dashboard services, selected hooks, Weekly Reports, Food Bible); includes synthetic Dec 20–26 audit baseline (728, 1570, 111490.43 net ex VAT, 28 open) with intentional history failure. Production bundle compiled locally with Vite runner, no deploy. Current data figures were not reverified using an authenticated live browser. Source audit is POZ Dec 31 read-only report.

## Remaining gates for King/Grok
- Independently verify the final candidate with authenticated staging and cold/warm requests on desktop/mobile. Test real branch and date switching, especially actual Dec 20–26 source, December rankings and Food Bible line count queries.
- Build a secure server-side canonical daily aggregation contract to remove historical browser paging altogether; test RLS and financial basis before any migration. This patch bounds failures but does not prove the audit's <=2s target.
- Resolve recurring Drive source staleness and v70 rollout separately, check wastage and logbook latest dates; no ingestion triggered here.
- Revise Branches / weekly export to use stored Google snapshot fallbacks, harmonize Reviews, report/document hub, Finance and remaining audit UI. Preserve official P&L, historically stored variances, Jan 1 menu gates and private Hettin. No fabricated data.
- Staff OS waiter overlap and invoice theme are separate workstreams (not touched).
- Coordinate via PR #106 comments. Review/cherry-pick only after confirming no conflicting work.
