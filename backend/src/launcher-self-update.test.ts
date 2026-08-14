import { describe, expect, it } from "vitest";
import {
  adjustDevMinimumVersion,
  isPlaceholderUpdaterValue,
  resolvePublicLauncherLatest,
  resolveLauncherSelfUpdate
} from "./launcher-self-update.js";

describe("adjustDevMinimumVersion", () => {
  it("lowers minimum to dev prerelease when env still points at stable", () => {
    expect(adjustDevMinimumVersion("0.1.0-dev.1", "0.1.0")).toBe("0.1.0-dev.1");
  });

  it("keeps stable minimum for stable dev latest", () => {
    expect(adjustDevMinimumVersion("0.2.0", "0.1.0")).toBe("0.1.0");
  });
});

describe("resolveLauncherSelfUpdate dev channel", () => {
  it("uses published metadata when env signature is placeholder", async () => {
    const root = new URL("../../", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1");
    const resolved = await resolveLauncherSelfUpdate("dev", "0.1.0-dev.1", {
      LAUNCHER_DEV_VERSION: "0.1.0-dev.1",
      LAUNCHER_DEV_MINIMUM_VERSION: "0.1.0",
      LAUNCHER_DEV_URL_WINDOWS_X86_64: "http://localhost:8080/launcher/dev/setup.exe",
      LAUNCHER_DEV_SIGNATURE_WINDOWS_X86_64: "REPLACE_WITH_SIG"
    }, root);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.body.minimumVersion).toBe("0.1.0-dev.1");
    expect(resolved.body.mandatory).toBe(false);
    expect(resolved.body.signature).not.toMatch(/^REPLACE/i);
  });

  it("does not change stable channel semantics", async () => {
    const resolved = await resolveLauncherSelfUpdate("stable", "0.1.0-dev.1", {
      LAUNCHER_STABLE_VERSION: "0.1.0",
      LAUNCHER_STABLE_MINIMUM_VERSION: "0.1.0",
      LAUNCHER_STABLE_URL_WINDOWS_X86_64: "http://example.com/a.exe",
      LAUNCHER_STABLE_SIGNATURE_WINDOWS_X86_64: "trusted-signature-content"
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.body.mandatory).toBe(true);
  });
});

describe("isPlaceholderUpdaterValue", () => {
  it("detects replace placeholders", () => {
    expect(isPlaceholderUpdaterValue("REPLACE_WITH_SIG")).toBe(true);
    expect(isPlaceholderUpdaterValue("real-signature")).toBe(false);
  });
});

describe("resolvePublicLauncherLatest", () => {
  it("returns only public Stable Windows download metadata", async () => {
    const resolved = await resolvePublicLauncherLatest({
      LAUNCHER_STABLE_VERSION: "0.4.2",
      LAUNCHER_STABLE_MINIMUM_VERSION: "0.3.0",
      LAUNCHER_STABLE_URL_WINDOWS_X86_64: "https://downloads.clearcode.agency/launcher/releases/0.4.2/setup.exe",
      LAUNCHER_STABLE_SIGNATURE_WINDOWS_X86_64: "trusted-signature-content"
    });

    expect(resolved).toEqual({
      ok: true,
      body: {
        version: "0.4.2",
        platform: "windows",
        arch: "x86_64",
        url: "https://downloads.clearcode.agency/launcher/releases/0.4.2/setup.exe"
      }
    });
    expect(JSON.stringify(resolved)).not.toContain("signature");
  });

  it("stays unavailable when Stable metadata is incomplete", async () => {
    await expect(resolvePublicLauncherLatest({
      LAUNCHER_STABLE_VERSION: "0.4.2"
    })).resolves.toEqual({ ok: false, reason: "missing" });
  });
});
