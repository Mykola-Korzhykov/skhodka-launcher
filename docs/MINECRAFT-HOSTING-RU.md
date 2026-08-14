# Внешний Minecraft-хостинг

Нужны Fabric 1.21.1, Java 21, файловый менеджер/SFTP, консоль и restart. База API и
PostgreSQL здесь не размещаются.

## Обновление

1. Создайте backup папки world через панель хостинга и дождитесь его завершения.
2. Остановите сервер.
3. Сохраните текущие `mods` и `config` отдельно.
4. Распакуйте `server-release-<VERSION>.zip`, заменяя только перечисленные файлы.
5. Не удаляйте и не загружайте заново `world`, `world_nether`, `world_the_end`.
6. Запустите сервер и проверьте консоль: Fabric, версия мода, отсутствие migration error.
7. Проверьте вход тестового DEV-аккаунта и HTTPS-доступ до API.
8. Только после проверки выполняйте `npm run promote -- <VERSION>`.

Server companion получает API URL и `SERVER_INTEGRATION_SECRET` через переменные/
конфигурацию хостинга. Пароли игроков на хостинг не передаются. SFTP-автоматизация
не обязательна и по умолчанию отсутствует.

Для concrete adapter задайте на хостинге:

```text
SKHODKA_API_URL=https://api.example.com
SKHODKA_SERVER_INTEGRATION_SECRET=<то же значение, что SERVER_INTEGRATION_SECRET на VPS>
```

JAR `skhodka-auth-adapter.jar` должен присутствовать и в client, и в server package.
Для выбранного private режима нужны `online-mode=false` и
`enforce-secure-profile=false`; запуск сервера без adapter/secret запрещён, иначе
любой сможет подменить nickname. См. `AUTH-MODE-RU.md`.
