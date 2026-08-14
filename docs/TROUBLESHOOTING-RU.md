# Диагностика

- **API не запускается:** проверьте `DATABASE_URL`, длину трёх секретов (минимум 32),
  `docker compose logs backend` и migration.
- **Сервер показывает «статус недоступен»:** API продолжает работать; проверьте
  внешний host/port и firewall Minecraft-хостинга.
- **SHA-256 mismatch:** не повторно используйте URL с изменившимся содержимым;
  пересоберите релиз и очистите CDN cache.
- **Обновление прервано:** предыдущая версия сохраняется, нажмите «Восстановить игру».
- **Java 21 не установлена:** добавьте доверенный runtime в client release manifest.
- **Игра не стартует:** проверьте `%APPDATA%\SkhodkaDaunov\instance\logs` и
  `config/game-launch.json`.
- **Сессия отклонена:** синхронизируйте время машин, API URL и integration secret;
  game session одноразовая и живёт две минуты.
- **Мир не загружается:** остановите сервер и работайте с backup; не запускайте
  повторные destructive migration.

Не отправляйте в поддержку `.env`, refresh/game tokens или дамп с секретами.
