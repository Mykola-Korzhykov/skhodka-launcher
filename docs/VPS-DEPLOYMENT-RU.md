# Развёртывание VPS

1. Создайте DNS A/AAAA для API и downloads.
2. Скопируйте репозиторий и `.env.example` в `.env`.
3. Замените все `change-me` и `replace-with-*` криптографически случайными значениями.
4. Задайте внешний `MINECRAFT_HOST`/`MINECRAFT_PORT`.
5. Запустите из `deployment/vps`:
   `docker compose --env-file ../../.env up -d --build`.
6. Проверьте `https://<API_DOMAIN>/health`.
7. Скопируйте опубликованные client-файлы в `deployment/vps/releases/stable` или
   настройте отдельное object storage, сохранив публичные URL manifest.

PostgreSQL использует volume `postgres-data`; включите внешние резервные копии.
Caddy автоматически получает TLS-сертификаты. Порт PostgreSQL наружу не публикуется.
Minecraft-контейнера в compose намеренно нет.

Для обновления API выполните backup БД, затем `docker compose up -d --build`.
Не храните `.env`, дампы и production release credentials в Git.
