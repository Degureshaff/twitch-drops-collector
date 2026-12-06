# Twitch Drops Auto Collector

[Русский](#русский) | [English](#english)

---

## Русский

**Twitch Drops Auto Collector** — расширение для Opera GX, которое помогает просматривать доступные Twitch Drops кампании и управлять выбранной очередью.

### Возможности

- Авторизация через Twitch в отдельной вкладке.
- Локальное хранение OAuth-токенов и профиля Twitch.
- Проверка и обновление access token.
- Чтение карточек кампаний, уже загруженных на странице Twitch Drops.
- Отображение названий кампаний, издателей, дат и обложек.
- Выбор кампаний и сохранение очереди.
- Обновлённый интерфейс версии 4.4 с тёмной фиолетовой темой.

### Установка в Opera GX

1. Скачайте репозиторий: нажмите **Code → Download ZIP**.
2. Распакуйте ZIP-архив в удобную папку.
3. Откройте `opera://extensions`.
4. Включите **Режим разработчика**.
5. Нажмите **Загрузить распакованное расширение**.
6. Выберите папку `extension` внутри распакованного проекта.
7. Откройте Twitch и войдите в свой аккаунт.
8. Перейдите на [Twitch Drops Campaigns](https://www.twitch.tv/drops/campaigns).
9. Дождитесь загрузки кампаний, затем откройте расширение и нажмите **Обновить**. Если список неполный, прокрутите страницу Twitch вниз, дождитесь появления дополнительных карточек и повторите обновление.

### Подключение Twitch

Расширение использует публичный Client ID, указанный в `extension/config.js`. Twitch Developer-приложение должно поддерживать **Device Code Grant**. Не добавляйте Client Secret, пароль, cookies или OAuth-токены в репозиторий.

### Статус разработки

**Уже реализовано:**
- [x] Manifest V3 и интерфейс Opera GX.
- [x] Авторизация Twitch в отдельной вкладке.
- [x] Локальное хранение OAuth-токенов и профиля.
- [x] Проверка и обновление access token.
- [x] Сканирование карточек кампаний на странице Twitch Drops.
- [x] Отображение найденных кампаний.
- [x] Выбор кампаний и сохранение очереди.
- [x] Обновлённый дизайн интерфейса v4.4.

**В разработке / пока не реализовано:**
- [ ] Гарантированное обнаружение всех кампаний при любых изменениях интерфейса Twitch.
- [ ] Автоматический поиск подходящего канала с активными Drops.
- [ ] Автоматическое воспроизведение трансляции и надёжное отслеживание реального прогресса.
- [ ] Автоматическое нажатие Claim после того, как Twitch действительно откроет получение награды.
- [ ] Полный автоматический переход между кампаниями.

> **Важно:** кнопка «Начать сбор» сейчас формирует и сохраняет очередь и открывает страницу Twitch Drops. Она пока не запускает автоматический просмотр трансляций и не начисляет прогресс самостоятельно. Расширение не подделывает время просмотра или состояние наград.

Сканер читает данные, которые Twitch уже отобразил в авторизованной вкладке. Это не официальный публичный Drops API; структура страницы может измениться. Cookies, пароль и OAuth-токены не отправляются на Render.

### Render API

Корневой `server.js` — отдельный API и не участвует в чтении кампаний расширением. Данные задач и кампаний на сервере хранятся в памяти и могут сбрасываться после перезапуска. Render Free не предназначен для постоянно работающего удалённого браузера.

### Структура проекта

- `extension/` — расширение Opera GX.
- `server.js` — отдельный серверный API.
- `package.json` — зависимости и команда запуска сервера.

### Безопасность

- Не публикуйте Twitch Client Secret.
- Не отправляйте никому свои пароли, cookies, access token или refresh token.
- Используйте расширение только со своим аккаунтом и соблюдайте правила Twitch.

---

## English

**Twitch Drops Auto Collector** is an Opera GX extension that helps you view available Twitch Drops campaigns and manage a selected campaign queue.

### Features

- Twitch authorization in a separate browser tab.
- Local storage for OAuth tokens and the Twitch profile.
- Access-token validation and refresh.
- Reads campaign cards already rendered on the Twitch Drops page.
- Displays campaign names, publishers, dates, and artwork.
- Campaign selection and saved queue.
- Version 4.4 redesigned interface with a dark purple theme.

### Installation in Opera GX

1. Download the repository using **Code → Download ZIP**.
2. Extract the ZIP archive to a folder.
3. Open `opera://extensions`.
4. Enable **Developer mode**.
5. Click **Load unpacked**.
6. Select the `extension` folder inside the extracted project.
7. Open Twitch and sign in to your account.
8. Visit [Twitch Drops Campaigns](https://www.twitch.tv/drops/campaigns).
9. Wait for the campaigns to load, then open the extension and click **Refresh**. If the list is incomplete, scroll down the Twitch page, wait for more campaign cards to load, and refresh again.

### Twitch connection

The extension uses the public Client ID configured in `extension/config.js`. The Twitch Developer application must support **Device Code Grant**. Never add a Client Secret, password, cookies, or OAuth tokens to the repository.

### Development status

**Implemented:**
- [x] Manifest V3 and Opera GX interface.
- [x] Twitch authorization in a separate tab.
- [x] Local storage for OAuth tokens and profile data.
- [x] Access-token validation and refresh.
- [x] Campaign-card scanning on the Twitch Drops page.
- [x] Display of detected campaigns.
- [x] Campaign selection and saved queue.
- [x] Version 4.4 redesigned interface.

**In progress / not implemented yet:**
- [ ] Reliable detection of every campaign despite Twitch UI changes.
- [ ] Automatic discovery of an eligible channel with Drops enabled.
- [ ] Automatic stream playback and reliable tracking of actual watch progress.
- [ ] Automatic Claim action after Twitch makes a reward claimable.
- [ ] Fully automated progression through the campaign queue.

> **Important:** the **Start Collecting** button currently creates and saves the queue and opens the Twitch Drops page. It does not yet automatically watch streams or earn watch progress. The extension does not fake watch time or reward status.

The scanner reads data that Twitch has already rendered in the signed-in browser tab. This is not an official public Drops API, and Twitch may change its page structure. Cookies, passwords, and OAuth tokens are not sent to Render.

### Render API

The root `server.js` is a separate API and is not involved in campaign scanning by the extension. Task and campaign arrays are stored in server memory and may reset after a restart. Render Free is not suitable for running a persistent remote browser.

### Project structure

- `extension/` — Opera GX extension.
- `server.js` — separate server API.
- `package.json` — server dependencies and start command.

### Security

- Do not publish your Twitch Client Secret.
- Never share your passwords, cookies, access tokens, or refresh tokens.
- Use the extension only with your own account and follow Twitch's terms.

---

## License

No license has been specified for this project yet.
