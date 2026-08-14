import { createHash, randomBytes } from "node:crypto";
import Fastify, { type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import sensible from "@fastify/sensible";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { status } from "minecraft-server-util";
import {
  gameSessionValidationSchema,
  isMandatoryLauncherUpdate,
  changePasswordSchema,
  loginSchema,
  registrationSchema,
  refreshSchema,
  type ServerStatus
} from "@skhodka/shared";
import { z } from "zod";
import { isGameSessionUsable } from "./session-policy.js";
import {
  resolveLauncherSelfUpdate,
  resolvePublicLauncherLatest
} from "./launcher-self-update.js";
import { isRegistrationConflict } from "./registration-policy.js";

const env = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().default(3000),
  HOST: z.string().default("0.0.0.0"),
  JWT_SECRET: z.string().min(32),
  SESSION_PEPPER: z.string().min(32),
  SERVER_INTEGRATION_SECRET: z.string().min(32),
  LAUNCHER_ORIGINS: z.string().default("http://localhost:1420,https://tauri.localhost,http://tauri.localhost"),
  RELEASE_BASE_URL: z.string().url().default("http://localhost:8080"),
  MINECRAFT_HOST: z.string().default("127.0.0.1"),
  MINECRAFT_PORT: z.coerce.number().int().min(1).max(65535).default(25565),
  STATUS_PLAYER_NAMES: z.enum(["true", "false"]).default("false")
  ,
  MANUAL_URL: z.preprocess((value) => value === "" ? undefined : value, z.string().url().optional()),
  DYNMAP_URL: z.preprocess((value) => value === "" ? undefined : value, z.string().url().optional()),
  LAUNCHER_STABLE_VERSION: z.string().optional(),
  LAUNCHER_STABLE_MINIMUM_VERSION: z.string().optional(),
  LAUNCHER_STABLE_URL_WINDOWS_X86_64: z.string().url().optional(),
  LAUNCHER_STABLE_SIGNATURE_WINDOWS_X86_64: z.string().min(16).optional(),
  LAUNCHER_DEV_VERSION: z.string().optional(),
  LAUNCHER_DEV_MINIMUM_VERSION: z.string().optional(),
  LAUNCHER_DEV_URL_WINDOWS_X86_64: z.string().url().optional(),
  LAUNCHER_DEV_SIGNATURE_WINDOWS_X86_64: z.string().min(16).optional()
}).parse(process.env);

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: env.DATABASE_URL })
});
const app = Fastify({
  logger: {
    redact: [
      "req.headers.authorization",
      "req.body.password",
      "req.body.currentPassword",
      "req.body.newPassword",
      "req.body.refreshToken",
      "req.body.token"
    ]
  }
});

await app.register(cors, { origin: env.LAUNCHER_ORIGINS.split(",").map((origin) => origin.trim()) });
await app.register(rateLimit, { global: false });
await app.register(sensible);

type AccessPayload = { sub: string; nickname: string };
const opaqueHash = (token: string) =>
  createHash("sha256").update(`${env.SESSION_PEPPER}:${token}`).digest("hex");
const issueAccess = (account: AccessPayload) =>
  jwt.sign(account, env.JWT_SECRET, { expiresIn: "15m", issuer: "skhodka-api" });
const issueRefresh = async (accountUuid: string) => {
  const token = randomBytes(48).toString("base64url");
  await prisma.refreshToken.create({
    data: { tokenHash: opaqueHash(token), accountUuid, expiresAt: new Date(Date.now() + 30 * 86400_000) }
  });
  return token;
};
const issueAuth = async (account: AccessPayload) => ({
  accessToken: issueAccess(account),
  refreshToken: await issueRefresh(account.sub),
  expiresIn: 900,
  account: { uuid: account.sub, nickname: account.nickname }
});
const MANUAL_MAX_BYTES = 512 * 1024;
const MANUAL_CACHE_MS = 5 * 60_000;
let manualCache: { content: string; updatedAt: string; expiresAt: number } | null = null;

