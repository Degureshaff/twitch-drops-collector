const $ = id => document.getElementById(id);

let apiKey = "";
let dropsData = null;
let tasks = [];
let activeTab = "campaigns";
let selectedCampaignId = null;
let expandedRewards = false;
let devicePollTimer = null;
let devicePollBusy = false;
let loading = false;

function showMessage(message, tone = "muted") {
  const el = $("message");
  el.textContent = message || "";
  el.style.color = tone === "error" ? "#ff8795" : tone === "success" ? "#45d39a" : tone === "warn" ? "#ffc66d" : "#91a2bd";
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + apiKey,
      ...(options.headers || {})
    }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "HTTP " + response.status);
  return payload;
}

function setServerConnected(connected) {
  $("serverConnect").classList.toggle("hidden", connected);
  $("serverActions").classList.toggle("hidden", !connected);
  const status = $("connectionStatus");
  status.innerHTML = "";
  const dot = document.createElement("i");
  dot.className = "status-dot" + (connected ? " online" : "");
  const text = document.createElement("span");
  text.textContent = connected ? "Сервер подключён" : "Не подключён";
  status.append(dot, text);
}

function dateText(value) {
  if (!value) return "Дата не указана";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Дата не указана";
  return date.toLocaleString("ru-RU", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit"
  });
}

function dateRange(campaign) {
  const start = campaign.startAt ? dateText(campaign.startAt) : "—";
  const end = campaign.endAt ? dateText(campaign.endAt) : "—";
  return start + " — " + end;
}

function statusLabel(campaign) {
  const raw = String(campaign.status || "").toUpperCase();
  if (campaign.inProgress) return "В ИНВЕНТАРЕ";
  if (raw.includes("UPCOMING")) return "СКОРО";
  if (raw.includes("ACTIVE")) return "АКТИВНА";
  if (raw.includes("EXPIRED") || raw.includes("ENDED") || raw.includes("COMPLETED")) return "ЗАВЕРШЕНА";
  return raw || "КАМПАНИЯ";
}

function campaignIsOpen(campaign) {
  const status = String(campaign.status || "").toUpperCase();
  if (/EXPIRED|ENDED|COMPLETED|CLOSED/.test(status)) return false;
  if (campaign.endAt) {
    const end = Date.parse(campaign.endAt);
    if (Number.isFinite(end) && end < Date.now()) return false;
  }
  return true;
}

function campaignHasInventory(campaign) {
  if (campaign.inProgress) return true;
  return (campaign.rewards || []).some(reward =>
    reward.currentMinutes !== null && reward.currentMinutes !== undefined ||
    reward.claimable || reward.claimed
  );
}

function currentCampaigns() {
  const all = dropsData?.snapshot?.campaigns || [];
  return activeTab === "campaigns"
    ? all.filter(campaignIsOpen)
    : all.filter(campaignHasInventory);
}

function setActiveTab(tab) {
  activeTab = tab;
  expandedRewards = false;
  $("campaignTab").classList.toggle("active", tab === "campaigns");
  $("inventoryTab").classList.toggle("active", tab === "inventory");
  $("campaignView").classList.toggle("hidden", tab !== "campaigns");
  $("inventoryView").classList.toggle("hidden", tab !== "inventory");
  $("listHeading").textContent = tab === "campaigns" ? "Открытые кампании" : "Инвентарь";
  renderCampaignList();
  renderSelectedCampaign();
}

function createCampaignItem(campaign) {
  const item = document.createElement("button");
  item.type = "button";
  item.className = "campaign-item" + (String(campaign.id) === String(selectedCampaignId) ? " selected" : "");
  item.addEventListener("click", () => {
    selectedCampaignId = campaign.id;
    expandedRewards = false;
    renderCampaignList();
    renderSelectedCampaign();
  });

  const coverUrl = campaign.game?.imageUrl || campaign.imageUrl;
  if (coverUrl) {
    const image = document.createElement("img");
    image.className = "campaign-cover";
    image.src = coverUrl;
    image.alt = "";
    image.loading = "lazy";
    item.append(image);
  } else {
    const placeholder = document.createElement("div");
    placeholder.className = "campaign-cover";
    placeholder.textContent = (campaign.game?.name || campaign.name || "D").slice(0, 1).toUpperCase();
    item.append(placeholder);
  }

  const copy = document.createElement("span");
  copy.className = "campaign-copy";
  const name = document.createElement("span");
  name.className = "campaign-name";
  name.textContent = campaign.game?.name || campaign.name || "Drops campaign";
  const meta = document.createElement("span");
  meta.className = "campaign-meta";
  const count = (campaign.rewards || []).length;
  meta.textContent = activeTab === "campaigns"
    ? "Доступно наград: " + count
    : "Наград в инвентаре: " + count;
  copy.append(name, meta);
  item.append(copy);
  return item;
}

