import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promoteLauncherRelease } from "./launcher-release.js";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "skhodka-launcher-release-"));
});
afterEach(async () => rm(root, { recursive: true, force: true }));

async function fixture(version = "0.3.0", channel = "stable") {
  const output = path.join(root, "release-output", "launcher", version);
  await mkdir(output, { recursive: true });
  await writeFile(path.join(output, "latest.json"), JSON.stringify({
    version,
    latestVersion: version,
    minimumVersion: "0.2.0",
    mandatory: false,
    channel,
    platforms: {
      "windows-x86_64": {
        url: `https://downloads.example.com/launcher/${version}.exe`,
        signature: "signed-minisign-content"
      }
    }
  }));
  await mkdir(path.join(root, "release-published", "launcher", "releases", version), { recursive: true });
}

describe("launcher promotion safety", () => {
  it("promotes only prepared signed stable metadata", async () => {
    await fixture();
    await promoteLauncherRelease("0.3.0", root);
    expect(JSON.parse(await readFile(
      path.join(root, "release-published", "launcher", "stable", "latest.json"), "utf8"
    )).version).toBe("0.3.0");
  });

  it("does not promote dev builds", async () => {
    await expect(promoteLauncherRelease("0.3.0-dev.1", root)).rejects.toThrow();
  });

  it("does not promote missing artifacts", async () => {
    await fixture();
    await rm(path.join(root, "release-published"), { recursive: true, force: true });
    await expect(promoteLauncherRelease("0.3.0", root)).rejects.toThrow("artifacts");
  });
});
