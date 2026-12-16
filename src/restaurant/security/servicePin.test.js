import {
  enrollServicePin,
  enrollStaffPin,
  loginWithDevicePin,
  loginWithServicePin,
  managementGate,
  registerServiceDevice,
  revokeServiceSession,
  syncServiceStaff,
  verifyManagerPin,
} from "../../../scripts/local-restaurant/servicePinAuth.mjs";
import { managementLoginDecision, totpCode } from "./servicePin";

function memoryDb() {
  const tables = { devices: [], pins: [], sessions: [], audit: [] };
  const query = async (sql, params = []) => {
    if (sql.includes("restaurant_record_pin_failure")) {
      const row = tables.pins.find((item) => item.employee_id === params[0] && item.branch_id === params[1] && !item.revoked_at);
      if (!row) return { rows: [], rowCount: 0 };
      if (row.locked_until && new Date(row.locked_until).getTime() > new Date(params[2]).getTime()) return { rows: [], rowCount: 0 };
      row.failed_attempts += 1;
      row.locked_until = row.failed_attempts >= 5 ? new Date(new Date(params[2]).getTime() + 15 * 60 * 1000).toISOString() : null;
      return { rows: [{ failed_attempts: row.failed_attempts, locked_until: row.locked_until, locked: row.failed_attempts >= 5 }], rowCount: 1 };
    }
    if (sql.includes("restaurant_lookup_service_device")) {
      const device = tables.devices.find((row) => row.secret_hash === params[0] && !row.revoked_at);
      return { rows: device ? [{ branch_id: device.branch_id }] : [] };
    }
    if (sql.startsWith("insert into restaurant_service_devices")) {
      tables.devices.push({ branch_id: params[0], label: params[1], secret_hash: params[2], revoked_at: null });
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith("insert into restaurant_service_pins")) {
      const next = {
        employee_id: params[0], branch_id: params[1], role: params[2], pin_hash: params[3], pin_salt: params[4],
        failed_attempts: 0, locked_until: null, revoked_at: null,
      };
      const index = tables.pins.findIndex((row) => row.employee_id === next.employee_id);
      if (index >= 0) tables.pins[index] = next;
      else tables.pins.push(next);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("from restaurant_auth_audit")) {
      const attempts = tables.audit.filter((row) => row.branch_id === params[0] && row.employee_id === params[1] && row.event === "pin_rejected" && row.created_at > params[2]).length;
      return { rows: [{ attempts }] };
    }
    if (sql.startsWith("insert into restaurant_auth_audit")) {
      tables.audit.push({ branch_id: params[0], employee_id: params[1], event: "pin_rejected", created_at: new Date().toISOString() });
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("from restaurant_service_pins where branch_id")) {
      return { rows: tables.pins.filter((item) => item.branch_id === params[0] && !item.revoked_at) };
    }
    if (sql.includes("from restaurant_service_pins")) {
      const row = tables.pins.find((item) => item.employee_id === params[0] && item.branch_id === params[1]);
      return { rows: row ? [row] : [] };
    }
    if (sql.startsWith("update restaurant_service_pins")) {
      const row = tables.pins.find((item) => item.employee_id === params[0]);
      if (sql.includes("failed_attempts = $2")) {
        row.failed_attempts = params[1];
        row.locked_until = params[2];
      } else {
        row.failed_attempts = 0;
        row.locked_until = null;
      }
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith("insert into restaurant_service_sessions")) {
      tables.sessions.push({ token_hash: params[0], employee_id: params[1], branch_id: params[2], role: params[3], audience: "service", revoked_at: null });
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("restaurant_revoke_service_session")) {
      const row = tables.sessions.find((item) => item.token_hash === params[0] && !item.revoked_at);
      if (!row) return { rows: [], rowCount: 0 };
      row.revoked_at = new Date().toISOString();
      return { rows: [{ employee_id: row.employee_id, branch_id: row.branch_id }], rowCount: 1 };
    }
    throw new Error(`unexpected sql ${sql}`);
  };
  return { query, tables };
}

test("a service PIN cannot become a management session", async () => {
  const db = memoryDb();
  const device = await registerServiceDevice(db.query, { branchId: "khobar", label: "Pass" });
  await enrollServicePin(db.query, { employeeId: "synthetic-pin-manager", branchId: "khobar", role: "manager", pin: "246810" });
  const denied = await loginWithServicePin(db.query, {
    employeeId: "synthetic-pin-manager", pin: "000000", branchId: "khobar", deviceSecret: device.deviceSecret,
  });
  expect(denied.ok).toBe(false);
  expect(JSON.stringify(denied)).not.toContain("000000");
  expect(JSON.stringify(denied)).not.toContain("246810");
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await loginWithServicePin(db.query, {
      employeeId: "synthetic-pin-manager", pin: "111111", branchId: "khobar", deviceSecret: device.deviceSecret,
    });
  }
  const locked = await loginWithServicePin(db.query, {
    employeeId: "synthetic-pin-manager", pin: "246810", branchId: "khobar", deviceSecret: device.deviceSecret,
  });
  expect(locked.reason).toBe("pin_locked");
  const otherBranch = memoryDb();
  const otherDevice = await registerServiceDevice(otherBranch.query, { branchId: "riyadh", label: "Other" });
  await enrollServicePin(otherBranch.query, { employeeId: "synthetic-pin-waiter", branchId: "riyadh", role: "waiter", pin: "135790" });
  const crossed = await loginWithServicePin(otherBranch.query, {
    employeeId: "synthetic-pin-waiter", pin: "135790", branchId: "khobar", deviceSecret: otherDevice.deviceSecret,
  });
  expect(crossed.reason).toBe("device_forbidden");
  const accepted = memoryDb();
  const acceptedDevice = await registerServiceDevice(accepted.query, { branchId: "khobar", label: "Floor" });
  await enrollServicePin(accepted.query, { employeeId: "synthetic-pin-waiter", branchId: "khobar", role: "waiter", pin: "135790" });
  const session = await loginWithServicePin(accepted.query, {
    employeeId: "synthetic-pin-waiter", pin: "135790", branchId: "khobar", deviceSecret: acceptedDevice.deviceSecret,
  });
  expect(session.audience).toBe("service");
  expect(session.mfaVerified).toBe(false);
  expect(managementGate(session).reason).toBe("management_session_required");
  const revokedPin = accepted.tables.pins[0];
  revokedPin.revoked_at = new Date().toISOString();
  await expect(enrollServicePin(accepted.query, {
    employeeId: revokedPin.employee_id, branchId: "khobar", role: "waiter", pin: "135790",
  })).rejects.toThrow(/pin_revoked/);
  expect(accepted.tables.pins[0].revoked_at).toBeTruthy();
  const revoked = await revokeServiceSession(accepted.query, session.token);
  expect(revoked.ok).toBe(true);
  const again = await revokeServiceSession(accepted.query, session.token);
  expect(again.reason).toBe("session_not_active");
});

