# NAC OS 7.3 evidence API

Local only. Work reads `GET http://127.0.0.1:4197/evidence` with `Authorization: Bearer <session>`.

The session is a development login or a service PIN session. The role must be cashier, supervisor, manager, or administrator. Host, waiter, and kitchen receive `evidence_forbidden`. A missing token receives `sign_in_required`. `POST` receives `method_not_allowed`.

The response is `{ ok, writable: false, writes: 0, branchId, events }`. Each event has `sourceId`, `eventType`, `tenantId`, `branchId`, `employeeId`, `tableId`, `sessionId`, `orderId`, `itemId`, `occurredAt`, `serviceDate`, `financial`, `testMode`, `provenance`, `reversesId`, `identity`, and `inventory`. `financial.recognizedRevenue` is false. Simulated payments have `testMode: true` and source `restaurant_simulated`. Refunds and reversals keep `reversesId`. `inventory.stockDeducted` is false.

The route only runs `SELECT`. It reads reservations, sessions, order items, payments, and drawer entries for the session branch. It does not read guest names, phones, or PIN hashes.

Logout calls `restaurant_revoke_dev_session`. The next request with that token is rejected.

Work must not send financial writes to this route. Branch selection stays on the server session.
