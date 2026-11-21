# NAC OS 5.0 competitive capability register

Phase 1 of local development. This is not a claim that NAC matches any commercial platform. Competitor rows cite public pages read on 18 November 2026. They are marketing or help-center statements, not a hands-on product audit. No proprietary screens, copy, or assets were reproduced. No license was accepted. A further public-page check on 21 November 2026 is appended below and does not replace this phase 1 table.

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

Interactive pacing board, waitlist estimates, VIP arrival alerts in the host UI, remake and recall buttons, expediter firing, favorite-product administration, canonical CRM screens, hourly sales workspace, staffing recommendations, and Ask NAC rules. They remain planned. They are not present because this phase did not finish them. Later local status, where a phase 5 note is more specific, is in the 21 November section below.

## Check on 21 November 2026

This pass read public pages only. It is not a hands-on product audit. No terms page was accepted. No proprietary sentence, screen, price card, or sample dashboard was copied. A short paraphrase is the record.

Help-center steps are recorded as documented product behavior. Landing pages, press notes, and about pages are recorded as claims. A page that does not describe AI is not evidence that the product has no AI.

The extra platform in this pass is OpenTable, an established reservation and guest system. The 18 November register already cited it. This pass opened the current guest-relationship page again.

## Sources opened

Checked 21 November 2026.