async function loadManual() {
  if (!env.MANUAL_URL) throw app.httpErrors.serviceUnavailable("Мануал пока не настроен");
  if (manualCache && manualCache.expiresAt > Date.now()) return manualCache;
  const response = await fetch(env.MANUAL_URL, {
    headers: { accept: "text/markdown,text/plain;q=0.9" },
    signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok || !response.body) throw app.httpErrors.serviceUnavailable("Мануал временно недоступен");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MANUAL_MAX_BYTES) {
      await reader.cancel();
      throw app.httpErrors.payloadTooLarge("Файл мануала слишком большой");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  manualCache = {
    content,
    updatedAt: new Date().toISOString(),
    expiresAt: Date.now() + MANUAL_CACHE_MS
  };
  return manualCache;
}
const authenticate = async (request: FastifyRequest): Promise<AccessPayload> => {
  const value = request.headers.authorization;
  if (!value?.startsWith("Bearer ")) throw app.httpErrors.unauthorized();
  try {
    return jwt.verify(value.slice(7), env.JWT_SECRET, {
      issuer: "skhodka-api"
    }) as AccessPayload;
  } catch {
    throw app.httpErrors.unauthorized();
  }
};

app.get("/health", async () => ({ ok: true }));

app.post("/auth/register", { config: { rateLimit: { max: 3, timeWindow: "10 minutes" } } }, async (request, reply) => {
  const input = registrationSchema.parse(request.body);
  const existing = await prisma.account.findFirst({
    where: { nickname: { equals: input.nickname, mode: "insensitive" } },
    select: { uuid: true }
  });
  if (isRegistrationConflict(existing)) return reply.code(409).send({ error: "Этот никнейм уже занят" });
  try {
    const account = await prisma.account.create({
      data: {
        nickname: input.nickname,
        passwordHash: await argon2.hash(input.password, { type: argon2.argon2id })
      }
    });
    return reply.code(201).send(await issueAuth({ sub: account.uuid, nickname: account.nickname }));
  } catch (error) {
    if (isRegistrationConflict(null, error)) {
      return reply.code(409).send({ error: "Этот никнейм уже занят" });
    }
    throw error;
  }
});

app.post("/auth/login", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request, reply) => {
  const input = loginSchema.parse(request.body);
  const account = await prisma.account.findUnique({ where: { nickname: input.nickname } });
  if (!account || !account.enabled || !(await argon2.verify(account.passwordHash, input.password))) {
    return reply.code(401).send({ error: "Неверный никнейм или пароль" });
  }
  return issueAuth({ sub: account.uuid, nickname: account.nickname });
});

app.post("/auth/refresh", async (request, reply) => {
  const { refreshToken } = refreshSchema.parse(request.body);
  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash: opaqueHash(refreshToken) },
    include: { account: true }
  });
  if (!stored || stored.revokedAt || stored.expiresAt <= new Date() || !stored.account.enabled) {
    return reply.code(401).send({ error: "Сессия истекла" });
  }
  const nextToken = await prisma.$transaction(async (tx) => {
    await tx.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } });
    const token = randomBytes(48).toString("base64url");
    await tx.refreshToken.create({
      data: {
        tokenHash: opaqueHash(token),
        accountUuid: stored.accountUuid,
        expiresAt: new Date(Date.now() + 30 * 86400_000)
      }
    });
    return token;
  });
  return {
    accessToken: issueAccess({ sub: stored.account.uuid, nickname: stored.account.nickname }),
    refreshToken: nextToken,
    expiresIn: 900
  };
});

app.post("/auth/password", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request, reply) => {
  const user = await authenticate(request);
  const input = changePasswordSchema.parse(request.body);
  const account = await prisma.account.findUnique({ where: { uuid: user.sub } });
  if (!account?.enabled) return reply.code(401).send({ error: "Аккаунт отключён" });
  if (!(await argon2.verify(account.passwordHash, input.currentPassword))) {
    return reply.code(401).send({ error: "Неверный текущий пароль" });
  }
  await prisma.account.update({
    where: { uuid: account.uuid },
    data: { passwordHash: await argon2.hash(input.newPassword, { type: argon2.argon2id }) }
  });
  return { ok: true };
});

app.post("/auth/logout", async (request) => {
  const parsed = refreshSchema.safeParse(request.body);
  if (parsed.success) {
    await prisma.refreshToken.updateMany({
      where: { tokenHash: opaqueHash(parsed.data.refreshToken), revokedAt: null },
      data: { revokedAt: new Date() }
    });
  }
  return { ok: true };
});

app.get("/me", async (request, reply) => {
  const user = await authenticate(request);
  const account = await prisma.account.findUnique({ where: { uuid: user.sub } });
  if (!account?.enabled) return reply.code(401).send({ error: "Аккаунт отключён" });
  return { uuid: account.uuid, nickname: account.nickname };
});

app.post("/game/session", async (request, reply) => {
  const user = await authenticate(request);
  const account = await prisma.account.findUnique({ where: { uuid: user.sub } });
  if (!account?.enabled) return reply.code(401).send({ error: "Аккаунт отключён" });
  const token = randomBytes(48).toString("base64url");
  const expiresAt = new Date(Date.now() + 2 * 60_000);
  await prisma.gameSession.create({
    data: { tokenHash: opaqueHash(token), accountUuid: account.uuid, expiresAt }
  });
  return { token, accountUuid: account.uuid, nickname: account.nickname, expiresAt: expiresAt.toISOString() };
});