function renderCampaignList() {
  const campaigns = currentCampaigns();
  const query = $("campaignSearch").value.trim().toLocaleLowerCase();
  const filtered = campaigns.filter(campaign =>
    !query ||
    String(campaign.name || "").toLocaleLowerCase().includes(query) ||
    String(campaign.game?.name || "").toLocaleLowerCase().includes(query)
  );

  $("campaignCount").textContent = String(campaigns.length);
  $("sidebarAccount").textContent = dropsData?.account
    ? "Twitch: " + (dropsData.account.displayName || dropsData.account.login)
    : "Twitch не подключён";
  $("sidebarSync").textContent = dropsData?.snapshot?.syncedAt
    ? "Обновлено " + new Date(dropsData.snapshot.syncedAt).toLocaleTimeString("ru-RU", {hour:"2-digit",minute:"2-digit"})
    : "Нет синхронизации";

  const root = $("campaignList");
  root.replaceChildren();
  if (!dropsData?.connected) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "Сначала подключи Twitch к серверу.";
    root.append(empty);
    return;
  }
  if (!filtered.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = query
      ? "Кампании по этому запросу не найдены."
      : activeTab === "campaigns"
        ? "Открытых кампаний сейчас нет."
        : "В инвентаре пока нет кампаний с прогрессом.";
    root.append(empty);
    return;
  }
  for (const campaign of filtered) root.append(createCampaignItem(campaign));
}

function rewardCard(reward) {
  const card = document.createElement("div");
  card.className = "reward-card";
  const artWrap = document.createElement("div");
  artWrap.className = "reward-art-wrap";
  if (reward.imageUrl) {
    const image = document.createElement("img");
    image.className = "reward-art";
    image.src = reward.imageUrl;
    image.alt = reward.name || "Drops reward";
    image.loading = "lazy";
    artWrap.append(image);
  } else {
    const placeholder = document.createElement("div");
    placeholder.className = "reward-art-placeholder";
    placeholder.textContent = "✦";
    artWrap.append(placeholder);
  }
  const name = document.createElement("div");
  name.className = "reward-name";
  name.textContent = reward.name || "Twitch Drop";

  const time = document.createElement("div");
  time.className = "reward-time";
  if (reward.requiredMinutes !== null && reward.requiredMinutes !== undefined) {
    const hours = reward.requiredMinutes / 60;
    time.textContent = hours >= 1
      ? (Number.isInteger(hours) ? hours : hours.toFixed(1)) + " ч"
      : reward.requiredMinutes + " мин";
  } else {
    time.textContent = reward.kind === "EVENT_BASED" ? "За событие" : reward.kind === "MANUAL" ? "Условие кампании" : "Время не указано";
  }

  card.append(artWrap, name, time);
  if (reward.currentMinutes !== null && reward.currentMinutes !== undefined &&
      reward.requiredMinutes !== null && reward.requiredMinutes !== undefined && reward.requiredMinutes > 0) {
    const percent = Math.min(100, Math.max(0, reward.currentMinutes / reward.requiredMinutes * 100));
    const progress = document.createElement("div");
    progress.className = "reward-progress";
    const bar = document.createElement("span");
    bar.style.width = percent + "%";
    progress.append(bar);
    card.append(progress);
    const progressText = document.createElement("div");
    progressText.className = "reward-state";
    progressText.textContent = reward.currentMinutes + " / " + reward.requiredMinutes + " мин";
    card.append(progressText);
  } else {
    const state = document.createElement("div");
    state.className = "reward-state" + (reward.claimable ? " ready" : reward.claimed ? " claimed" : "");
    state.textContent = reward.claimed ? "Получено" : reward.claimable ? "Доступно к получению" : "";
    card.append(state);
  }
  return card;
}

