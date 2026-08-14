# Архитектура

## ПК игрока

`SkhodkaDaunov.exe` авторизует пользователя по HTTPS, получает manifest, проверяет
SHA-256 и запускает Minecraft. Все управляемые данные находятся в
`%APPDATA%\SkhodkaDaunov\{instance,runtime,cache,launcher}`. Список установленных
лаунчером файлов хранится в `launcher/managed-files.json`; только эти файлы могут
быть удалены как устаревшие. `screenshots`, `logs`, `saves` и личные файлы не чистятся.

## VPS

Caddy завершает TLS и раздаёт релизы; Fastify обслуживает аккаунты, refresh/game
sessions, manifests и status; PostgreSQL хранит аккаунты и хэши токенов. Пароли
хэшируются Argon2id. Minecraft на VPS отсутствует.

## Minecraft-хостинг

Отдельный Fabric 1.21.1 dedicated server хранит единственный постоянный мир Mini
Minnesota. Server companion проверяет короткую игровую сессию запросом к VPS по
HTTPS и общему server integration secret. VPS не читает файлы хостинга.

```text
Launcher --HTTPS--> VPS/API + PostgreSQL
Launcher --HTTPS--> VPS/CDN releases
Minecraft client --Minecraft protocol--> External Minecraft hosting
Server companion --HTTPS--> VPS /game/session/validate
```

Client и server package различны. Мир не входит ни в один пакет. Версии данных мода
должны мигрироваться вперёд; namespace `skhodkadaunov:*` после публикации считается
постоянным.
