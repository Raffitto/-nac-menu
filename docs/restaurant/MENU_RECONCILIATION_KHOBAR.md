# Khobar Waiter POS menu reconciliation

Date: 2026-11-16  
Source: `src/catalogue/guest-menu-baseline-khobar.json` (190 placements)  
Pipeline: `buildOrderingCatalogue` → `buildOrderMenu` → Waiter `categoriesFrom`

## Finding

POS category counts (Daytime 13, Brunch 23, …) matched an **adapter merge**, not a missing import.

`groupRows` previously keyed by `branch|name|price`, collapsing **45** multi-section dishes into one line each (−86 placement rows from category tiles). Drinks (49) was unaffected.

No service-period filter runs in Waiter POS. Baseline availability drops: **0**.

## Fix

`groupRows` now keys by `branch|section_id|name|price`, so Brunch / Daytime / Evening / Breakfast placements remain separate.

## Expected counts after fix

| Category | Placements |
|----------|------------|
| Breakfast | 20 |
| Brunch | 43 |
| Daytime | 40 |
| Evening Menu | 32 |
| Drinks | 49 |
| Desserts | 6 |
| **Total** | **190** |

## Duplicates / unresolved

- `2 Eggs Any Style (Copy)` — distinct catalogue name in baseline; not invented; not merged with `2 Eggs Any Style`.
- Intentional multi-placements (e.g. Olives, Watermelon & Cucumber, Scrambled Eggs) correctly appear in multiple categories after the fix.
- No products, prices, or modifiers were invented.

## Not changed

- Guest menu / Foodics writes
- Production Supabase
- Branch isolation rules
