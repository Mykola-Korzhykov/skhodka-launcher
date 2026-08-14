import assert from "node:assert/strict";
import test from "node:test";
import { fetchLatestLauncher } from "../src/latest.js";

test("uses the Stable URL returned by the backend", async () => {
  const calls = [];
  const request = async (url) => {
    calls.push(url);
    return new Response(JSON.stringify({
      version: "0.5.0",
      platform: "windows",
      arch: "x86_64",
      url: "https://downloads.clearcode.agency/launcher/releases/0.5.0/setup.exe"
    }), { headers: { "content-type": "application/json" } });
  };

  await assert.doesNotReject(async () => {
    assert.deepEqual(await fetchLatestLauncher(request), {
      version: "0.5.0",
      url: "https://downloads.clearcode.agency/launcher/releases/0.5.0/setup.exe"
    });
  });
  assert.deepEqual(calls, ["/api/public/launcher/latest"]);
});

test("automatically follows changed Stable metadata", async () => {
  const request = async () => new Response(JSON.stringify({
    version: "0.6.0",
    platform: "windows",
    arch: "x86_64",
    url: "https://downloads.clearcode.agency/launcher/releases/0.6.0/setup.exe"
  }));

  assert.equal(
    (await fetchLatestLauncher(request)).url,
    "https://downloads.clearcode.agency/launcher/releases/0.6.0/setup.exe"
  );
});

test("rejects backend outages and invalid metadata", async () => {
  await assert.rejects(
    fetchLatestLauncher(async () => new Response("unavailable", { status: 503 })),
    /HTTP 503/
  );
  await assert.rejects(
    fetchLatestLauncher(async () => new Response(JSON.stringify({
      version: "0.5.0",
      platform: "windows",
      arch: "x86_64",
      url: "javascript:alert(1)"
    }))),
    /invalid/
  );
});
