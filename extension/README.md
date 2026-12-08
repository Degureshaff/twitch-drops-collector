# Twitch Drops Auto Collector 5.1.0

## Server Manager (Render)

The server-side manager lives at:

`https://twitch-drops-collector.onrender.com/manager`

It stores campaign tasks in PostgreSQL, discovers eligible LIVE channels through Twitch Helix, checks when a selected channel goes offline, and searches for another unused Drops-enabled channel.

This is server-side metadata monitoring only. It does not play streams, imitate a viewer, claim rewards, or invent Drops progress.

Configure Render environment variables as described in the root README. The separate Background Worker must use the same `DATABASE_URL`, `TWITCH_CLIENT_ID`, and `TWITCH_CLIENT_SECRET`.

The older local extension remains available for reading the Twitch page DOM and displaying client-side status. It is not the server playback engine.

## Safety and credentials

Never commit Twitch Client Secret, access tokens, refresh tokens, passwords, or cookies. Protect the manager with a strong `TDA_API_KEY`. The manager UI keeps that key only in the current browser tab's session storage.


## Список кампаний и прогресс из аккаунта Twitch

Серверная панель /manager может отдельно авторизовать Twitch-аккаунт через Device Code Flow. После подключения сервер читает ViewerDropsDashboard (доступные кампании) и Inventory (кампании с накопленным прогрессом) через Twitch GraphQL. Токены шифруются в PostgreSQL; Worker обновляет список автоматически. Для этого настрой TDA_TOKEN_ENCRYPTION_KEY в Render. Подробности — в корневом README.

Это внутренние Twitch GraphQL operations, не стабильный публичный Helix API; Twitch может изменить persisted query hashes или схему ответа.
