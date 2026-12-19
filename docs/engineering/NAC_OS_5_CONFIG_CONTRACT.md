# NAC OS 5 configuration contract

Multi-tenant migration is not done. The application name stays NAC.

A future tenant onboarding record, once an owner approves it, can hold a display name, logo color, language, timezone, preparation threshold, notification policy, and service periods created inactive. Currency and tax stay effective-dated financial settings and must not rewrite existing bills. Stations belong to that tenant and are not copied from Khobar.

This phase does not create a tenant, does not rename the app, and does not write Khobar brand, currency, tax, or station rows. Sandbox execution writes `restaurant_sandbox_tasks` only. It does not create a live `restaurant_tasks` row and it does not send a notification. An automation cannot be set active without owner approval.
