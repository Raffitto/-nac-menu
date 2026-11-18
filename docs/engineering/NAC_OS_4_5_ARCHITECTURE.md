# NAC OS 4.5 local infrastructure architecture

Read-only assessment of the local restaurant platform. Nothing in this document was deployed, purchased, or applied to production.

## What runs today

| Piece | Where it runs | Persistent process |
| --- | --- | --- |
| Guest menu and NAC admin | CRA dev server on port 4196, production build on Netlify | No. Each request is stateless. |
| Restaurant API | `node scripts/local-restaurant/server.mjs` on `127.0.0.1:4197` | Yes. The service monitor uses `setInterval` in this process. |
| PostgreSQL | Docker Postgres 16. The working database is the one named by `LOCAL_DB_NAME` on `LOCAL_DB_PORT`. | Yes. |
| Auth for the demo | In-memory bearer tokens when `LOCAL_RESTAURANT_DEMO=1` | Tokens die when the API process stops. |
| Auth for a hosted test | Supabase access token, described in `restaurant-hosted-api.md` | No extra process. The hosted function does not start the local server. |
| Events | Postgres `LISTEN` / `NOTIFY` on the local API | Yes. Hosted mode falls back to polling and does not hold a listen connection. |
| Foodics | Not connected for writes | No. |
| Payments | Simulated rows in Postgres | No external payment process. |

The API process depends on the Mac being on, Docker running, the env file `scripts/local-restaurant/.env`, and the synthetic grants in the local database. Those grants are not production accounts.

## Environment names

`LOCAL_RESTAURANT_DEMO`, `LOCAL_RESTAURANT_LAN`, `RESTAURANT_AUTH_MODE`, `LOCAL_DB_PORT`, `LOCAL_DB_NAME`, `LOCAL_DB_PASSWORD`, `LOCAL_API_ROLE_PASSWORD`, `LOCAL_DEV_PASSWORD`, `LOCAL_GUEST_TOKEN_SECRET`, `RESTAURANT_DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`.

Values are not listed here. `RESTAURANT_DATABASE_URL` and the database passwords must stay server-side.

## What cannot reliably run as an ordinary serverless request

- The 60-second service monitor. A Netlify function stops when the request ends and can run more than once. The local monitor uses one process and a Postgres advisory lock.
- A Postgres `LISTEN` connection. Hosted mode already refuses to hold one and uses polling instead.
- A backup that dumps and restores a database. That is a scheduled or manual job, not a web request.
- Any future background push sender. It is not implemented. It would also be a worker, not a page view.

The request API itself, menu reads, and the hosted restaurant function can stay on Netlify and Supabase. The existing hosted design is polling, one pooled connection, and a 20-second cutoff. That design does not include the monitor loop.

## Compatibility with current hosting

Netlify already builds this repository. Supabase already holds production NAC data and Auth. The local restaurant schema is not in `supabase/migrations`. Copying it there without review can collide with `restaurant_can`, branch helpers, and RLS.

This assessment did not open the Netlify or Supabase billing pages. It does not claim the current subscription has spare capacity for a new always-on worker or for the poll volumes in `restaurant-hosted-api.md`.

## Alternatives and list-price estimates

These are public list prices, not a quote and not a purchase.

| Option | Fits | Estimate |
| --- | --- | --- |
| Keep the monitor on the existing local Mac and Docker | Development only | No new service. The Mac must stay on. |
| One small Linux VM running the existing Node API and pointing at Supabase Postgres | The monitor and backups | About 5 to 15 USD a month for a small shared VM. Database stays on the current Supabase project if the owner approves the connection. |
| Supabase `pg_cron` calling a secured evaluate function once a minute | A slower monitor without a Node timer | Included only if the current Supabase plan already has cron. This does not replace `LISTEN`. |
| More Netlify function calls for staff polling | Visible staff screens | Uses the current Netlify plan until the included invocation quota is exceeded. The cost above the quota was not read from the account. |
| A paid push vendor | Background phone notifications | Not recommended. No vendor was added. |

The recommendation for a later owner decision is one small worker process for the monitor and backups, with Netlify still serving the website and Supabase still holding the reviewed database. Do not start that worker in production until the migration package is approved.
