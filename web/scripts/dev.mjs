import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

await import("./build.mjs");

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const output = path.resolve(scriptDirectory, "../dist");
const port = Number(process.env.WEB_PORT ?? 4173);
const apiBaseUrl = new URL(process.env.PUBLIC_API_URL ?? "http://localhost:3000");
const contentTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".png", "image/png"]
]);

async function proxyApi(request, response, pathname) {
  const target = new URL(pathname.slice("/api".length) || "/", apiBaseUrl);
  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers: { accept: request.headers.accept ?? "application/json" }
    });
    const body = Buffer.from(await upstream.arrayBuffer());
    response.writeHead(upstream.status, {
      "content-type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
      "cache-control": "no-store"
    });
    response.end(body);
  } catch {
    response.writeHead(502, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    });
    response.end(JSON.stringify({ error: "Backend unavailable" }));
  }
}

async function serveStatic(response, pathname) {
  const requested = pathname === "/" ? "/index.html" : decodeURIComponent(pathname);
  const file = path.resolve(output, `.${requested}`);
  const safeFile = file === output || file.startsWith(`${output}${path.sep}`);
  const available = safeFile && (await stat(file).catch(() => null))?.isFile();
  const resolved = available ? file : path.join(output, "index.html");
  const body = await readFile(resolved);
  response.writeHead(200, {
    "content-type": contentTypes.get(path.extname(resolved)) ?? "application/octet-stream",
    "cache-control": resolved.endsWith("index.html") ? "no-store" : "public, max-age=3600",
    "x-content-type-options": "nosniff"
  });
  response.end(body);
}

const server = createServer(async (request, response) => {
  const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    await proxyApi(request, response, pathname);
    return;
  }

  try {
    await serveStatic(response, pathname);
  } catch {
    response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    response.end("Internal server error");
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Public download page: http://localhost:${port}`);
  console.log(`API proxy: ${apiBaseUrl}`);
});
