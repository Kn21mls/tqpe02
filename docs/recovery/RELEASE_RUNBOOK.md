# Wave 6 · RELEASE_RUNBOOK / ROLLBACK

**HOLD — не запускать выпуск.** Это процедура после отдельного разрешения
владельца, не разрешение на merge или переключение чего-либо.
[Блокеры](BUG_REGISTER.md) и [плейтест](HUMAN_PLAYTEST.md) остаются
самостоятельными условиями. Ни Preview Vercel, ни локальный workerd
не подтверждают доступность Internet-комнат.

## Зафиксировать комплект

База сравнения: `9eed7947300b06a1a3b86c0b6bd365cac60286f4`.
Это не идентификатор живого Worker и не автоматическая точка отката.
SHA-256 ниже сокращены; полные, проверяемые пины — в
`internet/assets/pin.json` и `pin-rc07.json`.

| Профиль | mapVersion | GLB | Коллизия без gzip | Манифест | Сетевая навигация |
|---|---|---|---|---|---|
| Legacy | 6dc2485afc94 | d61c2ff1fe8c | 3a31a9c78ecf | 700caa72e0b6 | 651112305144 |
| RC07 | 93dc77f6a176 | dd9b24c8d628 | 64f96dfaf446 | dbe0693c9f12 | ef4510223ccc |

У RC07 отдельный Solo-граф `0cba5c5f0012`; F3 lightmap
`c7e5aa075f5d` против Legacy `8a6334a6e025`. Сравнить полный
комплект, не только номер карты. Не подменять файл в исходной версии.

15.12.2026: оба разрешённых origin ответили на чтение возможностей
HTTP 200, корректный CORS, `operators:1`, без объявления mapVersion
и mapVersions. Точный Worker ID неизвестен. Vercel API не подтвердил
production deployment ID (нет доступа к нужной команде). В исходном
`internet/wrangler.production.toml` **уже стоит RC07_ROOMS = "1"**.
Выкладка даже небольшого серверного изменения может включить другую
карту у новых комнат. Без отдельного согласия на это — стоп. Публичные
настройки запрещают Worker preview URL; не добавлять origin Vercel
Preview в production. Эксперименты W4 — только отдельный loopback LAN.

## До публикации

1. Владелец фиксирует текущие Vercel deployment ID + SHA + alias, активные
   Cloudflare deployment и version ID, доступность отката и старой сборки,
   совместимость текущих Durable Objects. Подтвердить роли и наличие
   GitHub Actions secret без чтения значения. Неизвестный ID, разделение
   трафика, чужая сборка или неясная судьба данных — стоп.
2. На двух чистых checkout (база A и точный кандидат B) записать
   `git rev-parse HEAD HEAD^{tree}`, убедиться в пустом
   `git status --porcelain`, выполнить на Node 22 по порядку, останавливаясь
   при любой ошибке:

   ```sh
   set -eu
   npm ci --no-audit --no-fund
   npm run check:map
   npm run build:arena
   node tools/check_arena_collision.js
   node tools/check_arena_collision.js --rc07
   npm run build
   npm run check:dist
   npm run test:api
   node --test test/*.test.js
   git diff --exit-code -- dist internet/assets
   test -z "$(git ls-files --others --exclude-standard -- dist internet/assets)"
   ```

3. Проверить CI verify + worker для B. Поверх CI: на B в двух терминалах
   `NIS_LAN_PORT=4691 NIS_DEV_ROOM_SOCKET_URL=ws://127.0.0.1:4692/socket node tools/lan-server.js`
   и `npx --yes wrangler@4.170.0 dev --local --config internet/wrangler.toml --ip 127.0.0.1 --port 4692`.
   После готовности `node internet/probe.mjs`, затем
   `node internet/probe-rc07.mjs`. Из B запустить
   `node internet/probe-restart.mjs 4729 /absolute/path/to/A`.
   Это локальное A→B→A для **классического Chaos на Legacy**: два билета,
   команда, номер раунда и растущий tick. Не доказательство возврата
   RC07, всех режимов, настоящего Cloudflare или отката данных.
