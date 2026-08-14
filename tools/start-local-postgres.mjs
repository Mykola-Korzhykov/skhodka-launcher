import EmbeddedPostgres from "embedded-postgres";
import path from "node:path";
import { access, unlink } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const databaseDir = path.join(root, ".local-pg");
const pg = new EmbeddedPostgres({
  databaseDir,
  user: "skhodka",
  password: "change-me",
  port: 5432,
  persistent: true
});

const alreadyInitialised = await access(path.join(databaseDir, "PG_VERSION"))
  .then(() => true)
  .catch(() => false);

if (!alreadyInitialised) {
  await pg.initialise();
} else {
  await unlink(path.join(databaseDir, "postmaster.pid")).catch(() => undefined);
}

await pg.start();
try {
  await pg.createDatabase("skhodka");
} catch {
  // already exists
}
console.log("embedded-postgres listening on 127.0.0.1:5432");
setInterval(() => {}, 60_000);