test("a five-digit PIN signs in the staff record on that device and locks the keypad", async () => {
  const db = memoryDb();
  const device = await registerServiceDevice(db.query, { branchId: "khobar", label: "Khobar iPad" });
  await enrollStaffPin(db.query, { employeeId: "staging-waiter", branchId: "khobar", role: "waiter", pin: "13579" });
  await enrollStaffPin(db.query, { employeeId: "staging-manager", branchId: "khobar", role: "manager", pin: "24680" });
  await expect(enrollStaffPin(db.query, { employeeId: "staging-other", branchId: "khobar", role: "cashier", pin: "13579" })).rejects.toThrow(/pin_in_use/);
  const synced = await syncServiceStaff(db.query, { deviceSecret: device.deviceSecret });
  expect(synced.users.map((row) => row.role)).toEqual(["manager", "waiter"]);
  expect(JSON.stringify(synced)).not.toContain("13579");
  const signed = await loginWithDevicePin(db.query, { pin: "13579", deviceSecret: device.deviceSecret });
  expect(signed).toMatchObject({ ok: true, role: "waiter", employeeId: "staging-waiter", audience: "service" });
  expect(JSON.stringify(signed)).not.toContain("13579");
  const other = await registerServiceDevice(db.query, { branchId: "riyadh", label: "Other" });
  const wrongDevice = await loginWithDevicePin(db.query, { pin: "13579", deviceSecret: other.deviceSecret });
  expect(wrongDevice.ok).toBe(false);
  const manager = await verifyManagerPin(db.query, { pin: "24680", deviceSecret: device.deviceSecret, branchId: "khobar" });
  expect(manager).toMatchObject({ ok: true, role: "manager" });
  const cashierPin = await verifyManagerPin(db.query, { pin: "13579", deviceSecret: device.deviceSecret, branchId: "khobar" });
  expect(cashierPin.reason).toBe("manager_pin_required");
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await loginWithDevicePin(db.query, { pin: "00000", deviceSecret: device.deviceSecret });
  }
  const locked = await loginWithDevicePin(db.query, { pin: "13579", deviceSecret: device.deviceSecret });
  expect(locked.reason).toBe("pin_locked");
  expect(JSON.stringify(locked)).not.toContain("13579");
});

test("a missing pin lookup column does not abort the login transaction", async () => {
  const db = memoryDb();
  const device = await registerServiceDevice(db.query, { branchId: "khobar", label: "Khobar iPad" });
  await enrollStaffPin(db.query, { employeeId: "staging-waiter", branchId: "khobar", role: "waiter", pin: "13579" });
  let open = true;
  const query = async (sql, params) => {
    if (sql === "savepoint staff_pin_lookup" || sql === "release savepoint staff_pin_lookup") return { rows: [] };
    if (sql === "rollback to savepoint staff_pin_lookup") {
      open = true;
      return { rows: [] };
    }
    if (!open) {
      const aborted = new Error("current transaction is aborted, commands ignored until end of transaction block");
      aborted.code = "25P02";
      throw aborted;
    }
    if (String(sql).includes("pin_lookup")) {
      open = false;
      const missing = new Error("column pin_lookup does not exist");
      missing.code = "42703";
      throw missing;
    }
    return db.query(sql, params);
  };
  const signed = await loginWithDevicePin(query, { pin: "13579", deviceSecret: device.deviceSecret });
  expect(signed).toMatchObject({ ok: true, role: "waiter", employeeId: "staging-waiter" });
  expect(open).toBe(true);
});

test("management login requires a second factor", () => {
  const at = Date.UTC(2026, 10, 21, 12, 0, 0);
  const secret = "synthetic-management-factor";
  expect(managementLoginDecision({ passwordAccepted: true, mfaCode: "000000", mfaSecret: secret, at }).reason).toBe("mfa_failed");
  expect(managementLoginDecision({ passwordAccepted: true, mfaCode: "", mfaSecret: "" }).reason).toBe("mfa_not_enrolled");
  const code = totpCode(secret, at);
  expect(managementLoginDecision({ passwordAccepted: true, mfaCode: code, mfaSecret: secret, at })).toMatchObject({
    ok: true, audience: "management", mfaVerified: true,
  });
});
