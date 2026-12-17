import { stagingPostDeployChecklist } from "../../../scripts/local-restaurant/staging-post-deploy-check.mjs";

const ca = `-----BEGIN CERTIFICATE-----
MII
-----END CERTIFICATE-----
`;

test("the staging checklist accepts the transaction pooler port 6543", () => {
  const env = {
    RESTAURANT_DATABASE_URL: "postgresql://nac_restaurant_api.tilzbcxvaehcgygqdzkx:secret@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres", // no-secrets-allow
    RESTAURANT_DATABASE_CA: ca.replace("MII", "MII"),
    SUPABASE_URL: "https://tilzbcxvaehcgygqdzkx.supabase.co",
    SUPABASE_ANON_KEY: "present",
    REACT_APP_SUPABASE_ANON_KEY: "present",
    FOODICS_WRITES: "off",
    GUEST_NOTIFICATIONS: "off",
    PAYMENTS: "simulated",
  };
  const names = Object.fromEntries(stagingPostDeployChecklist(env).map(([name, ok]) => [name, ok]));
  expect(names.pooler_port_6543).toBe(true);
  expect(names.pooler_host).toBe(true);
  expect(names.reject_unauthorized).toBe(true);
  expect(names.foodics_writes_off).toBe(true);
  expect(names.ca_subject).toBe(false);
  const transaction = {
    ...env,
    RESTAURANT_DATABASE_URL: env.RESTAURANT_DATABASE_URL.replace(":5432/", ":6543/"),
  };
  const accepted = Object.fromEntries(stagingPostDeployChecklist(transaction).map(([name, ok]) => [name, ok]));
  expect(accepted.pooler_port_6543).toBe(true);
  expect(accepted.database_url).toBeUndefined();
});
