import { compactSourceHealth, sourceHealthTone } from "./sourceHealthModel";

describe("sourceHealthModel", () => {
  test("uses the unified five-state Drive model", () => {
    expect(compactSourceHealth({ syncState: { label: "Up to Date" } }).label).toBe("Up to Date");
    expect(sourceHealthTone("Sync Failed")).toBe("danger");
    expect(sourceHealthTone("Synchronizing")).toBe("pending");
    expect(sourceHealthTone("Connected")).toBe("ok");
  });
});
