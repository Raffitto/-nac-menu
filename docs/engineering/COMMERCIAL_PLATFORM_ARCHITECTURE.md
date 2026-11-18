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

## Scale sketch

Costs are public list-price illustrations, not a quote. The owner's current invoices were not read.

| Locations | Shape | Illustrative monthly cost |
| --- | --- | --- |
| 1 | Shared app, smallest database, one worker | About 25–70 USD |
| 10 | Same app, a larger database, the same worker | About 70–200 USD |
| 100 | Separate database capacity and a second worker | About 300–900 USD |
| 1,000 | Several databases or a pooled cluster, workers by region | Several thousand USD, driven by database and support, not by one server per site |

Tenant backup is a database dump plus that tenant's configuration export. Restoring one tenant must not overwrite another tenant. The local backup script restores into a new database name and is the pattern to keep.

## Not built

Tenant signup, billing for subscriptions, menu import, employee invitations, hardware discovery, and per-tenant export. They are the next commercial milestones after Grand Unification chooses the production schema.
