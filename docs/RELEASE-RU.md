# Релизы

## Входные файлы

Копируйте файлы в `release-input/client/{mods,resourcepacks,shaderpacks,config}` и
`release-input/server/{mods,config}`. Общий gameplay mod кладётся в оба package.
Client-only Sodium/Iris/shaders нельзя переносить на сервер.

## Dev

`npm run release:dev -- 0.5.0-dev.1` создаёт output и публикует client в
`release-published/dev`. `npm run files:dev` раздаёт его на `localhost:8080`.

## Production

`npm run release -- 0.5.0` создаёт:

```text
release-output/0.5.0/
  client/manifest.json
  client/files/...
  server/server-release-0.5.0.zip
  checksums.json
  release-info.json
```

Команда не меняет Stable. Сначала загрузите server ZIP на внешний хостинг, сделайте
backup world и тест. `npm run promote -- 0.5.0` — отдельное осознанное действие,
которое обновляет `release-published/stable`. Production upload к VPS/CDN зависит от
выбранного провайдера; `PROD_DOWNLOAD_BASE_URL` определяет URL файлов.
