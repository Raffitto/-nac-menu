# Commercial platform architecture

This is a design for a future product that restaurants can buy. The brand is still NAC in this repository. No tenant database was created and no customer was provisioned.

## Principles

One codebase serves every restaurant. A restaurant is a tenant. A tenant has one or more branches. Generic ordering, kitchen, and reservation code must not mention Khobar, Riyadh, Jeddah, or NAC. Those names stay in brand configuration and local demo data.

The current local database is a single-restaurant development database. Moving it to a tenant schema is part of Grand Unification, which has not started.

## Isolation

Every operational row keeps `tenant_id` and `branch_id` in the future schema. Today only `branch_id` exists. A request sets the branch inside the transaction. The application role does not bypass row-level security. A user with two branches must present the branch that matches a grant. The client does not choose a branch it has not been granted.

Guest profiles, payments, and favorites follow the same branch. A waiter does not receive management notes, phone numbers, or spend.

## What is configurable later

| Area | Future setting | Today |
| --- | --- | --- |
| Brand | Name, colors, logo, guest-facing language | NAC visual identity remains |
| Tax | Rate, inclusive or exclusive, currency | Inclusive VAT at 15 percent, SAR, integer halalas |
| Modules | Subscription flags per tenant and branch | Feature flags default off for production |
| Menu | Import of the tenant's own catalogue | NAC menu data used by the demo |
| Floor | A template plus the restaurant's own plan | Khobar plan is demo data |
| Stations | Kitchen, bar, dessert, plus inactive subdivisions | Three stations exist |

## Onboarding target

These times exclude government approvals and installing printers or terminals.

| Restaurant | Target | What must already exist |
| --- | --- | --- |
| Small café | 5–15 minutes | A menu file, one tax rate, one user |
| Small restaurant | 15–30 minutes | Menu, floor sketch, staff list |
| Full service | 30–90 minutes | Courses, stations, sections, reservation hours |
| Complex | 1–3 hours | Several brands or rooms, many staff roles |

The product should invite employees by email, import a menu, apply a floor template, and print table codes. Hardware discovery is not built. A missing printer must not block taking an order on screen.

## Deployment

Cloud-only is the default. The website and request API can stay on a serverless host. The database is managed Postgres. A persistent worker is required for monitors, backups, and any future push sender. That worker is shared across tenants. It is not a server in each restaurant.

An optional edge box can cache the menu and queue tickets if the shop's internet fails. It is not required to open the product. Orders still commit only when the database accepts them. No offline payment is allowed.

## Workload assumptions

These are design assumptions. They are not measurements from a production restaurant.

A small café is assumed to send under 2 orders a minute at peak, keep one year of tickets, and run backups nightly. A high-volume restaurant is assumed to send under 20 orders a minute at peak. Notification delivery is a queue on the shared worker. Bandwidth is menu images plus ticket updates, not video. Storage growth is orders, payments, and uploaded menus. None of those rates were measured here.

Fixed cost is the shared application, the smallest database, and one worker. Per-customer cost is added database storage, backup retention, and support. An edge box is optional and is not included in the cloud price.

| Scenario | Assumed peak | Database | Worker |
| --- | --- | --- | --- |
| One café | Under 2 orders a minute | Smallest shared database | Shared |
| One high-volume restaurant | Under 20 orders a minute | Same database, more storage | Shared |
| Four branches | One company, four isolated branches | One database, branch row security | Shared |
| Ten restaurants | Independent companies | Larger database, still one worker | Shared |
| One hundred locations | Mixed companies | Separate database capacity | Second worker |
| One thousand locations | Regional | Pooled or split databases | Workers by region |

## Scale sketch

Costs are public list-price illustrations, not a quote. The owner's current invoices were not read.

| Locations | Shape | Illustrative monthly cost |
| --- | --- | --- |
| 1 | Shared app, smallest database, one worker | About 25–70 USD |
| 10 | Same app, a larger database, the same worker | About 70–200 USD |
| 100 | Separate database capacity and a second worker | About 300–900 USD |
| 1,000 | Several databases or a pooled cluster, workers by region | Several thousand USD, driven by database and support, not by one server per site |

Tenant backup is a database dump plus that tenant's configuration export. Restoring one tenant must not overwrite another tenant. The local backup script restores into a new database name and is the pattern to keep.

## Local measurement

On 18 November 2026, 20 concurrent requests to the local demo `/health` on this Mac finished with a median of 16 ms and a maximum of 30 ms. None failed. That measures an empty health query against Docker on one laptop. It does not measure ordering, a cloud region, or a thousand restaurants.

The entry subscription target of about 200 SAR a month can cover a shared application, a small database allocation, and a share of one worker for a café. It does not cover a dedicated server, a payment acquirer, SMS, or a support person per restaurant. Those stay variable costs. The figures in the scale table remain illustrations, not invoices.

## SaaS readiness at NAC OS 5.1

The product can be described to a future customer. It cannot be provisioned for one.

| Requirement | State |
| --- | --- |
| Independent brand | Not selected. The interface still says NAC. |
| Company and branches | Branch id exists. A company or tenant id does not. |
| Subscription modules | Flags exist and default off. There is no billing account for the software subscription. |
| Templates | Documented for café, bakery, quick service, casual, fine dining, groups, and delivery kitchens. None can be applied to a new database. |
| Currency and tax | SAR and inclusive 15 percent VAT are code assumptions. A future tax row does not rewrite bills. |
| Language | English and Arabic exist on the public menu. They are not a tenant setting. |
| Hardware | Not discovered. A missing printer must not block an on-screen order. |
| Cloud | Netlify plus a managed Postgres database and one shared worker is the default sketch. |
| Edge | Optional. Not required to open. No offline payment. |
| Export | Not built. A tenant export must not include another tenant. |
| Support | Not staffed. The 200 SAR entry price cannot include a dedicated person or a server per site. |

Measured locally on 21 November 2026: twenty staff reads had a median of 144 ms on this Mac. That is not a cloud or a thousand-site measurement.

## NAC-specific assumptions still in the software

The brand name in the interface is NAC. Displayed currency is SAR. Inclusive VAT is 15 percent, rounded half-up in halalas, inside the billing code. Khobar floor geometry and the three recorded stations are restaurant data, not a template applied to a new company. Guest ordering flags for Khobar are explicit local rows. Owner emails are a fixed list. These were not rewritten in phase 3. A future tenant must not inherit them by default.

## SaaS readiness still open

The product can be sold only after a tenant id exists on every operational table and a restaurant can be created without a code change. That migration is planned with Grand Unification and is not started.

Still missing, and not measured here: a per-tenant database size, a real peak order rate, SMS or WhatsApp cost, card-acquirer fees, and support time per restaurant. The 200 SAR entry target remains a design aim for shared cloud capacity. It does not include those variable costs.

Hardware discovery, offline ticket printing, and a guest data export are specified as later modules. An order must still commit only when the database accepts it.

## Not built

Tenant signup, billing for subscriptions, menu import, employee invitations, hardware discovery, and per-tenant export. They are the next commercial milestones after Grand Unification chooses the production schema.
