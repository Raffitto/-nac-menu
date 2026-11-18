import {
  localDemoAccount,
  localDemoAccountByEmail,
  localDemoSessionAllowed,
} from "./localDemoAccess";

test("local demo accounts are the five synthetic Khobar roles", () => {
  expect(localDemoAccount("manager").email).toBe("manager.khobar@nac.test");
  expect(localDemoAccount("cashier").role).toBe("cashier");
  expect(localDemoAccount("manager", "riyadh")).toBeNull();
  expect(localDemoAccountByEmail("host.khobar@nac.test", "waiter")).toBeNull();
});

test("passwordless demo sessions stay on a loopback demo process", () => {
  const allowed = {
    demoEnabled: true,
    hostedPlatform: false,
    remoteAddress: "127.0.0.1",
    hostHeader: "127.0.0.1:4197",
    origin: "http://localhost:4196",
  };
  expect(localDemoSessionAllowed(allowed)).toBe(true);
  expect(localDemoSessionAllowed({ ...allowed, demoEnabled: false })).toBe(false);
  expect(localDemoSessionAllowed({ ...allowed, hostedPlatform: true })).toBe(false);
  expect(localDemoSessionAllowed({ ...allowed, remoteAddress: "203.0.113.8" })).toBe(false);
  expect(localDemoSessionAllowed({ ...allowed, hostHeader: "nac.example" })).toBe(false);
  expect(localDemoSessionAllowed({ ...allowed, origin: "https://preview.example" })).toBe(false);
  expect(localDemoSessionAllowed({ ...allowed, remoteAddress: "192.168.1.20", hostHeader: "192.168.1.20:4197", origin: "http://192.168.1.20:4196" })).toBe(false);
  expect(localDemoSessionAllowed({ ...allowed, lanEnabled: true, remoteAddress: "192.168.1.20", hostHeader: "192.168.1.20:4197", origin: "http://192.168.1.20:4196" })).toBe(false);
  expect(localDemoSessionAllowed({ ...allowed, lanEnabled: true, remoteAddress: "203.0.113.8", hostHeader: "203.0.113.8:4197" })).toBe(false);
  expect(localDemoSessionAllowed({ ...allowed, lanEnabled: true, remoteAddress: "172.15.0.4", hostHeader: "172.15.0.4:4197" })).toBe(false);
});
