# Twitch Drops Auto Collector

[Русский](#русский) | [English](#english)

---

## Русский

**Twitch Drops Auto Collector** — расширение-компаньон для Opera GX. Версия **4.8.1** ищет прямые эфиры с официальным тегом Twitch `DropsEnabled`, открывает выбранный канал и показывает состояние HTML5-плеера и доступный прогресс Drops.

### Что работает

- Подключение аккаунта через Twitch OAuth Device Code Flow.
- Локальное хранение OAuth-токенов и профиля.
- Проверка и обновление пользовательского токена.
- Чтение кампаний, которые Twitch уже отобразил на странице Drops.
- Выбор кампаний и сохранение очереди.
- Поиск категории игры через официальный Twitch Helix API.
- Поиск LIVE-эфиров в категории и фильтрация по официальному тегу `DropsEnabled`.
- Открытие найденного канала в обычной вкладке Twitch.
- Отслеживание состояния видеоплеера: воспроизводится, пауза, загрузка или плеер не найден.
- Чтение прогресса, который Twitch отображает на странице Drops Inventory.

### Как пользоваться

1. Откройте `opera://extensions`, включите режим разработчика и загрузите папку `extension`.
2. В расширении нажмите **Подключить** и подтвердите Twitch Device Code.
3. Откройте [Twitch Drops Campaigns](https://www.twitch.tv/drops/campaigns), дождитесь загрузки карточек и нажмите **Обновить** в расширении.
4. Отметьте кампанию. В поле **Игра / категория Twitch** проверьте название категории. Если имя награды отличается от названия игры, вручную укажите точное название игры на Twitch (обычно английское).
5. Нажмите **Найти эфир с Drops**. Расширение найдёт LIVE-канал с тегом `DropsEnabled` и откроет его.
6. На странице Twitch нажмите **Play**. Состояние видеоплеера появится в расширении.
7. Проверяйте официальный прогресс Twitch в [Drops Inventory](https://www.twitch.tv/drops/inventory). Когда награда станет доступна, нажмите **Claim** на Twitch.

### Важные ограничения

- Расширение **не нажимает Play автоматически** и не смотрит эфир в фоновом режиме. После открытия канала пользователь запускает обычное воспроизведение.
- Состояние плеера не является доказательством начисления времени. Начисление и итоговый процент определяет Twitch; проверяйте их в Drops Inventory или Drops & More.
- Тег `DropsEnabled` подтверждает, что Twitch пометил эфир как Drops-enabled, но не даёт расширению отдельного официального идентификатора конкретной награды. Фактическое начисление нужно подтвердить в интерфейсе Twitch.
- В Twitch прогресс можно получать только на одном канале/кампании одновременно. Очередь сохраняет выбранные кампании, но автоматическое прохождение всех кампаний и переключение после каждой награды пока не реализованы.
- Награды Claim пока забираются вручную.
- Сканирование карточек и прогресса в интерфейсе Twitch использует DOM и может потребовать обновления после изменений сайта.
- Процент и оставшаяся доля показываются только тогда, когда Twitch предоставляет читаемый индикатор. Расширение не вычисляет несуществующий прогресс и не подделывает время.

### Авторизация и безопасность

Twitch Client ID в `extension/config.js` является публичным идентификатором приложения. Не добавляйте в репозиторий Client Secret, пароли, cookies, access token или refresh token. OAuth-токены и профиль остаются в локальном хранилище расширения и не отправляются на Render.

### Структура проекта

- `extension/` — расширение Opera GX.
- `server.js` — отдельный вспомогательный API; поиск трансляций расширением выполняется напрямую через Twitch Helix API.
- `package.json` — зависимости и команда запуска сервера.

---

## English

**Twitch Drops Auto Collector** is an Opera GX companion extension. Version **4.8.1** discovers live Twitch streams carrying the official `DropsEnabled` tag, opens the selected channel, and reports the HTML5 player state and Drops progress exposed by Twitch.

### Implemented features

- Twitch OAuth Device Code Flow.
- Local storage for the OAuth tokens and Twitch profile.
- User-token validation and refresh.
- Reads campaigns already rendered on Twitch Drops pages.
- Campaign selection and local queue storage.
- Game/category lookup through the official Twitch Helix API.
- Live-stream discovery and filtering by the official `DropsEnabled` tag.
- Opens the selected channel in a normal Twitch tab and attempts to start the video locally in the user's Opera GX Twitch tab.
- Uses the linked OAuth token locally for Helix API requests; stream playback happens in the user's browser, not on the Render server.
- Automatically checks whether the current stream is still live and switches to another unused `DropsEnabled` stream in the same game category when it goes offline.
- Retries discovery about once per minute when no eligible replacement is available.
- Reports player state: playing, paused, buffering, or player not found.
- Reads progress values rendered by Twitch on Drops Inventory.

### Usage

1. Open `opera://extensions`, enable Developer mode, and load the `extension` folder.
2. Click **Connect** and complete Twitch Device Code authorization.
3. Open [Twitch Drops Campaigns](https://www.twitch.tv/drops/campaigns), wait for campaign cards to load, and click **Refresh** in the extension.
4. Select a campaign and check the **Game / Twitch category** field. If the reward name is not the game name, enter the exact Twitch game category (usually in English).
5. Click **Find Drops stream**. The extension finds a LIVE channel carrying the `DropsEnabled` tag and opens it.
6. Click **Play** on Twitch. The extension reports the player state.
7. Check actual progress in [Drops Inventory](https://www.twitch.tv/drops/inventory). Click **Claim** on Twitch when the reward becomes available.

### Important limitations

- The extension attempts normal HTML5 playback in the local Twitch tab without changing the user's mute setting. Browser autoplay restrictions may reject it; when that happens, the user must click Play manually.
- Player state is not proof that Twitch has credited watch time. Twitch controls progress and reward eligibility; verify them in Drops Inventory or Drops & More.
- The `DropsEnabled` tag confirms that Twitch marked the stream as Drops-enabled, but it does not expose a dedicated official identifier for the exact reward to this extension. Confirm actual reward progress in Twitch.
- The browser's Twitch website login is separate from the extension's OAuth connection: keep the same Twitch account signed in to Twitch in Opera GX. The extension OAuth token is used for local Helix API requests; it is not sent to the Render server.
- Switching is triggered by the player reporting an ended video or the Helix API reporting that the channel is no longer live. A temporary API/network failure delays the check; it is not proof that the stream ended.
- Automatic failover applies to a stream ending/offline within the currently selected game category. It does not automatically identify completion of a specific reward or advance to another campaign.
- Drops must currently be claimed manually.
- Campaign and progress scanning on Twitch pages relies on page DOM and may need maintenance when Twitch changes its UI.
- Progress percentages are shown only when Twitch exposes a readable progress indicator. The extension does not invent progress or watch time.

### Authorization and security

The Twitch Client ID in `extension/config.js` is a public application identifier. Never commit a Client Secret, password, cookies, access token, or refresh token. OAuth tokens and the Twitch profile remain in the extension's local storage and are not sent to Render.

### Project structure

- `extension/` — Opera GX extension.
- `server.js` — optional health/helper API only; it does not play streams or handle the local watch session. Stream discovery and playback control run in the browser extension.
- `package.json` — dependencies and start script.

---

## License

No license has been specified for this project yet.
