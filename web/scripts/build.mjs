import { access, cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDirectory, "../..");
const webRoot = path.join(projectRoot, "web");
const source = path.join(webRoot, "src");
const output = path.join(webRoot, "dist");
const logo = path.join(projectRoot, "launcher", "public", "assets", "logo.png");

await Promise.all([
  access(path.join(source, "index.html")),
  access(path.join(source, "app.js")),
  access(path.join(source, "latest.js")),
  access(path.join(source, "styles.css")),
  access(logo)
]);

await rm(output, { recursive: true, force: true });
await cp(source, output, { recursive: true });
await mkdir(path.join(output, "assets"), { recursive: true });
await cp(logo, path.join(output, "assets", "logo.png"));

console.log(`Public download page built at ${path.relative(projectRoot, output)}`);
