import { z } from "zod";
import semver from "semver";

export const channelSchema = z.enum(["stable", "dev"]);
export type ReleaseChannel = z.infer<typeof channelSchema>;

const MANAGED_ROOTS = ["mods", "config", "resourcepacks", "shaderpacks", "versions", "libraries"] as const;
const MANAGED_ROOT_FILES = ["options.txt"] as const;

export function isSafeManagedPath(value: string): boolean {
  const normalized = value.replaceAll("\\", "/");
  if (normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) return false;
  const parts = normalized.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) return false;
  if (parts.length === 1 && MANAGED_ROOT_FILES.includes(parts[0] as typeof MANAGED_ROOT_FILES[number])) {
    return true;
  }
  return MANAGED_ROOTS.includes(parts[0] as typeof MANAGED_ROOTS[number]);
}

const safeManagedPath = z.string().min(1).max(512).refine(
  isSafeManagedPath,
  "Небезопасный путь управляемого файла"
);

export const manifestFileSchema = z.object({
  path: safeManagedPath,
  url: z.string().url(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  size: z.number().int().nonnegative(),
  required: z.boolean().default(true)
});

export const manifestSchema = z.object({
  build: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/),
  channel: channelSchema,
  minecraftVersion: z.literal("1.21.1"),
  javaMajorVersion: z.literal(21),
  fabricLoaderVersion: z.string().min(1),
  fabricApiVersion: z.string().min(1),
  minimumLauncherVersion: z.string().min(1),
  generatedAt: z.string().datetime(),
  files: z.array(manifestFileSchema)
});

export type LauncherManifest = z.infer<typeof manifestSchema>;
export type ManifestFile = z.infer<typeof manifestFileSchema>;

export const semverSchema = z.string().refine((value) => semver.valid(value) !== null, "Некорректная SemVer");
export const updaterPlatformSchema = z.object({
  url: z.string().url(),
  signature: z.string().min(16)
});
export const tauriUpdaterMetadataSchema = z.object({
  version: semverSchema,
  notes: z.string().max(20_000).optional(),
  pub_date: z.string().datetime().optional(),
  platforms: z.record(z.string(), updaterPlatformSchema).optional(),
  url: z.string().url().optional(),
  signature: z.string().min(16).optional()
}).refine(
  (value) => Boolean(value.platforms) || Boolean(value.url && value.signature),
  "Нужны static platforms или dynamic url/signature"
);
export const launcherSelfUpdateSchema = tauriUpdaterMetadataSchema.and(z.object({
  latestVersion: semverSchema,
  minimumVersion: semverSchema,
  mandatory: z.boolean(),
  channel: channelSchema
}));
export type LauncherSelfUpdate = z.infer<typeof launcherSelfUpdateSchema>;

export function compareVersions(left: string, right: string) {
  if (!semver.valid(left) || !semver.valid(right)) throw new Error("Некорректная SemVer");
  return semver.compare(left, right);
}

export function isMandatoryLauncherUpdate(current: string, minimum: string) {
  return compareVersions(current, minimum) < 0;
}

export const loginSchema = z.object({
  nickname: z.string().trim().min(3).max(32).regex(/^[A-Za-zА-Яа-яЁё0-9_ -]+$/),
  password: z.string().min(8).max(256)
});

export const registrationSchema = loginSchema.extend({
  confirmPassword: z.string().min(8).max(256)
}).refine((value) => value.password === value.confirmPassword, {
  path: ["confirmPassword"],
  message: "Пароли не совпадают"
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(8).max(256),
  newPassword: z.string().min(8).max(256)
});

export const refreshSchema = z.object({ refreshToken: z.string().min(20).max(2048) });
export const gameSessionValidationSchema = z.object({
  token: z.string().min(20).max(2048),
  accountUuid: z.string().uuid()
});

export interface ServerStatus {
  online: boolean;
  unavailable?: boolean;
  playersOnline: number;
  maxPlayers: number;
  ping: number | null;
  version: string | null;
  players?: string[];
  host: string;
  port: number;
  address: string;
}
