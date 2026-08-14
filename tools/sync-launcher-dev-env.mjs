import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const latestPath = path.join(root, "release-published", "launcher", "dev", "latest.json");
const envPath = path.join(root, ".env");

const latest = JSON.parse(readFileSync(latestPath, "utf8"));
const platform = latest.platforms?.["windows-x86_64"];
if (!platform?.url || !platform?.signature) {
  console.error("latest.json missing windows-x86_64 url/signature");
  process.exit(1);
}

const updates = {
  LAUNCHER_DEV_VERSION: latest.latestVersion ?? latest.version,
  LAUNCHER_DEV_MINIMUM_VERSION: latest.minimumVersion,
  LAUNCHER_DEV_URL_WINDOWS_X86_64: platform.url,
  LAUNCHER_DEV_SIGNATURE_WINDOWS_X86_64: platform.signature
};

let text = readFileSync(envPath, "utf8");
if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
const lines = text.split(/\r?\n/);
const keys = new Set(Object.keys(updates));
const out = [];
const seen = new Set();
for (const line of lines) {
  const m = line.match(/^([A-Z0-9_]+)=/);
  if (m && keys.has(m[1])) {
    out.push(`${m[1]}=${updates[m[1]]}`);
    seen.add(m[1]);
  } else {
    out.push(line);
  }
}
for (const key of keys) {
  if (!seen.has(key)) out.push(`${key}=${updates[key]}`);
}
writeFileSync(envPath, `${out.join("\n")}\n`, { encoding: "utf8" });
console.log("Synced LAUNCHER_DEV_* from release-published/launcher/dev/latest.json");
