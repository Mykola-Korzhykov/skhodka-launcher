import { describe, expect, it } from "vitest";
import { isMandatoryLauncherUpdate, launcherSelfUpdateSchema } from "@skhodka/shared";

describe("GET /launcher/self-update contract", () => {
  it("keeps mandatory logic independent from game versions", () => {
    expect(isMandatoryLauncherUpdate("0.1.0", "0.2.0")).toBe(true);
    expect(isMandatoryLauncherUpdate("0.2.0", "0.2.0")).toBe(false);
  });

  it("rejects metadata without an updater signature", () => {
    expect(() => launcherSelfUpdateSchema.parse({
      version: "0.2.0",
      latestVersion: "0.2.0",
      minimumVersion: "0.1.0",
      mandatory: false,
      channel: "stable",
      url: "https://downloads.example.com/launcher.exe"
    })).toThrow();
  });
});
