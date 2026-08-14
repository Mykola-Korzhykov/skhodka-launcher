# Публичная страница скачивания лаунчера

`https://play.clearcode.agency` — минимальная публичная landing page проекта
«Сходка Даунов». Она не заменяет API на `launcher.clearcode.agency` и файловый
домен `downloads.clearcode.agency`.

## Где находится frontend

Исходники страницы находятся в `web/src`, scripts сборки и локального сервера —
в `web/scripts`. Это статические HTML, CSS и JavaScript без frontend-фреймворка и
runtime-зависимостей. Production image собирается через
`deployment/vps/Caddy.Dockerfile`, а Caddy раздаёт результат из `/srv/web`.

Логотип не дублируется: во время сборки он копируется из существующего launcher
asset `launcher/public/assets/logo.png`. Фон полностью реализован в
`web/src/styles.css`; там же меняются градиенты, glow и остальные visual effects.

## Как определяется актуальная версия

Страница обращается к относительному URL:

```text
/api/public/launcher/latest
```

Caddy удаляет префикс `/api` и проксирует запрос в backend endpoint
`GET /public/launcher/latest`. Endpoint использует ту же Stable metadata, что и
Tauri self-update, но возвращает только публичные поля:

```json
{
  "version": "0.1.0",
  "platform": "windows",
  "arch": "x86_64",
  "url": "https://downloads.clearcode.agency/launcher/releases/0.1.0/setup.exe"
}
```

Подпись updater, секреты и внутренние пути не возвращаются. После изменения
`LAUNCHER_STABLE_*` в production окружении кнопка автоматически получает новый
URL. Менять версию или ссылку в frontend не требуется.

## Локальная разработка

Запустите backend на `http://localhost:3000`, затем:

```powershell
npm run web:dev
```

Страница будет доступна на `http://localhost:4173`. Локальный сервер проксирует
`/api` на `http://localhost:3000`. Другой backend можно задать без изменения
исходников:

```powershell
$env:PUBLIC_API_URL="https://launcher.clearcode.agency"
npm run web:dev
```

Проверки и отдельная сборка:

```powershell
npm run web:test
npm run web:build
```

## Production deployment

В production `.env` добавьте:

```env
PUBLIC_DOMAIN=play.clearcode.agency
```

Если `PUBLIC_DOMAIN` не задан, Caddy раньше падал с ошибкой
`server block without any key is global configuration`. Теперь блок play
просто пропускается, но landing page без этой переменной не появится.

Затем пересоберите Compose stack:

```bash
cd /opt/skhodka
git pull --ff-only origin main
cd deployment/vps
docker compose --env-file ../../.env up -d --build
```

Caddy продолжает маршрутизировать:

- `launcher.clearcode.agency` → существующий backend;
- `downloads.clearcode.agency` → существующие release files;
- `play.clearcode.agency` → статическая landing page, а только её `/api/*` —
  в backend.

Для `play.clearcode.agency` нужна DNS A-запись на IPv4 VPS и, если VPS принимает
IPv6, AAAA-запись. Caddy автоматически запросит HTTPS-сертификат после обновления
DNS и запуска stack.

Проверка после deployment:

```bash
curl -I https://play.clearcode.agency/
curl https://play.clearcode.agency/api/public/launcher/latest
curl https://launcher.clearcode.agency/health
curl -I https://downloads.clearcode.agency/
```
