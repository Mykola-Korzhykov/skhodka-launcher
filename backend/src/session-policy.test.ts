import { describe, expect, it } from "vitest";
import { isGameSessionUsable, type SessionRecord } from "./session-policy.js";

const now = new Date("2026-08-13T17:00:00Z");
const valid: SessionRecord = {
  accountUuid: "11111111-1111-4111-8111-111111111111",
  expiresAt: new Date("2026-08-13T17:02:00Z"),
  consumedAt: null,
  revokedAt: null,
  account: { enabled: true }
};

describe("game session replay and expiry policy", () => {
  it("accepts an unused matching session before expiry", () => {
    expect(isGameSessionUsable(valid, valid.accountUuid, now)).toBe(true);
  });

  it("rejects consumed replay, expiry and UUID mismatch", () => {
    expect(isGameSessionUsable({ ...valid, consumedAt: now }, valid.accountUuid, now)).toBe(false);
    expect(isGameSessionUsable({ ...valid, expiresAt: now }, valid.accountUuid, now)).toBe(false);
    expect(isGameSessionUsable(valid, "22222222-2222-4222-8222-222222222222", now)).toBe(false);
  });
});
