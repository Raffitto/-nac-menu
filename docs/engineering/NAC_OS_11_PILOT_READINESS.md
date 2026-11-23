# NAC OS 11 staff-pilot readiness

Local only. This does not start a Khobar pilot. Foodics and SevenRooms stay the operational systems of record.

## Launch

The desk is `http://127.0.0.1:4196/?demo=1&restaurant-db=1`. The API is `http://127.0.0.1:4197`. Demo sign-in is loopback-only and stays off when the process is production, Netlify, or Supabase auth.

Synthetic Khobar accounts: manager, host, waiter, kitchen, and cashier at `*.khobar@nac.test`. They cannot switch the session to Riyadh.

## Kitchen sound

New queued tickets are remembered in `sessionStorage` under `nac-kds-alerted`. A refresh does not chime them again. Sound starts only after Enable ticket sound or Test sound. Mute stops further chimes. The display says `PILOT MODE — NOT A REAL FOOD PRODUCTION ORDER`. Nothing is sent to a kitchen printer.

## Settlement

A visit whose payments cover the charges finalizes the parent bill and closes paid, including when the money is on split checks. A short check blocks Left. A partial refund does not add that amount back to what the guest owes.

## Rollback

Stop the local API. Do not drop `nac_journey`. Disposable databases are only names matching `nac_accept_<suffix>`, removed with `node scripts/local-restaurant/acceptance-database.mjs drop <name>`.