4. До выпуска нужна закрытая проверка разных сетей, старых/новых клиентов
   и обоих пинов, повторного входа, голосовых согласий, приватности и
   физического телефона в Операторах. Зафиксировать холодный и повторный
   вход и повторные матчи на целевом ноутбуке. Для диагностики на доверенном
   Wi-Fi: `npm run lan -- --rc07 --perf-lan`; на показанном частном
   адресе открыть `/room-305/index.html?perf=1#solo` или явно
   `/room-305/online.html?perf=1#play`. RC07 возвращает build:null,
   записать SHA с хоста отдельно. Сырые JSON содержат позицию; не публиковать.
5. Согласовать окно без действующих комнат, в том числе приватных, и
   приостановку новых матчей. Пустой публичный список этого не доказывает.
   Повторно сверить одобренный SHA и идентификаторы перед действием.

## Только после разрешения

1. Подтвердить совместимость нового фронтенда со старым Worker. Публиковать
   весь фронтенд B с картами, графами, манифестами, освещением, частями
   WASM/GLB и чанками. Проверить оба alias в чистом и прогретом профиле:
   одна полная версия артефактов на домен, без смеси чанков или 404.
   Если merge создал иной SHA, повторить проверку на нём.
2. Если одобрен именно сервер и обе карты, применить только штатный
   [процесс Worker](../WORKER_RELEASE_RUNBOOK.md) с проверкой
   `tools/wait-for-room-site.mjs`. Пропущенный Publish не равен успеху.
   Зафиксировать реальные новые deployment/version ID, результаты проверки
   capabilities и двух клиентских сессий, старых приглашений и нового
   раунда. Смена карты в середине комнаты недопустима.
3. Стоп при несовпадении SHA/пина, ошибке спавна, ролей, реплея,
   приватности, реконнекта, потере управления или серьёзной регрессии
   времени кадра. Не начинать новые матчи до устранения.

## Откат

- Если менялся только сайт — вернуть **весь** записанный Vercel deployment A.
  Если обе стороны — при подтверждённой совместимости сначала прежний Worker
  version ID, затем фронтенд, карты и манифесты A. Не переписывать историю,
  не удалять комнаты и не заменять содержимое immutable URL.
- Откат Worker **не возвращает SQLite/Durable Objects к прежнему состоянию**.
  Нельзя лишать уже открытые RC07-коды их сервера: дождаться завершения
  сессий либо применять только заранее проверенную и отдельно одобренную
  двухверсионную схему [RC07](../RC07_NETWORK_ROLLOUT.md). При отсутствии
  совместимого пути остановиться, не угадывать старую версию.
- Повторно сверить alias, CORS, обе карты и кэши; в согласованном окне
  проверить вход, приватную комнату, роли, возврат и завершение матча.
  Записать IDs, время и вывод. Реальный откат в production не испытан.

## Private execution receipts from this wave

- Fresh public frontend fingerprint: 34/34 coherent files matched B0 on
  nisfiles.vercel.app. No known public Worker deployment identifier was
  obtained; this does not authorize or substitute a deployment.
- Exact local code, production config untouched. Rebuilt current arena
  packages without changing either pin. In separate isolated loopback
  local workerd runs, classic Chaos A→B→A worked on both Legacy and RC07.
  On both updates and reversions the two original tickets, guest team,
  round 1 and increasing tick were restored. Legacy B was `e0585525`;
  RC07 B was runtime `ecafa2c6`. RC07 used a test-only explicit map pin
  at room creation and the same reconnect assertions. No live Cloudflare
  data was cloned and no public rooms were created.
- This rehearses code transitions and an existing persistence format,
  not a destructive database rollback, Vercel alias promotion, switching
  between maps inside an active room or compatibility of every live mode.
