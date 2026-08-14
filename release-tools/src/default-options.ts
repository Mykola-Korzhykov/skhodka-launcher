import { createReadStream } from "node:fs";
import { basename } from "node:path";
import yauzl from "yauzl";

const MINECRAFT_1211_PACK_FORMAT = 34;
const DEFAULT_SERVER_HOST = process.env.MINECRAFT_HOST ?? "135.181.126.175";
const DEFAULT_SERVER_PORT = process.env.MINECRAFT_PORT ?? "25885";

type PackMeta = {
  pack?: {
    pack_format?: number;
    min_format?: number;
    max_format?: number;
    supported_formats?: number[] | { min_inclusive?: number; max_inclusive?: number };
  };
};

export function supportsPackFormat(meta: PackMeta, format: number): boolean {
  const pack = meta.pack;
  if (!pack) return false;
  if (pack.pack_format === format) return true;
  if (typeof pack.min_format === "number" && typeof pack.max_format === "number") {
    if (format >= pack.min_format && format <= pack.max_format) return true;
  }
  const supported = pack.supported_formats;
  if (supported && typeof supported === "object" && !Array.isArray(supported)) {
    const min = supported.min_inclusive;
    const max = supported.max_inclusive;
    if (typeof min === "number" && typeof max === "number") {
      return format >= min && format <= max;
    }
  }
  if (Array.isArray(supported)) {
    if (!supported.includes(format)) return false;
    if (typeof pack.pack_format === "number" && pack.pack_format > format) return false;
    return true;
  }
  return false;
}

async function readPackMcmeta(zipPath: string): Promise<PackMeta | null> {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true }, (error, zipfile) => {
      if (error || !zipfile) {
        reject(error ?? new Error(`Не удалось открыть ${zipPath}`));
        return;
      }
      let settled = false;
      const finish = (value: PackMeta | null) => {
        if (settled) return;
        settled = true;
        zipfile.close();
        resolve(value);
      };
      zipfile.readEntry();
      zipfile.on("entry", (entry) => {
        if (entry.fileName !== "pack.mcmeta") {
          zipfile.readEntry();
          return;
        }
        zipfile.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) {
            finish(null);
            return;
          }
          const chunks: Buffer[] = [];
          stream.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
          stream.on("end", () => {
            try {
              finish(JSON.parse(Buffer.concat(chunks).toString("utf8")) as PackMeta);
            } catch {
              finish(null);
            }
          });
          stream.on("error", () => finish(null));
        });
      });
      zipfile.on("end", () => finish(null));
      zipfile.on("error", (entryError) => reject(entryError));
    });
  });
}

export async function classifyResourcePack(zipPath: string) {
  try {
    const meta = await readPackMcmeta(zipPath);
    if (!meta) return "compatible" as const;
    return supportsPackFormat(meta, MINECRAFT_1211_PACK_FORMAT) ? "compatible" as const : "incompatible" as const;
  } catch {
    return "compatible" as const;
  }
}

export async function buildDefaultOptionsText(packZipPaths: string[]) {
  const compatible: string[] = [];
  const incompatible: string[] = [];
  for (const zipPath of packZipPaths.sort((left, right) => left.localeCompare(right, "en"))) {
    const id = `file/${basename(zipPath)}`;
    if ((await classifyResourcePack(zipPath)) === "incompatible") incompatible.push(id);
    else compatible.push(id);
  }
  const resourcePacks = ["vanilla", "fabric", ...compatible];
  const lines = [
    "version:3955",
    "lang:ru_ru",
    "guiScale:2",
    "soundCategory_music:0.0",
    `lastServer:${DEFAULT_SERVER_HOST}:${DEFAULT_SERVER_PORT}`,
    `resourcePacks:${JSON.stringify(resourcePacks)}`,
    `incompatibleResourcePacks:${JSON.stringify(incompatible)}`
  ];
  return `${lines.join("\n")}\n`;
}

export async function hashFileSimple(file: string) {
  const { createHash } = await import("node:crypto");
  const { pipeline } = await import("node:stream/promises");
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}
