/**
 * NAC-owned ingredient identities. UUID is the identity.
 * A human code is issued only for an explicit verified typed Foodics reference.
 * SKU and name never merge two records. Nothing created here is active.
 */

const FAMILIES = Object.freeze({
  ingredient: "NAC-I",
  preparation: "NAC-PR",
  supply: "NAC-S",
});

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function typedKey(recordType, nativeFoodicsId) {
  return `${recordType}:${nativeFoodicsId}`;
}

function nextCode(records, prefix) {
  let highest = 0;
  for (const record of records) {
    const match = new RegExp(`^${prefix}-(\\d+)$`).exec(record.humanCode || "");
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `${prefix}-${String(highest + 1).padStart(4, "0")}`;
}

export function createIngredientRegistry(existing = []) {
  const records = existing.map((record) => ({ ...record, active: false }));
  const byIdentity = new Map(records.map((record) => [typedKey(record.recordType, record.nativeFoodicsId), record]));

  return {
    records() {
      return [...byIdentity.values()].sort((left, right) => left.humanCode.localeCompare(right.humanCode));
    },
    propose(input = {}) {
      const prefix = FAMILIES[input.family];
      const identityReady = Boolean(prefix && input.recordType && input.nativeFoodicsId && input.verified === true && UUID_PATTERN.test(input.id || ""));
      if (!identityReady) {
        return { status: "unresolved", record: null, active: false };
      }
      const key = typedKey(input.recordType, input.nativeFoodicsId);
      const current = byIdentity.get(key);
      if (current) return { status: "existing", record: current, active: false };
      const record = {
        id: input.id,
        humanCode: nextCode([...byIdentity.values()], prefix),
        family: input.family,
        recordType: input.recordType,
        nativeFoodicsId: input.nativeFoodicsId,
        sku: input.sku || null,
        name: input.name || null,
        mappingStatus: "verified_reference",
        active: false,
      };
      byIdentity.set(key, record);
      return { status: "created", record, active: false };
    },
  };
}
