# NAC OS 5.0 competitive capability register

Phase 1 of local development. This is not a claim that NAC matches any commercial platform. Competitor rows cite public pages read on 18 November 2026. They are marketing or help-center statements, not a hands-on product audit. No proprietary screens, copy, or assets were reproduced. No license was accepted.

## Sources checked

| Product | Public source | What was verified |
| --- | --- | --- |
| Foodics | [Full-service](https://www.foodics.com/full-service/), [KDS](https://www.foodics.com/kitchen-display-screen/), [feature list](https://www.foodics.com/rms-features/), [Foodics Black press note](https://www.foodics.com/press/foodics-unveils-foodics-black-at-leap/) | Reservations, waitlist, floor, seat-level ordering, course pacing, KDS routing, inventory recipes, CRM, loyalty, ZATCA e-invoicing claimed for Foodics Black. |
| SevenRooms | [CRM](https://sevenrooms.com/platform/crm/), [reservations](https://sevenrooms.com/platform/reservations-waitlist/) | Automatic profiles, POS spend, tags, priority alerts, waitlist SMS, cancellation protection. |
| Toast | [course pacing](https://doc.toasttab.com/doc/platformguide/platformKDSWorkflowUsingCoursePacing.html) | Courses fire after the expediter fulfills the previous course. Held tickets stay on the expediter display. |
| Square | Toast comparison page only | Course management is described as a higher Square plan. Not confirmed on a Square page in this pass. |
| Oracle Simphony | [POS page](https://www.oracle.com/food-beverage/restaurant-pos-systems/simphony-pos/) | Central menu, channel availability, KDS across order channels. |
| Lightspeed | [O-Series courses](https://o-series-support.lightspeedhq.com/hc/en-us/articles/31329455138203-Setting-up-courses) | Automatic or manual courses and a call-away action. |
| OpenTable | [CRM](https://www.opentable.com/restaurant-solutions/products/relationship-management/), [platform](https://www.opentable.com/restaurant-solutions/our-solutions/) | Reservations, waitlist, guest profiles, automated tags, email. Network-wide guest data is their claim. |
| Resy | [Reservations](https://resy.com/join/reservations/), [guest data](https://resy.com/join/guest-data/) | Profiles, spend, tags, waitlist, Notify for cancellations. |
| Tock | Not opened as a primary page in this pass | Not marked verified. |
| Odoo POS Restaurant | [Feature list](https://www.odoo.com/app/point-of-sale-restaurant-features) | Search, courses, floor plans, preparation display, product snooze. LGPL product. Not imported. |
| MarketMan | [Platform](https://www.marketman.com/platform) | Inventory, recipes, purchasing, invoice capture. |
| Restaurant365 | [Documentation home](https://docs.restaurant365.com/) | Accounting, inventory, forecasting, labor, POS sales import. |
| Crunchtime | [Inventory](https://www.crunchtime.com/inventory-management), [forecasting](https://www.crunchtime.com/restaurant-forecasting) | Recipes, counts, prep suggestions, AI forecast claims. |

Open-source acceleration was not adopted. Earlier research already rejected importing Medusa, Saleor, ERPNext, Odoo, and Fineract. No new repository was cloned.

## Register

| Capability | NAC today | Competitor evidence | Phase 1 |
| --- | --- | --- | --- |
| Public menu | Existing and unchanged | Foodics and Simphony publish digital menus | Unchanged |
| Waiter POS, modifiers, courses, send | Existing | Foodics Black, Toast, Lightspeed | Search ranking, recent items, seat or whole table, hold that is not sent, out-of-stock button |
| Favorites and one-tap repeat of a previous check | Missing as a saved list | Common POS pattern, not separately verified per vendor | Recent items on the open check only |
| Guest CRM | Guest name and contact permission exist | SevenRooms states automatic profiles and spend | Recorded versus inferred visibility. Waiters do not see management notes. Not a full directory UI |
| Reservations, timeline, explained table fit | Existing `recommendTables` | SevenRooms and Foodics market waitlists and pacing | Unchanged. Recommendations still do not seat anyone |
| Kitchen, bar, dessert | Existing stations and delay marker | Toast expediter hold, Foodics KDS | Priority function for allergy, hold, and late tickets. Display still uses the existing delay marker |
| Upsell | Not a recommender | SevenRooms markets in-service upsells | Pairings require two recorded orders and skip unavailable or conflicting allergens. Nothing is added automatically |
| Revenue | Bills, payments, and the manager card exist | Foodics markets hourly and product reports | Summary refuses missing covers. RevPASH refuses unverified seats. No recipe profit |
| Forecast | Missing | Foodics markets inventory predictions | Mean of at least eight observations. Fewer observations stay insufficient. Synthetic runs are labeled |
| Automation | Service monitor and tasks exist | SevenRooms markets trigger messages | Draft rules can be previewed. Refunds, discounts, price changes, and payments are refused |
| Payments and e-invoicing | Simulated only | Foodics cites ZATCA | Not started |
| Inventory, recipes, purchasing | Production Food Bible is separate | Foodics, MarketMan, Restaurant365, Crunchtime are the usual category | Not started. No cost was invented |
| Guest marketing, SMS, deposits | Missing | SevenRooms and OpenTable-class products | Not started. No paid messaging |

## Differentiation to keep

NAC already separates branch data, refuses to turn a missing measurement into zero, and keeps finalized bill snapshots immutable. Those rules are stricter than a typical POS demo. The next advantage is one operating record that a waiter, kitchen, cashier, and manager can trust, with recommendations that explain their evidence.

## Not done in phase 1

Interactive pacing board, waitlist estimates, VIP arrival alerts in the host UI, remake and recall buttons, expediter firing, favorite-product administration, canonical CRM screens, hourly sales workspace, staffing recommendations, and Ask NAC rules. They remain planned. They are not present because this phase did not finish them.