function renderSelectedCampaign() {
  const campaigns = currentCampaigns();
  if (selectedCampaignId === null || !campaigns.some(item => String(item.id) === String(selectedCampaignId))) {
    selectedCampaignId = campaigns[0]?.id ?? null;
  }
  const campaign = campaigns.find(item => String(item.id) === String(selectedCampaignId));
  const root = activeTab === "campaigns" ? $("selectedCampaign") : $("inventoryContent");
  root.replaceChildren();

  if (!dropsData?.connected) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.innerHTML = "<strong>Подключи Twitch</strong>Серверу нужно разрешение твоего аккаунта, чтобы получить кампании и награды.";
    root.append(empty);
    return;
  }
  if (!campaign) {
    const empty = document.createElement("div");
    empty.className = "empty";
    const title = document.createElement("strong");
    title.textContent = activeTab === "campaigns" ? "Нет открытых кампаний" : "Инвентарь пока пуст";
    const text = document.createElement("span");
    text.textContent = activeTab === "campaigns"
      ? "Twitch не вернул активных или предстоящих кампаний для этого аккаунта."
      : "Когда Twitch отобразит прогресс по кампании, она появится здесь.";
    empty.append(title, text);
    root.append(empty);
    return;
  }

  const card = document.createElement("article");
  card.className = "details-card";
  const head = document.createElement("div");
  head.className = "details-head";
  const headingCopy = document.createElement("div");
  headingCopy.style.minWidth = "0";
  const title = document.createElement("h2");
  title.className = "details-title";
  title.textContent = campaign.name || "Twitch Drops campaign";
  const dates = document.createElement("div");
  dates.className = "details-dates";
  dates.textContent = dateRange(campaign);
  const game = document.createElement("div");
  game.className = "details-game";
  const linkState = campaign.eligible === true ? " · АККАУНТ СВЯЗАН" : campaign.eligible === false ? " · НУЖНО СВЯЗАТЬ ИГРУ" : "";
  game.textContent = (campaign.game?.name || "Игра не указана") + " · " + statusLabel(campaign) + linkState;
  headingCopy.append(title, dates, game);

  const actions = document.createElement("div");
  actions.className = "join-actions";
  if (activeTab === "campaigns") {
    const join = document.createElement("button");
    join.className = "btn primary";
    join.textContent = "В очередь";
    join.title = "Добавить кампанию в серверную очередь мониторинга";
    const duplicate = tasks.some(task =>
      String(task.campaign || "").toLocaleLowerCase() === String(campaign.name || "").toLocaleLowerCase() &&
      task.active
    );
    join.disabled = duplicate || !campaign.game?.name || campaign.game.name === "Unknown game";
    join.textContent = duplicate ? "Уже в очереди" : "В очередь";
    join.addEventListener("click", () => joinCampaign(campaign, join));
    actions.append(join);
  } else {
    const open = document.createElement("a");
    open.className = "btn primary";
    open.href = "https://www.twitch.tv/drops/inventory";
    open.target = "_blank";
    open.rel = "noopener";
    open.textContent = "Открыть Twitch Inventory";
    actions.append(open);
  }
  head.append(headingCopy, actions);

  const rewardsArea = document.createElement("div");
  rewardsArea.className = "rewards-area";
  const rewards = campaign.rewards || [];
  const summary = document.createElement("div");
  summary.className = "list-summary";
  const totalText = document.createElement("strong");
  totalText.textContent = "Награды: " + rewards.length;
  summary.append(totalText);
  if (campaign.accountLinkUrl) {
    const accountLink = document.createElement("a");
    accountLink.href = campaign.accountLinkUrl;
    accountLink.target = "_blank";
    accountLink.rel = "noopener";
    accountLink.textContent = "Связать игровой аккаунт ↗";
    summary.append(accountLink);
  }
  if (campaign.detailsUrl) {
    const detailsLink = document.createElement("a");
    detailsLink.href = campaign.detailsUrl;
    detailsLink.target = "_blank";
    detailsLink.rel = "noopener";
    detailsLink.textContent = "Правила кампании ↗";
    summary.append(detailsLink);
  }
  rewardsArea.append(summary);

  if (!rewards.length) {
    const noRewards = document.createElement("div");
    noRewards.className = "empty";
    noRewards.textContent = dropsData.snapshot?.campaignDetailsError
      ? "Twitch вернул кампанию, но не удалось загрузить подробности наград: " + dropsData.snapshot.campaignDetailsError
      : "В данных Twitch нет списка наград для этой кампании.";
    rewardsArea.append(noRewards);
  } else {
    const grid = document.createElement("div");
    grid.className = "reward-grid";
    const visibleRewards = expandedRewards ? rewards : rewards.slice(0, 5);
    for (const reward of visibleRewards) grid.append(rewardCard(reward));
    rewardsArea.append(grid);
    if (rewards.length > 5) {
      const more = document.createElement("div");
      more.className = "more-row";
      const button = document.createElement("button");
      button.className = "btn";
      button.textContent = expandedRewards ? "Свернуть награды" : "Посмотреть все ›";
      button.addEventListener("click", () => {
        expandedRewards = !expandedRewards;
        renderSelectedCampaign();
      });
      more.append(button);
      rewardsArea.append(more);
    }
  }

  card.append(head, rewardsArea);
  root.append(card);
}

