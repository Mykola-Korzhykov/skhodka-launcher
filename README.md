# Сходка Даунов — Mini Minnesota

Монорепозиторий закрытого Windows-лаунчера Minecraft 1.21.1 Fabric, API аккаунтов и
релизной инфраструктуры. Minecraft-сервер **не запускается на VPS**.

## Границы системы

- **ПК игрока:** Tauri-лаунчер, управляемая Java 21 и изолированный instance в
  `%APPDATA%\SkhodkaDaunov`. Обычная `.minecraft` не изменяется.
- **VPS:** Fastify API, PostgreSQL, Caddy и клиентские релизы.
- **Внешний Minecraft-хостинг:** Fabric-сервер, постоянный world и server companion.
  Он обращается к API только по исходящему HTTPS.

## Быстрый старт разработки

Требуются Node.js 20+, Rust stable, Windows WebView2 и PostgreSQL.

```powershell
Copy-Item .env.example .env
npm install
npm run build
npm test
npm run dev
```

Локальные адреса: API `http://localhost:3000`, файлы `http://localhost:8080`,
Minecraft `127.0.0.1:25565`. Для Tauri: `npm run tauri:dev -w launcher`.

## Простой релиз

1. Копируйте клиентские файлы в `release-input/client/{mods,resourcepacks,shaderpacks,config}`.
2. Копируйте серверные файлы в `release-input/server/{mods,config}`.
3. Локальный dev: `npm run release:dev -- 0.5.0-dev.1`.
4. Production-пакет: `npm run release -- 0.5.0`.
5. Обновите и проверьте внешний сервер.
6. Только затем: `npm run promote -- 0.5.0`.

SHA-256, размеры, manifest и server ZIP формируются автоматически. Stable не меняется
при обычной сборке релиза.

## Команды

- `npm run backend:dev`, `npm run build`, `npm test`
- `npm run user:create|disable|enable|password|list`
- `npm run release -- <version>`
- `npm run release:dev -- <dev-version>`
- `npm run promote -- <version>`
- `npm run launcher:release[:dev] -- <version>`
- `npm run launcher:promote -- <version>`
- `npm run fabric-auth:build` — собирает и помещает auth adapter в client/server release-input
- `npm run manifest:verify -- [manifest.json]`

Перед production заполните домены, секреты, Minecraft host и версии Fabric в `.env`.
Для Tauri updater отдельно настройте public key в config, а private key — только через
`TAURI_SIGNING_PRIVATE_KEY`. Реальные секреты не коммитьте. Подробности находятся в
`docs/`, включая `LAUNCHER-UPDATE-RU.md`.
Режим private Minecraft-аутентификации и его риски описаны в
`docs/AUTH-MODE-RU.md`; Mojang/Java/Fabric resolver — в `docs/RUNTIME-FABRIC-RU.md`.
