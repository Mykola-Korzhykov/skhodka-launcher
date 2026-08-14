# Управляемые Java 21 и Fabric Loader

Java/Fabric подготавливаются до официальных mods/resources/config, но независимо от
самообновления Tauri. Обычная `.minecraft` и файлы других лаунчеров не читаются.

## Eclipse Temurin Java 21

Единственный upstream:

`https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse`

API должен вернуть HTTPS package URL, размер и SHA-256. Архив хранится в
`%APPDATA%\SkhodkaDaunov\cache\runtime`, распаковывается в staging с защитой от
path traversal, проверяется командой `java.exe -version`, затем атомарно становится
`runtime\java-21`. Игра запускается только через
`runtime\java-21\bin\javaw.exe`. Неудачная замена возвращает `.previous`.

Manifest закрепляет `javaMajorVersion: 21`. Уже проверенный runtime переиспользуется.
Если upstream недоступен, разрешён только архив/metadata, совпадающий с сохранённым
SHA-256; иначе показана русская retry-ошибка.

## Fabric Loader

Точные `minecraftVersion` и `fabricLoaderVersion` берутся из game manifest. Профиль:

`https://meta.fabricmc.net/v2/versions/loader/<MC>/<LOADER>/profile/json`

Main class и список Maven libraries читаются из profile, а не зашиты в launcher.
Артефакты разрешены только с `https://maven.fabricmc.net/`; Maven-координаты
преобразуются в стандартные пути внутри `instance\libraries`. Проверяется `.sha256`,
либо `.sha1`, когда SHA-256 upstream не опубликован. Metadata/artifacts кэшируются в
`cache\fabric\<MC>\<LOADER>` и `cache\fabric\artifacts`.

Offline запуск допустим, только если точный cached profile, sidecar digest, libraries
и Java проходят повторную локальную проверку. Лаунчер никогда не выбирает «последний
Fabric» и не меняет закреплённую версию. Fabric API остаётся обычным managed JAR:
разработчик кладёт его в `release-input/client/mods`, после чего он идёт через наш
VPS/CDN manifest.

## Repair и текущее ограничение

Порядок PLAY/repair: game manifest → Java 21 → официальный Minecraft base → exact
Fabric profile/libraries → managed mods/resources/shaders/config → game session →
запуск.

Minecraft base берётся из
`https://launchermeta.mojang.com/mc/game/version_manifest_v2.json`, строго для
`1.21.1`. Version JSON, client JAR, libraries, asset index, каждый asset и Windows
natives проверяются по SHA-1/size из официальной metadata. Разрешены только Mojang
hosts `piston-meta`, `piston-data`, `launchermeta`, `libraries.minecraft.net` и
`resources.download.minecraft.net`. Native ZIP извлекаются через staging с защитой
от path traversal и атомарной заменой.

Кэш находится в `cache\mojang`, а рабочие данные — только в
`instance\versions\1.21.1`, `instance\libraries` и `instance\assets`. При offline
запуске каждый required файл повторно сверяется с закреплённой metadata; обычная
`.minecraft` никогда не читается. Main class остаётся Fabric KnotClient, но Mojang
JVM/game arguments, assets, natives и base classpath выводятся из официального
version JSON.

Microsoft ownership/auth намеренно не подделывается. Текущий режим private
offline-mode и его ограничения описаны в `AUTH-MODE-RU.md`. End-to-end успех можно
утверждать только после запуска реального клиента и проверки входа на настроенный
внешний сервер.
