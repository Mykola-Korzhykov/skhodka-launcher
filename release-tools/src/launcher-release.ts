import { spawn } from "node:child_process";
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { launcherSelfUpdateSchema } from "@skhodka/shared";
import { hashFile, ROOT } from "./release.js";

const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

async function recursiveFiles(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  return (await Promise.all(entries.map(async (entry) => {
    const file = path.join(root, entry.name);
    return entry.isDirectory() ? recursiveFiles(file) : [file];
  }))).flat();
}

function run(command: string, args: string[], cwd: string) {
  return new Promise<void>((resolve, reject) => {
    const windows = process.platform === "win32";
    const child = spawn(windows ? "cmd.exe" : command, windows
      ? ["/d", "/s", "/c", [command, ...args].join(" ")]
      : args, {
      cwd,
      stdio: "inherit",
      env: process.env,
      shell: false
    });
    child.on("error", reject);
    child.on("exit", (code) => code === 0 ? resolve() : reject(new Error(`${command} завершился с кодом ${code}`)));
  });
}

async function setLauncherVersion(projectRoot: string, version: string) {
  const files = {
    package: path.join(projectRoot, "launcher", "package.json"),
    config: path.join(projectRoot, "launcher", "src-tauri", "tauri.conf.json"),
    cargo: path.join(projectRoot, "launcher", "src-tauri", "Cargo.toml")
  };
  const original = {
    package: await readFile(files.package, "utf8"),
    config: await readFile(files.config, "utf8"),
    cargo: await readFile(files.cargo, "utf8")
  };
  const packageJson = JSON.parse(original.package);
  const tauriConfig = JSON.parse(original.config);
  packageJson.version = version;
  tauriConfig.version = version;
  const cargo = original.cargo.replace(
    /(\[package\][\s\S]*?\nversion\s*=\s*")[^"]+(")/,
    `$1${version}$2`
  );
  await writeFile(files.package, `${JSON.stringify(packageJson, null, 2)}\n`);
  await writeFile(files.config, `${JSON.stringify(tauriConfig, null, 2)}\n`);
  await writeFile(files.cargo, cargo);
  return async () => {
    await Promise.all([
      writeFile(files.package, original.package),
      writeFile(files.config, original.config),
      writeFile(files.cargo, original.cargo)
    ]);
  };
}

export async function createLauncherRelease(version: string, development: boolean, projectRoot = ROOT) {
  if (!VERSION.test(version) || development !== version.includes("-")) {
    throw new Error("Версия или канал launcher release некорректны");
  }
  if (!process.env.TAURI_SIGNING_PRIVATE_KEY && !process.env.TAURI_SIGNING_PRIVATE_KEY_PATH) {
    throw new Error("TAURI_SIGNING_PRIVATE_KEY или TAURI_SIGNING_PRIVATE_KEY_PATH обязателен и должен храниться вне репозитория");
  }
  const restore = await setLauncherVersion(projectRoot, version);
  try {
    const args = ["run", "tauri:build", "-w", "launcher"];
    if (development) args.push("--", "--config", "src-tauri/tauri.dev.conf.json");
    await run("npm", args, projectRoot);
  } catch (error) {
    await restore();
    throw error;
  }

  const cargoTarget = process.env.CARGO_TARGET_DIR
    ? path.resolve(process.env.CARGO_TARGET_DIR)
    : path.join(projectRoot, "launcher", "src-tauri", "target");
  const bundleRoot = path.join(cargoTarget, "release", "bundle");
  const files = await recursiveFiles(bundleRoot);
  const signedInstallers = files.filter((file) =>
    (file.endsWith("-setup.exe") || file.endsWith(".msi")) && files.includes(`${file}.sig`)
  );
  const versionMatches = signedInstallers.filter((file) => file.includes(version));
  const installer = versionMatches.length === 1
    ? versionMatches[0]
    : versionMatches.length > 1
      ? (await Promise.all(versionMatches.map(async (file) => ({
          file,
          mtimeMs: (await stat(file)).mtimeMs
        })))).sort((left, right) => right.mtimeMs - left.mtimeMs)[0]?.file
      : signedInstallers.length === 1
        ? signedInstallers[0]
        : undefined;
  if (!installer) {
    throw new Error(`Tauri installer для версии ${version} и соответствующая .sig не найдены`);
  }
  const signature = (await readFile(`${installer}.sig`, "utf8")).trim();
  const output = path.join(projectRoot, "release-output", "launcher", version);
  const artifacts = path.join(output, "artifacts");
  await rm(output, { recursive: true, force: true });
  await mkdir(artifacts, { recursive: true });
  const filename = path.basename(installer);
  await cp(installer, path.join(artifacts, filename));
  await cp(`${installer}.sig`, path.join(artifacts, `${filename}.sig`));

  const baseUrl = development
    ? "http://localhost:8080/launcher/dev"
    : `${(process.env.LAUNCHER_DOWNLOAD_BASE_URL ?? "https://downloads.example.com/launcher/releases").replace(/\/$/, "")}/${version}`;
  const minimumVersion = process.env.LAUNCHER_MINIMUM_VERSION ?? version;
  const metadata = launcherSelfUpdateSchema.parse({
    version,
    latestVersion: version,
    minimumVersion,
    mandatory: false,
    channel: development ? "dev" : "stable",
    notes: process.env.LAUNCHER_RELEASE_NOTES ?? `Сходка Даунов Launcher ${version}`,
    pub_date: new Date().toISOString(),
    platforms: {
      "windows-x86_64": { url: `${baseUrl}/${encodeURIComponent(filename)}`, signature }
    }
  });
  await writeFile(path.join(output, "latest.json"), `${JSON.stringify(metadata, null, 2)}\n`);
  await writeFile(path.join(output, "checksums.json"), `${JSON.stringify({
    [filename]: { sha256: await hashFile(installer), size: (await stat(installer)).size },
    [`${filename}.sig`]: { sha256: await hashFile(`${installer}.sig`), size: (await stat(`${installer}.sig`)).size }
  }, null, 2)}\n`);

  const publish = development
    ? path.join(projectRoot, "release-published", "launcher", "dev")
    : path.join(projectRoot, "release-published", "launcher", "releases", version);
  await rm(publish, { recursive: true, force: true });
  await mkdir(publish, { recursive: true });
  await cp(path.join(output, "latest.json"), path.join(publish, "latest.json"));
  await cp(artifacts, publish, { recursive: true });
  return { output, metadata };
}

export async function promoteLauncherRelease(version: string, projectRoot = ROOT) {
  if (!VERSION.test(version) || version.includes("-")) throw new Error("Stable launcher требует production SemVer");
  const source = path.join(projectRoot, "release-output", "launcher", version, "latest.json");
  const metadata = launcherSelfUpdateSchema.parse(JSON.parse(await readFile(source, "utf8")));
  if (metadata.version !== version || metadata.channel !== "stable") {
    throw new Error("Launcher metadata не соответствует promoted версии");
  }
  const publishedArtifact = path.join(projectRoot, "release-published", "launcher", "releases", version);
  if (!(await stat(publishedArtifact).catch(() => null))?.isDirectory()) {
    throw new Error("Signed launcher artifacts не опубликованы");
  }
  const stable = path.join(projectRoot, "release-published", "launcher", "stable");
  await rm(stable, { recursive: true, force: true });
  await mkdir(stable, { recursive: true });
  await cp(source, path.join(stable, "latest.json"));
}
