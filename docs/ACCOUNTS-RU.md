# Аккаунты

Публичной регистрации нет. Администратор запускает команды при настроенном
`DATABASE_URL`:

```powershell
npm run user:create
npm run user:disable
npm run user:enable
npm run user:password
npm run user:list
```

UUID аккаунта неизменяем. Пароль хранится только как Argon2id hash и не возвращается
API. Access JWT живёт 15 минут. Refresh token случайный, ротируется при каждом
обновлении и хранится в БД как SHA-256 с secret pepper; лаунчер сохраняет его в
Windows Credential Manager. Game session живёт 2 минуты и потребляется один раз.

Отключение аккаунта блокирует login, refresh, `/me`, создание и проверку игровых
сессий. В логах Fastify поля password/token и Authorization автоматически скрыты.
