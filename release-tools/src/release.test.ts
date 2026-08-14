import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { createRelease, hashFile } from "./release.js";

let projectRoot: string;
let fixture: string;

beforeEach(async () => {
  projectRoot = await mkdtemp(path.join(os.tmpdir(), "skhodka-release-test-"));
  fixture = path.join(projectRoot, "release-input", "client", "mods", "fixture.jar");
});

afterEach(async () => {
  await rm(projectRoot, { recursive: true, force: true });
});

describe("release generation", () => {
  it("calculates SHA-256", async () => {
    await mkdir(path.dirname(fixture), { recursive: true });
    await writeFile(fixture, "abc");
    expect(await hashFile(fixture)).toBe(createHash("sha256").update("abc").digest("hex"));
  });

  it("scans client files and publishes a dev manifest", async () => {
    await mkdir(path.dirname(fixture), { recursive: true });
    await mkdir(path.join(projectRoot, "release-input", "server", "mods"), { recursive: true });
    await writeFile(fixture, "mod");
    const { manifest } = await createRelease("0.5.0-dev.1", true, projectRoot);
    expect(manifest.files[0]?.path).toBe("mods/fixture.jar");
    expect(JSON.parse(await readFile(
      path.join(projectRoot, "release-published", "dev", "manifest.json"), "utf8"
    )).build).toBe("0.5.0-dev.1");
  });
});
