import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import * as archiverModule from "archiver";
import { buildDefaultOptionsText } from "./default-options.js";
import { manifestSchema, type LauncherManifest } from "@skhodka/shared";

export const ROOT = path.resolve(import.meta.dirname, "../..");
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export async function hashFile(file: string) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

async function filesUnder(root: string, current = root): Promise<string[]> {
  const entries = await readdir(current, { withFileTypes: true }).catch(() => []);
  const nested = await Promise.all(entries.filter((entry) => !entry.name.startsWith(".")).map((entry) => {
    const absolute = path.join(current, entry.name);
    return entry.isDirectory() ? filesUnder(root, absolute) : [path.relative(root, absolute).replaceAll("\\", "/")];
  }));
  return nested.flat().sort();
}

async function zipDirectory(source: string, destination: string) {
  await mkdir(path.dirname(destination), { recursive: true });
  const output = createWriteStream(destination);
  const ZipArchive = (archiverModule as unknown as {
    ZipArchive: new (options: { zlib: { level: number } }) => import("archiver").Archiver
  }).ZipArchive;
  const archive = new ZipArchive({ zlib: { level: 9 } });
  archive.glob("**/*", { cwd: source, ignore: ["**/.*"] });
  archive.pipe(output);
  await Promise.all([
    new Promise<void>((resolve, reject) => output.on("close", resolve).on("error", reject)),
    archive.finalize()
  ]);
}

export async function createRelease(version: string, development: boolean, projectRoot = ROOT) {
  if (!VERSION.test(version)) throw new Error(`Некорректная версия: ${version}`);
  if (development !== version.includes("-")) {
    throw new Error(development ? "Dev-версия должна иметь суффикс, например -dev.1" : "Production-версия не должна иметь суффикс");
  }

  const input = path.join(projectRoot, "release-input");
  const output = path.join(projectRoot, "release-output", version);
  const clientInput = path.join(input, "client");
  const clientFiles = path.join(output, "client", "files");
  await rm(output, { recursive: true, force: true });
  await mkdir(clientFiles, { recursive: true });

  const baseUrl = development
    ? "http://localhost:8080/dev/files"
    : (process.env.PROD_DOWNLOAD_BASE_URL ?? "https://downloads.example.com/releases").replace(/\/$/, "") + `/${version}/files`;
  const files = [];
  for (const relative of await filesUnder(clientInput)) {
    if (relative === "options.txt") continue;
    const source = path.join(clientInput, relative);
    const destination = path.join(clientFiles, relative);
    await mkdir(path.dirname(destination), { recursive: true });
    await cp(source, destination);
    files.push({
      path: relative,
      url: `${baseUrl}/${relative.split("/").map(encodeURIComponent).join("/")}`,
      sha256: await hashFile(source),
      size: (await stat(source)).size,
      required: true
    });
  }

  const packPaths = (await filesUnder(path.join(clientInput, "resourcepacks")))
    .filter((name) => name.toLowerCase().endsWith(".zip"))
    .map((name) => path.join(clientFiles, "resourcepacks", name));
  const optionsPath = path.join(clientFiles, "options.txt");
  await writeFile(optionsPath, await buildDefaultOptionsText(packPaths));
  files.push({
    path: "options.txt",
    url: `${baseUrl}/${encodeURIComponent("options.txt")}`,
    sha256: await hashFile(optionsPath),
    size: (await stat(optionsPath)).size,
    required: true
  });
  files.sort((left, right) => left.path.localeCompare(right.path));

  const manifest: LauncherManifest = manifestSchema.parse({
    build: version,
    channel: development ? "dev" : "stable",
    minecraftVersion: "1.21.1",
    javaMajorVersion: 21,
    fabricLoaderVersion: process.env.FABRIC_LOADER_VERSION ?? "0.19.3",
    fabricApiVersion: process.env.FABRIC_API_VERSION ?? "0.116.15+1.21.1",
    minimumLauncherVersion: process.env.MINIMUM_LAUNCHER_VERSION ?? "0.1.0",
    generatedAt: new Date().toISOString(),
    files
  });
  await writeFile(path.join(output, "client", "manifest.json"), JSON.stringify(manifest, null, 2));

  const serverInput = path.join(input, "server");
  const serverZip = path.join(output, "server", `server-release-${version}.zip`);
  await zipDirectory(serverInput, serverZip);
  const checksums = {
    clientManifest: await hashFile(path.join(output, "client", "manifest.json")),
    serverPackage: await hashFile(serverZip)
  };
  await writeFile(path.join(output, "checksums.json"), JSON.stringify(checksums, null, 2));
  await writeFile(path.join(output, "release-info.json"), JSON.stringify({
    version, channel: manifest.channel, createdAt: new Date().toISOString(), promoted: false
  }, null, 2));

  if (development) {
    const published = path.join(projectRoot, "release-published", "dev");
    await rm(published, { recursive: true, force: true });
    await mkdir(path.dirname(published), { recursive: true });
    await cp(path.join(output, "client"), published, { recursive: true });
  } else {
    const publishedFiles = path.join(projectRoot, "release-published", "releases", version, "files");
    await rm(publishedFiles, { recursive: true, force: true });
    await mkdir(path.dirname(publishedFiles), { recursive: true });
    await cp(clientFiles, publishedFiles, { recursive: true });
  }
  return { output, manifest };
}

export async function promote(version: string, projectRoot = ROOT) {
  if (!VERSION.test(version) || version.includes("-")) throw new Error("Stable можно назначить только production-версии");
  const source = path.join(projectRoot, "release-output", version, "client");
  const manifest = manifestSchema.parse(JSON.parse(await readFile(path.join(source, "manifest.json"), "utf8")));
  if (manifest.build !== version || manifest.channel !== "stable") throw new Error("Манифест не соответствует версии");
  const destination = path.join(projectRoot, "release-published", "stable");
  await rm(destination, { recursive: true, force: true });
  await mkdir(destination, { recursive: true });
  await cp(path.join(source, "manifest.json"), path.join(destination, "manifest.json"));
  await writeFile(path.join(projectRoot, "release-output", version, "release-info.json"), JSON.stringify({
    version, channel: "stable", createdAt: manifest.generatedAt, promoted: true, promotedAt: new Date().toISOString()
  }, null, 2));
}

export async function verifyManifest(file: string) {
  return manifestSchema.parse(JSON.parse(await readFile(file, "utf8")));
}
