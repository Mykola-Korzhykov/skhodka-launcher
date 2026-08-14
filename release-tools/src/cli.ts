import path from "node:path";
import { createRelease, promote, ROOT, verifyManifest } from "./release.js";
import { createLauncherRelease, promoteLauncherRelease } from "./launcher-release.js";

const [command, value] = process.argv.slice(2);

try {
  if (command === "release" || command === "release-dev") {
    if (!value) throw new Error("Укажите версию");
    const result = await createRelease(value, command === "release-dev");
    console.log(`Релиз подготовлен: ${result.output}`);
  } else if (command === "promote") {
    if (!value) throw new Error("Укажите версию");
    await promote(value);
    console.log(`Stable теперь указывает на ${value}`);
  } else if (command === "verify") {
    const file = value
      ? (path.isAbsolute(value) ? value : path.join(ROOT, value))
      : path.join(ROOT, "release-published", "stable", "manifest.json");
    const manifest = await verifyManifest(file);
    console.log(`Манифест ${manifest.build} корректен, файлов: ${manifest.files.length}`);
  } else if (command === "launcher-release" || command === "launcher-release-dev") {
    if (!value) throw new Error("Укажите версию лаунчера");
    const result = await createLauncherRelease(value, command === "launcher-release-dev");
    console.log(`Подписанный релиз лаунчера подготовлен: ${result.output}`);
  } else if (command === "launcher-promote") {
    if (!value) throw new Error("Укажите версию лаунчера");
    await promoteLauncherRelease(value);
    console.log(`Stable launcher теперь указывает на ${value}`);
  } else {
    throw new Error("Команды: release, release-dev, promote, verify, launcher-release, launcher-release-dev, launcher-promote");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
