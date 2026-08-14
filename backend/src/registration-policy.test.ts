import { describe, expect, it } from "vitest";
import { isRegistrationConflict } from "./registration-policy.js";

describe("registration conflict policy", () => {
  it("rejects a nickname found by case-insensitive lookup", () => {
    expect(isRegistrationConflict({ uuid: "existing" })).toBe(true);
  });

  it("recognizes a concurrent Prisma unique constraint conflict", () => {
    expect(isRegistrationConflict(null, Object.assign(new Error("unique"), { code: "P2002" }))).toBe(true);
  });

  it("does not hide unrelated database errors", () => {
    expect(isRegistrationConflict(null, new Error("database offline"))).toBe(false);
  });
});
