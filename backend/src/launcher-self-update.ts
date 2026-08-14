import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  compareVersions,
  isMandatoryLauncherUpdate,
  launcherSelfUpdateSchema,
  type LauncherSelfUpdate
} from "@skhodka/shared";

const PLACEHOLDER = /^(replace|REPLACE)/i;

export type LauncherSelfUpdateEnv = {
  LAUNCHER_STABLE_VERSION?: string;
  LAUNCHER_STABLE_MINIMUM_VERSION?: string;
  LAUNCHER_STABLE_URL_WINDOWS_X86_64?: string;
  LAUNCHER_STABLE_SIGNATURE_WINDOWS_X86_64?: string;
  LAUNCHER_DEV_VERSION?: string;
  LAUNCHER_DEV_MINIMUM_VERSION?: string;
  LAUNCHER_DEV_URL_WINDOWS_X86_64?: string;
  LAUNCHER_DEV_SIGNATURE_WINDOWS_X86_64?: string;
};

export type PublicLauncherLatest = {
  version: string;
  platform: "windows";
  arch: "x86_64";
  url: string;
};

export function isPlaceholderUpdaterValue(value: string | undefined) {
  return !value || PLACEHOLDER.test(value.trim());
}

/** Dev prereleases are semver-less than the matching stable tag (e.g. 0.1.0-dev.1 < 0.1.0). */
export function adjustDevMinimumVersion(latestVersion: string, minimumVersion: string) {
  if (!latestVersion.includes("-")) return minimumVersion;
  try {
    if (compareVersions(latestVersion, minimumVersion) < 0) return latestVersion;
  } catch {
    return minimumVersion;
  }
  return minimumVersion;
}

async function loadPublishedDevMetadata(projectRoot: string) {
  const file = path.join(projectRoot, "release-published", "launcher", "dev", "latest.json");
  try {
    const raw = JSON.parse(await readFile(file, "utf8"));
    return launcherSelfUpdateSchema.parse(raw);
  } catch {
    return null;
  }
}

function platformFromPublished(meta: LauncherSelfUpdate) {
  const entry = meta.platforms?.["windows-x86_64"];
  if (entry) return { url: entry.url, signature: entry.signature };
  if (meta.url && meta.signature) return { url: meta.url, signature: meta.signature };
  return null;
}

export async function resolveLauncherSelfUpdate(
  channel: "stable" | "dev",
  currentVersion: string,
  env: LauncherSelfUpdateEnv,
  projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
) {
  const isDev = channel === "dev";
  let latestVersion = isDev ? env.LAUNCHER_DEV_VERSION : env.LAUNCHER_STABLE_VERSION;
  let minimumVersion = isDev ? env.LAUNCHER_DEV_MINIMUM_VERSION : env.LAUNCHER_STABLE_MINIMUM_VERSION;
  let url = isDev ? env.LAUNCHER_DEV_URL_WINDOWS_X86_64 : env.LAUNCHER_STABLE_URL_WINDOWS_X86_64;
  let signature = isDev
    ? env.LAUNCHER_DEV_SIGNATURE_WINDOWS_X86_64
    : env.LAUNCHER_STABLE_SIGNATURE_WINDOWS_X86_64;

  if (isDev) {
    const published = await loadPublishedDevMetadata(projectRoot);
    if (published) {
      if (!latestVersion) latestVersion = published.latestVersion;
      if (!minimumVersion) minimumVersion = published.minimumVersion;
      const platform = platformFromPublished(published);
      if (platform && (isPlaceholderUpdaterValue(signature) || isPlaceholderUpdaterValue(url))) {
        url = platform.url;
        signature = platform.signature;
      }
      if (isPlaceholderUpdaterValue(minimumVersion) || !minimumVersion) {
        minimumVersion = published.minimumVersion;
      }
    }
    if (latestVersion && minimumVersion) {
      minimumVersion = adjustDevMinimumVersion(latestVersion, minimumVersion);
    }
  }

  if (!latestVersion || !minimumVersion || !url || !signature) {
    return { ok: false as const, reason: "missing" };
  }
  if (isPlaceholderUpdaterValue(signature)) {
    return { ok: false as const, reason: "unsigned" };
  }

  const mandatory = isMandatoryLauncherUpdate(currentVersion, minimumVersion);
  return {
    ok: true as const,
    body: {
      version: latestVersion,
      latestVersion,
      minimumVersion,
      mandatory,
      channel,
      pub_date: new Date().toISOString(),
      notes: `Обновление лаунчера ${latestVersion}`,
      url,
      signature
    }
  };
}

export async function resolvePublicLauncherLatest(env: LauncherSelfUpdateEnv) {
  const resolved = await resolveLauncherSelfUpdate("stable", "0.0.0", env);
  if (!resolved.ok) return resolved;

  return {
    ok: true as const,
    body: {
      version: resolved.body.latestVersion,
      platform: "windows",
      arch: "x86_64",
      url: resolved.body.url
    } satisfies PublicLauncherLatest
  };
}

