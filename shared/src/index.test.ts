import { describe, expect, it } from "vitest";
import {
  compareVersions,
  isMandatoryLauncherUpdate,
  launcherSelfUpdateSchema,
  manifestSchema,
  registrationSchema
} from "./index.js";

const valid = {
  build: "0.5.0",
  channel: "stable",
  minecraftVersion: "1.21.1",
  javaMajorVersion: 21,
  fabricLoaderVersion: "0.19.3",
  fabricApiVersion: "0.116.15+1.21.1",
  minimumLauncherVersion: "0.1.0",
  generatedAt: new Date().toISOString(),
  files: [{
    path: "mods/example.jar",
    url: "https://cdn.example.invalid/files/mods/example.jar",
    sha256: "a".repeat(64),
    size: 1,
    required: true
  }]
};

describe("manifestSchema", () => {
  it("accepts a valid manifest", () => {
    expect(manifestSchema.parse(valid).files).toHaveLength(1);
  });

  it("accepts managed root options.txt", () => {
    expect(manifestSchema.parse({
      ...valid,
      files: [{ ...valid.files[0], path: "options.txt" }]
    }).files[0]?.path).toBe("options.txt");
  });

  it.each(["../evil", "mods/../../Windows/System32/evil", "C:\\evil", "/mods/evil"])(
    "rejects unsafe path %s",
    (path) => expect(() => manifestSchema.parse({
      ...valid,
      files: [{ ...valid.files[0], path }]
    })).toThrow()
  );

  it("rejects malformed hashes", () => {
    expect(() => manifestSchema.parse({
      ...valid,
      files: [{ ...valid.files[0], sha256: "nope" }]
    })).toThrow();
  });
});

describe("launcher self-update", () => {
  it("compares stable and prerelease versions semantically", () => {
    expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0-dev.1", "1.0.0")).toBeLessThan(0);
  });

  it("marks versions below the minimum as mandatory", () => {
    expect(isMandatoryLauncherUpdate("0.2.9", "0.3.0")).toBe(true);
    expect(isMandatoryLauncherUpdate("0.3.0", "0.3.0")).toBe(false);
  });

  it("validates dynamic signed updater metadata", () => {
    expect(launcherSelfUpdateSchema.parse({
      version: "0.3.0",
      latestVersion: "0.3.0",
      minimumVersion: "0.2.0",
      mandatory: false,
      channel: "stable",
      url: "https://downloads.example.com/launcher.exe",
      signature: "trusted-signature-content"
    }).latestVersion).toBe("0.3.0");
  });

  it("rejects unsigned updater metadata", () => {
    expect(() => launcherSelfUpdateSchema.parse({
      version: "0.3.0",
      latestVersion: "0.3.0",
      minimumVersion: "0.2.0",
      mandatory: false,
      channel: "stable",
      url: "https://downloads.example.com/launcher.exe"
    })).toThrow();
  });
});

describe("registrationSchema", () => {
  it("accepts matching passwords and trims nickname", () => {
    expect(registrationSchema.parse({
      nickname: "  New_Player  ",
      password: "password123",
      confirmPassword: "password123"
    }).nickname).toBe("New_Player");
  });

  it("rejects mismatched passwords and invalid nicknames", () => {
    expect(() => registrationSchema.parse({
      nickname: "bad/name",
      password: "password123",
      confirmPassword: "different123"
    })).toThrow();
  });
});
