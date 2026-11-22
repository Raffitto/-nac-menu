# NAC OS 10 acceptance

Local only. The development database `nac_journey` was not reset. Milestone Nine remains on table 102 there.

## Disposable database

```bash
node scripts/local-restaurant/acceptance-database.mjs create nac_accept_m10
node scripts/local-restaurant/acceptance-database.mjs drop nac_accept_m10
```

`create` replays the 33 local steps with `--keep`, then applies `scripts/local-restaurant/seed.sql` and one synthetic Khobar kitchen station. The name must match `nac_accept_<suffix>`. `nac_journey` is refused.

Point the local API at it with `LOCAL_DB_NAME=nac_accept_m10` and restore `LOCAL_DB_NAME=nac_journey` afterward. The frontend stays on port 4197.

## Browser journey on nac_accept_m10

Guest Accept Ten, table 24. Host created the reservation, marked arrival, and seated. Waiter sent one Olives line at 1600 halalas. The send was first attempted with the browser network offline; it stayed in the device queue and wrote no kitchen row. After reconnect, one row existed. Manager routed it to Kitchen. Kitchen moved it to ready and then served. Cashier opened the bill, split it into two 800-halala checks, and recorded simulated cash and card payments. A 100-halala refund was recorded on the cash check. Host marked Left, the table entered cleaning, and Cleaning done cleared the hold.