app.post("/game/session/validate", async (request, reply) => {
  if (request.headers["x-server-secret"] !== env.SERVER_INTEGRATION_SECRET) {
    return reply.code(401).send({ valid: false });
  }
  const input = gameSessionValidationSchema.parse(request.body);
  const record = await prisma.gameSession.findUnique({
    where: { tokenHash: opaqueHash(input.token) },
    include: { account: true }
  });
  if (!record || !isGameSessionUsable(record, input.accountUuid)) {
    return reply.code(401).send({ valid: false });
  }
  const consumed = await prisma.gameSession.updateMany({
    where: {
      id: record.id,
      consumedAt: null,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      account: { enabled: true }
    },
    data: { consumedAt: new Date() }
  });
  if (consumed.count !== 1) {
    return reply.code(401).send({ valid: false });
  }
  return { valid: true, accountUuid: record.account.uuid, nickname: record.account.nickname };
});

app.get("/launcher/manifest", async (request, reply) => {
  const query = z.object({ channel: z.enum(["stable", "dev"]).default("stable") }).parse(request.query);
  const url = `${env.RELEASE_BASE_URL}/${query.channel}/manifest.json`;
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  } catch {
    return reply.code(503).send({ error: "Манифест недоступен" });
  }
  if (!response.ok) {
    return reply.code(503).send({ error: "Манифест недоступен" });
  }
  const manifest = await response.json().catch(() => null);
  if (!manifest) {
    return reply.code(503).send({ error: "Манифест недоступен" });
  }
  return { url, channel: query.channel, manifest };
});

app.get("/launcher/content-config", async () => ({
  manualEnabled: Boolean(env.MANUAL_URL),
  dynmapUrl: env.DYNMAP_URL ?? null
}));

app.get("/launcher/manual", async (_request, reply) => {
  try {
    const manual = await loadManual();
    return { content: manual.content, updatedAt: manual.updatedAt };
  } catch (error) {
    if (error instanceof Error && "statusCode" in error) throw error;
    return reply.code(503).send({ error: "Мануал временно недоступен" });
  }
});

app.get("/launcher/version", async () => ({ latest: "0.1.0", minimum: "0.1.0" }));
app.get("/public/launcher/latest", async (_request, reply) => {
  const resolved = await resolvePublicLauncherLatest(env);
  if (!resolved.ok) {
    return reply.code(503).send({ error: "Метаданные Stable launcher не настроены" });
  }
  return resolved.body;
});
app.get("/launcher/self-update", async (request, reply) => {
  const query = z.object({
    currentVersion: z.string().default("0.0.0"),
    target: z.enum(["windows"]).default("windows"),
    arch: z.enum(["x86_64"]).default("x86_64")
  }).parse(request.query);
  const requested = request.headers["x-update-channel"];
  const channel = query.currentVersion.includes("-")
    ? "dev"
    : requested === "dev"
      ? "dev"
      : "stable";
  const resolved = await resolveLauncherSelfUpdate(channel, query.currentVersion, env);
  if (!resolved.ok) {
    return reply.code(503).send({ error: "Метаданные обновления не настроены" });
  }
  return resolved.body;
});
app.get("/releases/current", async (request) => {
  const query = z.object({ channel: z.enum(["stable", "dev"]).default("stable") }).parse(request.query);
  return { channel: query.channel, manifestUrl: `${env.RELEASE_BASE_URL}/${query.channel}/manifest.json` };
});

app.get("/server/status", async (): Promise<ServerStatus> => {
  const base = {
    host: env.MINECRAFT_HOST,
    port: env.MINECRAFT_PORT,
    address: `${env.MINECRAFT_HOST}:${env.MINECRAFT_PORT}`
  };
  try {
    const started = performance.now();
    const result = await status(env.MINECRAFT_HOST, env.MINECRAFT_PORT, { timeout: 3000 });
    return {
      ...base,
      online: true,
      playersOnline: result.players.online,
      maxPlayers: result.players.max,
      ping: Math.round(performance.now() - started),
      version: result.version.name,
      players: env.STATUS_PLAYER_NAMES === "true"
        ? result.players.sample?.map((player) => player.name)
        : undefined
    };
  } catch {
    return {
      ...base,
      online: false,
      unavailable: true,
      playersOnline: 0,
      maxPlayers: 0,
      ping: null,
      version: null
    };
  }
});

app.setErrorHandler((error, _request, reply) => {
  if (error instanceof z.ZodError) {
    return reply.code(400).send({ error: "Некорректные данные", details: error.issues });
  }
  app.log.error(error);
  const statusCode = error instanceof Error && "statusCode" in error &&
    typeof error.statusCode === "number" ? error.statusCode : 500;
  return reply.code(statusCode).send({
    error: statusCode < 500 && error instanceof Error ? error.message : "Внутренняя ошибка"
  });
});

await app.listen({ port: env.PORT, host: env.HOST });
