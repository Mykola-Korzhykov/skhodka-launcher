# Режим Minecraft-аутентификации

## Принятое решение для private проекта

Текущая реализация предназначена для намеренно закрытого сервера с:

```properties
online-mode=false
enforce-secure-profile=false
```

Это допустимо только потому, что Fabric adapter блокирует login до одноразовой
проверки через VPS. Никнейм сам по себе не даёт доступ: client mod отвечает на
login query значениями immutable account UUID + short-lived game session. Server mod
передаёт их по HTTPS в `/game/session/validate` с server-only secret. Backend
атомарно потребляет session; expiry, повтор, UUID mismatch, disabled account,
непонятный client mod и недоступный API приводят к отказу.

Launcher передаёт session client mod через environment дочернего Minecraft-процесса,
не через командную строку и не через файл. Пароль, refresh token и server secret
клиенту не передаются. Session живёт две минуты и одноразовая.

## Риски offline-mode

- Vanilla authentication/skin secure profile не действует.
- Другие плагины не должны обходить Fabric login gate.
- Server secret должен находиться только в environment панели хостинга.
- Отключение adapter при `online-mode=false` немедленно открывает nickname spoofing;
  server должен завершать startup, если API URL/secret отсутствуют.
- Vanilla player UUID в offline-mode зависит от nickname. Доступ проверяется по
  account UUID, но для стабильной привязки inventories/permissions при будущей смене
  nickname потребуется отдельная безопасная UUID/profile migration. До неё nickname
  аккаунта следует считать неизменяемым.

## Microsoft online-mode

Проект не генерирует и не имитирует Microsoft/Xbox/Minecraft access tokens. Если
production потребует владение лицензией и `online-mode=true`, нужен отдельный
официальный OAuth flow (PKCE/device code), Minecraft Services ownership/profile
проверка и безопасное token storage. Launcher launch interface оставляет vanilla
auth placeholders отдельными от private game session, но Microsoft credentials пока
не реализованы.

Для перехода нужны Azure application registration/client ID и реальная лицензия для
интеграционного теста. До такого теста нельзя заявлять поддержку Microsoft auth.
