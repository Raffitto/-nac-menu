# Private guest catalogue RLS and allergen coverage — owner approval required

This is a database access-boundary correction, **not a guest app/routing change**.
Do not apply this migration, execute the production rollback-only preflight, or
publish any guest site without the owner's explicit authorization and a
verified release coordinator. No catalogue mutation, Hettin activation, QR
change, or guest deployment is included.

## Verified production finding (2027-01-02, read-only)

The pre-existing anonymous RLS policies check active/hidden state but not the
branch registry's `menu_public` flag. An actual role-scoped aggregate proved
the private Hettin branch is readable directly under the anonymous role even
though the site is hidden behind SSO and its registry has `menu_public=false`.

| Hettin data | Anonymous before | Authenticated before | Anonymous proposed | Authenticated proposed |
|---|---:|---:|---:|---:|
| Branch registry rows | 1 | 1 | 0 | 1 |
| Categories | 5 | 5 | 0 | 5 |
| Sections | 22 | 22 | 0 | 22 |
| Items | 119 | 125 | 0 | 125 |
| Item/add-on links | 6 | 6 | 0 | 6 |
| Item/allergen links | 235 | 235 | 0 | 235 |
| Item UUID → branch lookup RPC | executable | executable | denied | executable |

The authenticated count is the existing table read policy; branch-scoped
management writes still call the existing authorization helper. The synthetic
fixture independently verifies that a Hettin-authorized caller can edit an
existing Hettin junction and cannot edit another branch's junction.
No real staff identity was impersonated and no real writes were tested.

The global add-on and allergen dictionaries are shared: no Hettin-only dictionary
entries exist. Leave those tables unchanged. Private reorder/content/availability
tables and publication snapshots are not exposed to anon.

## Existing shared guest catalogue and allergen pagination

The existing guest client intentionally resolves the shared Khobar catalogue for
all public branches; this rule is unchanged. Actual browser GET captures from
all five public entry points (`nacmenu.netlify.app/khobar`, `/riyadh`, `/jeddah`,
`nacriyadh.netlify.app`, `nac-jeddah.netlify.app`) all returned the same
199 Khobar item rows, 32 sections, 5 categories. Each returned exactly 1,000
`item_allergens` rows (HTTP 200, Content-Range `0-999/*`) and 375 add-on rows.
All network writes and WebSocket traffic were blocked during the assessment.

The unpaged global allergen query currently has 1,142 database rows; the
1,000-row cap means the guest receives only 208 of the 339 canonical visible
Khobar allergen links. Actual ID-by-ID reconciliation found 131 missing links
across 54 item placements; 35 placements in active displayed sections are
missing 87 links. Examples include Chicken Sliders, Truffle Burger, cookies,
House Salad With Hazelnut Salt, and Speculoos French Toast. These are missing
existing canonical records, not newly inferred ingredients or allergens.
All 131 visible Khobar add-on links were received, with zero extra links.

| Public branch | Visible canonical items | Canonical visible allergen links | Canonical visible add-on links |
|---|---:|---:|---:|
| Khobar | 199 | 339 | 131 |
| Riyadh | 167 | 240 | 118 |
| Jeddah | 167 | 240 | 118 |
| Total public | 533 | 819 | 367 |

The proposed restriction returns only junctions for actually visible items in
active public branches. It removes anonymous-only Hettin/hidden/timed links,
reduces global visible allergen rows to 819 (below cap), and makes all 339
existing Khobar visible links available again. No menu item, item order, price,
calorie, image, allergen relation, add-on relation, visibility state, branch
public flag, or QR URL is changed. **Visible allergen details may become more
complete; do not claim exact old allergen-display parity.** Owner approval is
required for this safety correction. This change does not permanently solve
unpaged catalogue growth; separately review branch-filtered, paginated guest
junction reads if the public catalogue approaches the cap again. No guest code
change is part of this migration.

## Exact rollout

1. Confirm current production policy/ACL names and exact active/public registry:
   Khobar, Riyadh, Jeddah public; Hettin active but private. Confirm no unexpected
   branch changes. Snapshot public projection and all canonical digests.
2. With separate owner authorization, run `preflight-rollback-only.sql`
   as an atomic transaction, under a 2-second lock timeout and 15-second statement
   timeout. It embeds the migration body and must report `go: true` before
   rolling back. Any error, missing output, lock timeout, or mismatch is a stop.
   This does temporarily obtain policy/catalogue locks, so it is not a normal
   read-only query. Verify the old policies/ACL remain after rollback.
3. With owner authorization, apply exactly the reviewed migration
   `20270102142000_private_guest_catalogue_rls.sql`, not an automatic
   `supabase db push`. Wrap it in a single transaction; no data modifications.
4. Read back restrictive policies, authenticated/service helper access and the
   complete canonical digest, and verify anonymous Hettin catalogue/junction
   counts zero. Verify the public visible projection digest unchanged, and
   exact live guest GET coverage across all existing entry points. Expected
   public live payload: 819 allergen links globally (339 relevant to shared
   Khobar), 367 add-ons globally (131 relevant), existing visible menu cards
   and order unchanged. No guest deploy, QR modification, route change or
   Hettin activation.
5. If unexpected public output occurs, stop and investigate. Prefer a
   narrowly reviewed fix-forward. The emergency `rollback.sql` removes only
   these six policies and restores the exact former PUBLIC/anon helper grant,
   but reopens the verified private exposure and allergen cap issue; use only
   after separate owner authorization.

## Local evidence

`scripts/qa/verify-private-guest-catalogue-rls.mjs` uses an isolated synthetic
PGlite database, no production connectivity. It reproduces the old exposure,
passes the exact rollback-only preflight and proves rollback restores the old
state, then applies the candidate locally. Seven independent checks passed:
canonical data unchanged; private/inactive data and anonymous helper denied;
visible public guest projections equal; existing hidden links no longer
anonymous; authenticated Hettin management remains scoped; and explicit future
branch activation behaves correctly. Simulated hosted response/render comparison
is a separate read-only QA step; it must never be described as already applied
to production.

### Hosted-render simulation — passed, no live change

A separate browser QA pair opened each of the five existing public guest entry
points twice: current real GET responses, then the same unchanged hosted app
with only its two junction GET responses locally intercepted and fulfilled from
the exact proposed public visible projection (819 allergen / 367 add-on rows).
All five pairs had identical English and Arabic category cards, section
titles, ordered item names, prices, calories, sold-out/featured flags and
contextual tabs. Primary item cards remained Evening 31, Drinks 55, Desserts 7,
Breakfast 24, Daytime 43. The same Truffle Burger detail displayed **no allergen
chips** in the real current response, and displayed the four existing canonical
labels Dairy, Eggs, Gluten, Mustard in the simulated response on every entry
point. The comparison blocked 1,265 non-read HTTP requests and closed WebSocket
connections; ten junction GET responses were simulated. No production catalogue,
policy, guest deployment or URL was changed. This demonstrates the intended
correction to incomplete allergen details without altering current menu card
content, layout or shared-catalogue routing.
