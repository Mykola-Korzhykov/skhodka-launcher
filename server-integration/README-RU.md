# Server companion: протокол авторизации

`fabric-auth/` содержит конкретный client/server Fabric-мод для Minecraft 1.21.1,
Loader 0.16.10 и Fabric API проекта. `npm run fabric-auth:build` собирает adapter,
резолвит закреплённый Fabric API и помещает оба JAR в client/server release-input.

## Поток

1. Лаунчер создаёт одноразовую session через `POST /game/session`.
2. Лаунчер передаёт client-моду session token и account UUID через environment
   `SKHODKA_GAME_SESSION`/`SKHODKA_ACCOUNT_UUID`.
3. Server инициирует Fabric login query; client-мод отвечает UUID + token по каналу
   `skhodkadaunov:auth`. Никнейм не является идентификатором.
4. Server companion до допуска игрока вызывает по HTTPS:

```http
POST /game/session/validate
X-Server-Secret: <SERVER_INTEGRATION_SECRET>
Content-Type: application/json

{"token":"...","accountUuid":"immutable-uuid"}
```

5. Только ответ `200 {"valid":true,...}` допускает игрока. Timeout, malformed response,
повтор session и отключённый аккаунт означают отказ.

Реализация проверяет HTTPS асинхронно с timeout, удерживает login через Fabric
LoginSynchronizer и не блокирует server tick. Token и secret не пишутся в лог.
Secret читается только из `SKHODKA_SERVER_INTEGRATION_SECRET` на внешнем хостинге.

Backend атомарно помечает session использованной, поэтому параллельный replay допускает
только один успешный запрос. Собранный JAR нужно положить и в client, и в server
release-input либо объединить эти entrypoints с существующим gameplay mod без смены
канала `skhodkadaunov:auth`.

Наличие собранного adapter ещё не является end-to-end доказательством: нужны реальный
внешний server, API/DB, server environment secret и фактический client login test.
