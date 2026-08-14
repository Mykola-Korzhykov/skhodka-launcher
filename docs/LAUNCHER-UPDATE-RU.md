# Самообновление Windows-лаунчера

Самообновление Tauri и game manifest — независимые системы. Версия лаунчера
(`0.3.0`) не обязана совпадать с версией игры (`0.7.0`).

## Ключи и подпись

Tauri Updater всегда проверяет подпись; отключить проверку нельзя.

```powershell
npm run tauri -w launcher -- signer generate -w "$HOME\.tauri\skhodka-launcher.key"
```

Закрытый `.key` храните в password manager/CI secret вне репозитория и backup минимум
в двух защищённых местах. Потеря ключа лишает установленные лаунчеры возможности
получать новые обновления. Содержимое public key вставьте в
`launcher/src-tauri/tauri.conf.json` вместо `REPLACE_WITH_*`; public key не секрет.

Перед сборкой задайте переменные **в окружении процесса** (`.env` Tauri не читает):

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY="$HOME\.tauri\skhodka-launcher.key"
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD="<из защищённого хранилища>"
npm run launcher:release -- 0.3.0
```

Private key/password никогда не помещаются в Git, `.env`, release output или VPS.
В `tauri.dev.conf.json` находится отдельный development public key. Его private key
создаётся вне репозитория в `%USERPROFILE%\.tauri\skhodka-launcher-dev.key`; этот ключ
нельзя использовать для production Stable. Production public key в основном config
обязан быть заменён владельцем проекта до первой публичной установки.

## Dev и Stable

- `npm run launcher:release:dev -- 0.3.0-dev.1` собирает подписанный NSIS/MSI,
  checksums и metadata в `release-output/launcher/0.3.0-dev.1`, затем публикует только
  в `release-published/launcher/dev`.
- `npm run launcher:release -- 0.3.0` создаёт production artifacts под
  `release-published/launcher/releases/0.3.0`, но **не меняет Stable**.
- После установки на тестовой Windows-машине:
  `npm run launcher:promote -- 0.3.0`. Меняется только
  `release-published/launcher/stable/latest.json`.

Game-команды `release/promote` не затрагивают launcher-каталоги и наоборот.

## Локальная проверка

Локальный пакет тоже должен быть подписан тем же test/production public key, который
встроен в тестовый лаунчер. Запустите API и `npm run files:dev`, настройте DEV metadata
на `http://localhost:8080/launcher/dev/...`. HTTP разрешён только
`tauri.dev.conf.json`; production updater требует HTTPS.

Проверяйте: optional «Позже», progress с неизвестным размером, обязательную блокировку
PLAY, неверную подпись, обрыв загрузки и повтор. Неверный/неполный artifact не заменяет
рабочий лаунчер; Tauri проверяет подпись до установки.

## Обязательные версии и восстановление

Backend возвращает `latestVersion`, `minimumVersion` и `mandatory`. Если текущая
SemVer ниже minimum, PLAY отключается. При недоступном API текущий лаунчер продолжает
работать; уже известная mandatory-блокировка не снимается. При ошибке показаны повтор
и текст «Рабочая версия сохранена». Для аварийного восстановления оставляйте на CDN
проверенный first-install NSIS предыдущей версии и его checksum.

## First install и self-update

Новый игрок скачивает обычный NSIS installer с отдельной download-страницы. Updater
artifact (`.exe/.msi` + `.sig`) используется уже установленным приложением и не
заменяет страницу первой установки.

## CDN/object storage

Backend URL артефакта задаётся через `LAUNCHER_*_URL_WINDOWS_X86_64`; поэтому CDN
можно сменить без изменения клиента. URL должен быть immutable/versioned и HTTPS.
Подпись в metadata — содержимое `.sig`, не ссылка. Сначала загрузите artifact,
проверьте публичную доступность/checksum, затем обновите backend metadata и только
после теста promote Stable.