async function joinCampaign(campaign, button) {
  button.disabled = true;
  button.textContent = "Добавление…";
  try {
    const result = await api("/api/manage/tasks", {
      method: "POST",
      body: JSON.stringify({
        campaign: campaign.name,
        game: campaign.game.name
      })
    });
    await api("/api/manage/tasks/" + encodeURIComponent(result.task.id) + "/start", {
      method: "POST",
      body: "{}"
    });
    await loadData();
    showMessage("Кампания добавлена в серверную очередь мониторинга. Это не запускает просмотр и не начисляет время Drops.", "success");
  } catch (error) {
    showMessage("Не удалось добавить кампанию: " + error.message, "error");
    button.disabled = false;
    button.textContent = "В очередь";
  }
}

function renderTasks() {
  $("taskCount").textContent = String(tasks.length);
  if (!tasks.length) {
    $("taskSummary").textContent = "Задач пока нет.";
    return;
  }
  const active = tasks.filter(task => task.active).length;
  const runningNames = tasks.filter(task => task.active).slice(0, 3).map(task =>
    (task.campaign || task.game) + " — " + task.status
  );
  $("taskSummary").textContent = active + " активных из " + tasks.length +
    (runningNames.length ? " · " + runningNames.join(" · ") : "");
}

function renderStatus(status) {
  const account = status.twitchAccount;
  $("serverInfo").textContent = "Хранилище: " + status.storage + " · Worker: " + status.worker.status;
  if (account?.connected) {
    $("linkTwitch").textContent = "Переподключить";
    $("unlinkTwitch").disabled = false;
    $("syncDrops").disabled = false;
  } else {
    $("linkTwitch").textContent = "Подключить Twitch";
    $("unlinkTwitch").disabled = true;
    $("syncDrops").disabled = true;
  }
}

async function loadData() {
  if (!apiKey || loading) return;
  loading = true;
  try {
    const [status, taskData, drops] = await Promise.all([
      api("/api/manage/status"),
      api("/api/manage/tasks"),
      api("/api/manage/twitch/drops")
    ]);
    tasks = taskData.tasks || [];
    dropsData = drops;
    setServerConnected(true);
    renderStatus(status);
    renderTasks();
    const snapshot = drops.snapshot;
    $("syncInfo").textContent = snapshot?.syncedAt
      ? "Синхронизировано: " + dateText(snapshot.syncedAt) +
        (snapshot.campaignDetailsError ? " · часть деталей недоступна" : "")
      : "Данные ещё не загружены";
    renderCampaignList();
    renderSelectedCampaign();
    if (drops.syncError && !snapshot) {
      showMessage("Ошибка синхронизации Twitch: " + drops.syncError.message, "error");
    }
  } catch (error) {
    showMessage(error.message, "error");
    setServerConnected(false);
  } finally {
    loading = false;
  }
}

async function connectServer() {
  const candidate = $("apiKey").value.trim();
  if (!candidate) return showMessage("Введи TDA_API_KEY из настроек Render.", "warn");
  const previous = apiKey;
  apiKey = candidate;
  try {
    await loadData();
    if (!dropsData && !tasks.length) throw new Error("Не удалось загрузить данные сервера.");
    sessionStorage.setItem("tdaManagerKey", apiKey);
    showMessage("Подключение к серверу успешно.", "success");
  } catch (error) {
    apiKey = previous;
    setServerConnected(false);
    showMessage(error.message, "error");
  }
}

