import {
  launcherSelfUpdateSchema,
  manifestSchema,
  type LauncherManifest,
  type ServerStatus
} from "@skhodka/shared";
import { ZodError } from "zod";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3000";

function formatRequestError(cause: unknown): string {
  if (cause instanceof ZodError) {
    return cause.issues
      .map((issue) => issue.message)
      .filter((message, index, messages) => messages.indexOf(message) === index)
      .join(". ");
  }
  if (cause instanceof Error) return cause.message;
  return "Не удалось завершить обновление. Предыдущая версия сохранена.";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body !== undefined && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
  return body as T;
}

export type Auth = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  account: { uuid: string; nickname: string };
};

export { formatRequestError };

export const api = {
  login: (nickname: string, password: string) =>
    request<Auth>("/auth/login", { method: "POST", body: JSON.stringify({ nickname, password }) }),
  register: (nickname: string, password: string, confirmPassword: string) =>
    request<Auth>("/auth/register", {
      method: "POST",
      body: JSON.stringify({ nickname, password, confirmPassword })
    }),
  refresh: (refreshToken: string) =>
    request<Omit<Auth, "account">>("/auth/refresh", {
      method: "POST", body: JSON.stringify({ refreshToken })
    }),
  logout: (refreshToken: string) =>
    request("/auth/logout", { method: "POST", body: JSON.stringify({ refreshToken }) }),
  me: (accessToken: string) =>
    request<{ uuid: string; nickname: string }>("/me", {
      headers: { authorization: `Bearer ${accessToken}` }
    }),
  status: () => request<ServerStatus>("/server/status"),
  contentConfig: () => request<{ manualEnabled: boolean; dynmapUrl: string | null }>("/launcher/content-config"),
  manual: () => request<{ content: string; updatedAt: string }>("/launcher/manual"),
  selfUpdate: async (currentVersion: string, channel: "stable" | "dev") =>
    launcherSelfUpdateSchema.parse(await request(
      `/launcher/self-update?currentVersion=${encodeURIComponent(currentVersion)}&target=windows&arch=x86_64`,
      { headers: { "x-update-channel": channel } }
    )),
  manifest: async (channel: "stable" | "dev") => {
    const body = await request<{ url: string; manifest: unknown }>(`/launcher/manifest?channel=${channel}`);
    const parsed = manifestSchema.safeParse(body.manifest);
    if (!parsed.success) throw parsed.error;
    return { manifest: parsed.data as LauncherManifest, url: body.url };
  },
  gameSession: (accessToken: string) =>
    request<{ token: string; accountUuid: string; nickname: string; expiresAt: string }>("/game/session", {
      method: "POST", headers: { authorization: `Bearer ${accessToken}` }
    }),
  changePassword: (accessToken: string, currentPassword: string, newPassword: string) =>
    request<{ ok: true }>("/auth/password", {
      method: "POST",
      headers: { authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ currentPassword, newPassword })
    })
};