| Product | Opened | What the page is |
| --- | --- | --- |
| Foodics | [What is Foodics AI?](https://help.foodics.com/hc/en-us/articles/17190003861276-What-is-Foodics-AI) | Help article, updated 6 May 2026. Mostly a product overview. |
| Foodics | [Forecast dashboards](https://help.foodics.com/hc/en-us/articles/22114135398684-What-are-Forecast-Dashboards-in-Foodics-AI) | Help article, updated 6 May 2026. Names two dashboards. |
| Foodics | [AI Analytics Agent](https://help.foodics.com/hc/en-us/articles/28556718307356-AI-Analytics-Agent-User-Guide) | Help article, updated 30 June 2026. Describes how the prompt is opened and what a table result can export. |
| Foodics | [KSA pricing](https://www.foodics.com/foodics-pricing-ksa/) | Pricing page. Lists Foodics AI on one published bundle. |
| SevenRooms | [Restaurant AI](https://sevenrooms.com/platform/artificial-intelligence/) | Marketing page. |
| SevenRooms | [Voice AI](https://sevenrooms.com/platform/voiceai/) | Marketing page. |
| SevenRooms | [31 March 2025 press note](https://sevenrooms.com/press/ai-features-responses-feedback-polish/) | Announcement. |
| Hamster POS | [Restaurant POS](https://www.hamsterpos.com/pos/restaurant) | Marketing page. The public name on the page is Hamster POS, not Hamster ERP. |
| Hamster POS | [Inventory](https://www.hamsterpos.com/pos/restaurant/inventory-management) | Marketing page. Includes a forecasting feature line. |
| TMBill | [Home](https://www.tmbill.com/) | Marketing page. Module list. |
| TMBill | [Products](https://www.tmbill.com/products/) | Marketing index. Analytics includes a forecasting line. |
| TMBill | [About](https://www.tmbill.com/about-us/) | Company narrative, including AI and ZATCA. |
| TMBill | [CRM and marketing](https://www.tmbill.com/products/restaurant-crm-software/) | Marketing page. Describes guest tools and an AI forecast. Sample figures on the page were not recorded. |
| Toast | [Toast IQ](https://pos.toasttab.com/products/toast-iq) | Marketing page. |
| Toast | [Toast IQ assistant](https://support.toasttab.com/en/article/Toast-IQ-Overview) | Support article, last updated 20 November 2026. |
| Toast | [Toast IQ agents](https://support.toasttab.com/en/article/Toast-IQ-Agents-Overview) | Support article, last updated 2 October 2026. Says early access. |
| OpenTable | [Guest relationship management](https://www.opentable.com/restaurant-solutions/products/relationship-management/) | Marketing page, including a plan FAQ. |

## Foodics

### Documented on the opened pages

The overview says Foodics AI is a web and mobile analytics product inside Foodics. It names drill-down, filters, axis changes, live dashboards, comparison across branches, products, order types, and categories, a report builder, and export to CSV, Excel, PNG, or PDF.

The forecast article names two dashboards. Inventory is described as category usage trends and a suggested prepare quantity from earlier guest traffic. Sales is described as orders per hour, an hourly forecast, the last 30 days, and the same 30 days a year earlier. The article does not state a minimum history or what the screen shows when history is missing.

The agent guide says the prompt sits on a Foodics AI tab, accepts English and Arabic in one thread, can start a new thread, keeps earlier threads, and offers a CSV download when a result is a table.

The KSA pricing page lists Foodics AI and BI analytics on the Advanced bundle. The two lower published bundles on that page do not list it. Prices were not copied.

### Marketing or packaging claims

The overview's language about predictive accuracy, a named forecasting engine, and replacing spreadsheets is positioning. It was not checked against a restaurant's data.

## SevenRooms

### Documented on the opened pages

No SevenRooms help article was found or opened. Click-level behavior was not verified. Nothing in this row is marked as confirmed product behavior.

### Marketing or announcement claims

The 31 March 2025 press note announces three features: drafted replies to email, text, and reviews; a weekly feedback summary; and cleanup of guest notes. Impact figures in that note are the company's own and were not checked.

The AI page and the Voice AI page also describe phone booking, changes, cancellations, common questions, deposits, handoff to a person, call recordings, a seating suggestion, note cleanup with a review step, guest context on the reservation, the pre-shift view, and the printed chit, plus drafted messages. Counts, percentages, and speed claims on those pages were not checked and are not repeated here.

## Hamster POS

### Name check

No official page titled Hamster ERP was opened. Search hits for a custom-software studio and an old unrelated name were not used. The restaurant product that was opened is Hamster POS. The page title places it in Lebanon. The terms page was not opened, and no license was accepted.

### Documented on the opened pages

Both opened pages are marketing pages, so the feature list is the vendor's claim rather than a walked-through procedure. The restaurant page lists inventory, a kitchen display, reservations and a queue, delivery-menu sync, a reports app, a kiosk, a driver map, table-side ordering, production, more than one location, and catering schedules.

The inventory page lists recipe quantities, stock movement, low-stock alerts, dish costing, suppliers and purchase orders, counts, batch and expiry tracking, and reorder points. It also says future stock can be forecast from past use, seasonality, and sales. The restaurant page uses similar forecasting language under production. Neither page describes a named assistant. That is not a finding that Hamster has no AI.

### Marketing claims

Client and location counts on the restaurant page are marketing. The forecasting lines do not state a method, a minimum history, or what happens when history is missing.

## TMBill

### Documented on the opened pages

No TMBill help procedure was opened, so module names below are the vendor's public catalogue, not a tested workflow.

The home page lists billing that continues offline, split bills, tax and discounts, mixed tenders, station tickets, a kitchen display with prep timers, recipe stock deduction, low-stock alerts, purchase orders, a kiosk, a QR menu that follows stock, delivery-app orders on one screen with optional auto-accept and status sent back, guest profiles with points and win-back offers, WhatsApp campaigns, reports, and accounting sync. The accounting line names Zoho, Tally, QuickBooks, and Odoo.

The products index puts forecasting and sales analysis under analytics.

The about page says AI, analytics, automation, and ZATCA work were added in the 2021–2023 period, and describes Saudi e-invoicing from the billing screen, with a later phase noted for 2025. Direct delivery connections are part of that company narrative.

### Marketing claims

The CRM page describes a guest directory, a wallet, loyalty tiers, WhatsApp segments, offers, and feedback that can alert a manager. A section says the AI predicts sales, kitchen load, and stock by outlet, hour, and item from that restaurant's sales, seasons, weekends, and events, and that the forecast updates during service. The same page's comparison table marks AI sales and inventory forecasting as included. Illustrated guest names, bills, and totals on that page are samples. They were not recorded as results. The page does not say what the forecast does when history is missing.

## Toast

### Documented on the opened pages

The assistant article, updated 20 November 2026, says Toast IQ opens from Toast Web or the Toast Now app. Seeing it requires a sales-report or labor-report permission. Other actions follow the user's existing permissions. It answers from that customer's Toast data. The article says the requested data goes to an enterprise model instance, is not used for general training, and is not mixed with another customer's data. A configuration change waits for confirmation before it is published. A marketing draft is not sent or scheduled by the assistant. Delivery-status questions are described for United States delivery-service customers. Catering setup through the assistant is described as unavailable on multi-location management accounts. The article says the assistant cannot be fully hidden for the whole account, that answers can be wrong, and that important answers should be checked. It also lists sales questions, tip explanations, front-of-house settings, kitchen routing and prep fields, modifier reporting, invoices when that permission already exists, menu visibility, and device troubleshooting.

The agents article, updated 2 October 2026, says agents are in early access. An agent runs on a schedule and sends a push or an email. Chat answers a question. An agent sends without a new question. Two agents per user per location are included. A digest always sends. An alert sends only when its condition is met. The library covers labor, voids and discounts, items marked unavailable, weather, online ordering left off, end-of-day figures, and a production quantity from recent same-day sales. The article says agents recommend and do not change Toast by themselves.

### Marketing claims

The product page says Toast IQ is included with Toast POS at no extra charge, and that it can recommend and, after confirmation, change items, stock, shifts, or upsells. It also says it will not change configuration without confirmation. Adoption counts and time-saved figures on that page are marketing. The page says results vary and that AI can be wrong.

## OpenTable

### Documented on the opened pages

The support article at `https://support.opentable.com/s/article/profeatures?language=en_US` did not load. It returned a loading shell and a CSS error. Help-center behavior was not verified.

The guest-relationship page is a marketing page. Its FAQ says essential guest profiles and review tools are on every plan, and that the Pro plan adds premium communications, memberships, AI guest insights, and AI-assisted review replies. That split is a statement on the marketing page.

### Marketing claims

The same page describes automatic profiles from OpenTable's diner network, visit and spend history, tags for regulars, high spenders, and lapsed guests, email and SMS, loyalty perks, a review inbox, keyword and sentiment grouping, and AI-drafted review replies. Network-size and sales-lift figures were not checked and are not repeated here.

## Pages not opened

These were seen in search or were already in the 18 November table. They were not opened on 21 November 2026.

- Foodics full-service, kitchen display, feature list, Foodics Black press note, and Qatar pricing.
- SevenRooms CRM, reservations, and blog pages. No help-center article was opened.
- Hamster terms, multi-location, accounting, home, and the portal. The terms page was left closed on purpose.
- TMBill solutions, integrations, demo, and the WhatsApp marketing site.
- Toast IQ Grow, the innovation hub, and the older course-pacing article.
- OpenTable platform, plans, and the support article that failed to load.
- Silver Hamster and other non-restaurant search hits.

## NAC intended differentiation

NAC's intended difference is one operating picture that service, kitchen, guest, and money can share, with a missing measurement left missing. A missing cover, verified seat count, recipe cost, reservation source, or service period stays missing. A local recommendation may explain the evidence it used. It does not turn a gap into zero and it does not treat a model answer as a count.

That is not a claim that Foodics, SevenRooms, Hamster POS, TMBill, Toast, or OpenTable lack AI. Their public pages describe assistants, forecasts, drafted messages, or seating suggestions. NAC's rule is narrower: an answer is usable only when the underlying record is real, and the screen says so when it is not.

The status below comes from `NAC_OS_5_ACCEPTANCE.md` and `NAC_OS_5_FINAL.md`. Those notes say the integrated local build is not a commercial release. The checks named there were not run again for this register.

### Local and tested

Browser, on the local integration in the final note:

- The public menu opened Dinner and Mains and showed one item price.
- The staff home showed the commercial workspace and locked restaurant settings. A stored token was rejected. A newly issued session was accepted.
- A wrong password was rejected. A Khobar manager asking for Riyadh was rejected. A revoked session was rejected on the next read.

Automated, with the limits in the acceptance note:

- A reservation time and duration can be saved. A move without a saved duration is refused. A saved overlap is refused. The reception screen does not drag a reservation.
- A verified seat count is stored as its own integer and is not copied from the operational estimate. No Khobar table was given a verified count in that check, so utilization is not surveyed.
- The pacing board says when an arrived guest is marked VIP. That is not a separate arrival banner.
- A ready item can be collected once. Delivery then uses the existing served step and adds no charge. A second collection is refused. Recall returns an uncollected ticket to queued. The expediter was not clicked on a live ticket.
- A remake is recorded at zero. Cancelling a priced item stays on the cashier path.
- Commercial totals and payment hours accept a from and to date. Item sales stay separate. There is no chart and no drill-down to a bill.
- A host can save guest search, history, allergies, and service-recovery text. The directory is still a list, not a full editor.
- A manager merge keeps one guest, moves reservations, retires the duplicate, and writes an audit row. Payments are not rewritten. No demo guest was merged.
- Repeating an item shows both prices and waits for an explicit add. The line is not sent.
- A cashier can move an item between open rounds. The waiter does not have that control.
- A new service period is stored inactive even if the request asks for active.
- An expedite or transfer that would change the stored price is rolled back.
- An automation rule cannot become active. Sandbox execution writes a sandbox row and does not create a live task.

### Planned

- Drag-and-drop seating, a full party journey in the browser, split payments re-checked in the browser, and live analytics totals on the stored staff session.
- Named service periods remain unconfigured. Reservation source remains unrecorded.
- Average check, spend per guest, and table turnover are not calculated. Covers are not joined to item sales, and completed turn times are not recorded. The card says why.
- A whole previous check is not one reorder action.
- Guest marketing, deposits, and paid messaging.
- Live payments and e-invoicing. The phase 1 register still marks these simulated or not started.
- Inventory, recipes, and purchasing as an operating module. The production Food Bible stays separate. No cost was invented here.
- Logo, language, and timezone on the interface. Allowed settings were not saved in that phase.
- A live autopilot notification on a device.
- Creating a tenant from an onboarding template.
- Grand Unification and the multi-tenant migration.
- Staffing recommendations and Ask NAC operating rules.