async function linkTwitch() {
  try {
    if (!apiKey) throw new Error("Сначала подключи сервер.");
    const result = await api("/api/manage/twitch/device/start", { method: "POST", body: "{}" });
    $("deviceFlow").classList.remove("hidden");
    $("deviceCode").textContent = result.userCode;
    $("deviceLink").href = result.verificationUri;
    $("deviceStatus").textContent = "Код действует около " + Math.ceil(result.expiresIn / 60) + " минут. Подтверди его на Twitch.";
    window.open(result.verificationUri, "_blank", "noopener");
    clearInterval(devicePollTimer);
    devicePollTimer = setInterval(pollDeviceAuthorization, Math.max(5000, result.interval * 1000));
    showMessage("Подтверди код в Twitch. После авторизации список загрузится автоматически.", "success");
  } catch (error) {
    showMessage(error.message, "error");
  }
}

async function pollDeviceAuthorization() {
  if (devicePollBusy || !apiKey) return;
  devicePollBusy = true;
  try {
    const result = await api("/api/manage/twitch/device/poll", { method: "POST", body: "{}" });
    if (result.status === "pending") {
      $("deviceStatus").textContent = "Ожидаю подтверждения в Twitch…";
      return;
    }
    clearInterval(devicePollTimer);
    devicePollTimer = null;
    if (result.status === "connected") {
      $("deviceStatus").textContent = "Подключён аккаунт " + result.account.displayName;
      $("deviceFlow").classList.add("hidden");
      showMessage("Twitch подключён. Загружаю кампании и награды…", "success");
      await api("/api/manage/twitch/drops/sync", { method: "POST", body: "{}" });
      await loadData();
      showMessage("Список кампаний и наград загружен с Twitch.", "success");
    } else {
      $("deviceStatus").textContent = result.status === "expired" ? "Код авторизации истёк." : "Авторизация отменена.";
      showMessage($("deviceStatus").textContent, "warn");
    }
  } catch (error) {
    clearInterval(devicePollTimer);
    devicePollTimer = null;
    $("deviceStatus").textContent = error.message;
    showMessage(error.message, "error");
  } finally {
    devicePollBusy = false;
  }
}

async function syncDrops() {
  try {
    $("syncDrops").disabled = true;
    $("syncDrops").textContent = "Синхронизация…";
    await api("/api/manage/twitch/drops/sync", { method: "POST", body: "{}" });
    await loadData();
    showMessage("Список кампаний и прогресс обновлены.", "success");
  } catch (error) {
    showMessage("Не удалось обновить данные Twitch: " + error.message, "error");
  } finally {
    $("syncDrops").textContent = "Синхронизировать";
    $("syncDrops").disabled = !dropsData?.connected;
  }
}

async function unlinkTwitch() {
  try {
    await api("/api/manage/twitch/account", { method: "DELETE" });
    dropsData = null;
    await loadData();
    showMessage("Twitch отключён от Render. Сохранённые OAuth-токены удалены.", "success");
  } catch (error) {
    showMessage(error.message, "error");
  }
}

$("connect").addEventListener("click", connectServer);
$("disconnect").addEventListener("click", () => {
  sessionStorage.removeItem("tdaManagerKey");
  apiKey = "";
  dropsData = null;
  tasks = [];
  setServerConnected(false);
  renderCampaignList();
  renderSelectedCampaign();
  renderTasks();
  showMessage("Ключ подключения очищен.");
});
$("linkTwitch").addEventListener("click", linkTwitch);
$("unlinkTwitch").addEventListener("click", unlinkTwitch);
$("syncDrops").addEventListener("click", syncDrops);
$("refreshDrops").addEventListener("click", syncDrops);
$("campaignTab").addEventListener("click", () => setActiveTab("campaigns"));
$("inventoryTab").addEventListener("click", () => setActiveTab("inventory"));
$("campaignSearch").addEventListener("input", renderCampaignList);
$("copyDeviceCode").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("deviceCode").textContent);
    showMessage("Код скопирован.", "success");
  } catch {
    showMessage("Не удалось скопировать. Выдели код и скопируй вручную.", "warn");
  }
});

const savedKey = sessionStorage.getItem("tdaManagerKey");
if (savedKey) {
  apiKey = savedKey;
  $("apiKey").value = savedKey;
  loadData();
} else {
  setServerConnected(false);
  renderCampaignList();
  renderSelectedCampaign();
}
