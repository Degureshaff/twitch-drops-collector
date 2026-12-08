# Twitch Drops Auto Collector

[Русский](#русский) | [English](#english)

## Русский

**Версия 5.0.0** добавляет серверный менеджер очереди для Render.

### Что реализовано на сервере

- Веб-панель по адресу `/manager`.
- API-ключ для защиты управления очередью.
- Очередь кампаний с проверкой названия игры через Twitch Helix.
- Twitch App Access Token, получаемый из переменных окружения Render.
- Серверный Worker, проверяющий активные задачи.
- Поиск LIVE-каналов в выбранной категории с тегом `DropsEnabled`.
- Проверка, остался ли выбранный канал в LIVE.
- Поиск следующего неиспользованного Drops-enabled канала после завершения трансляции.
- История событий и состояние задач в PostgreSQL.

### Важно: что сервер не делает

Этот релиз **не запускает видеоплеер и не имитирует зрителя**. Он является серверным менеджером и монитором публичных метаданных Twitch. Twitch запрещает view-botting и искусственное увеличение показателей; правила также запрещают обман системы Drops. Фактический просмотр, начисление прогресса и получение наград остаются на стороне Twitch.

### Настройка Render

Добавьте переменные окружения в Web Service:

- `TDA_API_KEY` — длинный случайный секрет для входа в панель.
- `TWITCH_CLIENT_ID` — Client ID приложения Twitch.
- `TWITCH_CLIENT_SECRET` — Client Secret приложения Twitch. **Не публикуйте его в GitHub.**
- `DATABASE_URL` — Internal Database URL подключённой Render PostgreSQL.
- `DATABASE_SSL` — оставьте не заданным для стандартного SSL; значение `disable` отключает SSL только для локальной разработки.

Добавьте отдельный Render **Background Worker** из того же репозитория и ветки:

- Build command: `npm install`
- Start command: `npm run worker`
- Передайте Worker те же `DATABASE_URL`, `TWITCH_CLIENT_ID` и `TWITCH_CLIENT_SECRET`.

Worker требует PostgreSQL, чтобы Web Service и Worker использовали общую очередь. Без `DATABASE_URL` веб-сервис использует временную память, а отдельный Worker не запустится. Для непрерывной работы нужен постоянно работающий план Render Background Worker; бесплатный Web Service может засыпать, а бесплатная PostgreSQL ограничена по сроку хранения.

После деплоя откройте:

`https://twitch-drops-collector.onrender.com/manager`

Вставьте значение `TDA_API_KEY`, добавьте кампанию и игровую категорию, затем запустите мониторинг.

### API

- `GET /api/health` — состояние веб-сервиса.
- `GET /api/manage/status` — состояние Twitch API, PostgreSQL и Worker.
- `GET /api/manage/tasks` — очередь.
- `POST /api/manage/tasks` — создать задачу: `{ "campaign": "...", "game": "..." }`.
- `POST /api/manage/tasks/:id/start` — начать мониторинг.
- `POST /api/manage/tasks/:id/stop` — остановить мониторинг.
- `DELETE /api/manage/tasks/:id` — удалить задачу.

Для /api/manage/* нужен заголовок `Authorization: Bearer <TDA_API_KEY>`.

### Ограничения Twitch API

Twitch Helix API даёт метаданные публичных LIVE-эфиров, включая теги. Он не предоставляет общедоступный API для автоматического просмотра, изменения времени Drops или универсального Claim. Наличие тега `DropsEnabled` является фильтром поиска, а не подтверждением начисления конкретной награды.

## English

Version 5.0.0 adds a Render-hosted server manager.

### Server features

- Web manager at `/manager`.
- API-key protected task management.
- Campaign queue with Twitch Helix category resolution.
- Twitch App Access Token obtained from Render environment variables.
- Background Worker that checks active tasks.
- Discovery of LIVE channels in a selected category carrying the `DropsEnabled` tag.
- Monitoring whether the selected channel is still live.
- Finding another unused eligible channel when the current broadcast ends.
- Task state and event history stored in PostgreSQL.

### What this server does not do

This release **does not play video or simulate a viewer**. It monitors public Twitch stream metadata and manages the queue. Twitch prohibits view-botting, artificial engagement, and cheating the Drops reward system. Actual viewing, Drops progress, and claiming remain controlled by Twitch.

### Render setup

Set these environment variables on the Web Service:

- `TDA_API_KEY` — a long random secret for the manager UI.
- `TWITCH_CLIENT_ID` — Twitch application Client ID.
- `TWITCH_CLIENT_SECRET` — Twitch application Client Secret. Never commit it.
- `DATABASE_URL` — Internal Database URL from a Render PostgreSQL instance.
- `DATABASE_SSL` — leave unset for standard SSL; set to `disable` only for local development.

Create a separate Render **Background Worker** from the same repository and branch:

- Build command: `npm install`
- Start command: `npm run worker`
- Set the same `DATABASE_URL`, `TWITCH_CLIENT_ID`, and `TWITCH_CLIENT_SECRET` on the Worker.

The Worker requires PostgreSQL so the Web Service and Worker share the task queue. Without `DATABASE_URL`, the web app falls back to volatile in-memory storage and a separate Worker will not start. Continuous monitoring requires an always-on Render Background Worker plan; free web services can spin down and free PostgreSQL databases have a limited lifetime.

After deployment, open `https://twitch-drops-collector.onrender.com/manager`, enter `TDA_API_KEY`, add a campaign and game category, and start monitoring.

### API

- `GET /api/health` — web service health.
- `GET /api/manage/status` — Twitch API, PostgreSQL, and Worker status.
- `GET /api/manage/tasks` — task queue.
- `POST /api/manage/tasks` — create a task: `{ "campaign": "...", "game": "..." }`.
- `POST /api/manage/tasks/:id/start` — start monitoring.
- `POST /api/manage/tasks/:id/stop` — stop monitoring.
- `DELETE /api/manage/tasks/:id` — delete a task.

All /api/manage/* routes require `Authorization: Bearer <TDA_API_KEY>`.

---

The service does not claim Drops progress or rewards. The public Twitch Helix API exposes live stream metadata; it does not provide a general viewer playback, watch-time mutation, or universal Claim endpoint.
