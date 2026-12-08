const $ = id => document.getElementById(id);
let apiKey = "";
let devicePollTimer = null;
let devicePollBusy = false;

function show(message, type) {
  const el = $("message");
  el.textContent = message || "";
  el.className = type || "muted";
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

function setConnected(value) {
  apiKey = value || "";
  $("apiKey").value = apiKey;
  $("connection").textContent = apiKey ? "КЛЮЧ ВВЕДЁН" : "НЕТ ПОДКЛЮЧЕНИЯ";
}

function time(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function renderDrops(data) {
  const connected = Boolean(data?.connected);
  $("twitchAccountState").textContent = connected
    ? "ПОДКЛЮЧЁН: " + (data.account?.displayName || data.account?.login)
    : "НЕ ПОДКЛЮЧЁН";
  $("linkTwitch").textContent = connected ? "Переподключить Twitch" : "Подключить Twitch к Render";
  $("unlinkTwitch").disabled = !connected;
  $("syncDrops").disabled = !connected;

  const snapshot = data?.snapshot;
  $("dropsUpdated").textContent = snapshot?.syncedAt
    ? "Синхронизировано: " + time(snapshot.syncedAt) + " · Кампаний: " + snapshot.campaignCount +
      " · С прогрессом: " + snapshot.inProgressCount +
      (snapshot.campaignDetailsError ? " · детали наград: не получены" : "")
    : "Список ещё не загружался.";

  const root = $("dropsList");
  root.replaceChildren();

  if (!connected) {
    root.textContent = "Подключи Twitch к серверу, чтобы автоматически получить кампании и награды.";
    return;
  }
  if (!snapshot) {
    root.textContent = data.syncError?.message || "Пока нет сохранённого списка. Нажми «Обновить список».";
    return;
  }
  if (!snapshot.campaigns?.length) {
    root.textContent = "Twitch вернул пустой список доступных кампаний для этого аккаунта.";
    return;
  }

  for (const campaign of snapshot.campaigns) {
    const card = document.createElement("div");
    card.className = "task";
    if (campaign.imageUrl) {
      const image = document.createElement("img");
      image.src = campaign.imageUrl;
      image.alt = "";
      image.width = 48;
      image.height = 48;
      image.loading = "lazy";
      image.style.objectFit = "cover";
      image.style.borderRadius = "8px";
      card.append(image);
    }
    const heading = document.createElement("div");
    heading.className = "row";
    const name = document.createElement("strong");
    name.textContent = campaign.name + " · " + (campaign.game?.name || "Игра не указана");
    const status = document.createElement("span");
    status.className = "pill";
    status.textContent = campaign.status + (campaign.inProgress ? " · ПРОГРЕСС ЕСТЬ" : "");
    heading.append(name, status);

    const dates = document.createElement("p");
    dates.className = "muted";
    dates.textContent = "Начало: " + time(campaign.startAt) + " · Окончание: " + time(campaign.endAt);
    card.append(heading, dates);

    const rewards = document.createElement("div");
    rewards.className = "muted";
    if (!campaign.rewards?.length) {
      rewards.textContent = "Награды не вернулись в данных этой кампании.";
    } else {
      for (const reward of campaign.rewards) {
        const row = document.createElement("div");
        row.className = "row";
        row.style.marginTop = "7px";
        if (reward.imageUrl) {
          const rewardImage = document.createElement("img");
          rewardImage.src = reward.imageUrl;
          rewardImage.alt = "";
          rewardImage.width = 32;
          rewardImage.height = 32;
          rewardImage.loading = "lazy";
          rewardImage.style.objectFit = "contain";
          row.append(rewardImage);
        }
        const rewardName = document.createElement("span");
        const kindLabel = reward.kind === "TIME_BASED" ? "Просмотр" : reward.kind === "EVENT_BASED" ? "Событие" : "Ручная";
        rewardName.textContent = reward.name + " · " + kindLabel;
        row.append(rewardName);

        if (reward.currentMinutes !== null && reward.requiredMinutes !== null) {
          const progress = document.createElement("span");
          progress.className = "pill";
          progress.textContent = reward.currentMinutes + " / " + reward.requiredMinutes + " мин";
          row.append(progress);
        } else if (reward.claimable) {
          const ready = document.createElement("span");
          ready.className = "pill good";
          ready.textContent = "Доступна";
          row.append(ready);
        } else if (reward.claimed) {
          const claimed = document.createElement("span");
          claimed.className = "pill good";
          claimed.textContent = "Получена";
          row.append(claimed);
        }
        rewards.append(row);
      }
    }
    card.append(rewards);

    if (campaign.detailsUrl) {
      const details = document.createElement("a");
      details.href = campaign.detailsUrl;
      details.target = "_blank";
      details.rel = "noopener";
      details.textContent = "Подробности кампании";
      details.className = "muted";
      card.append(details);
    }
    if (campaign.accountLinkUrl) {
      const link = document.createElement("a");
      link.href = campaign.accountLinkUrl;
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = "Связать игровой аккаунт";
      link.className = "muted";
      card.append(link);
    }
    root.append(card);
  }
}

async function load() {
  if (!apiKey) return show("Сначала введи TDA_API_KEY из Render.", "warn");
  const [status, taskData, dropsData] = await Promise.all([
    api("/api/manage/status"),
    api("/api/manage/tasks"),
    api("/api/manage/twitch/drops")
  ]);
  const workerState = status.worker.status;
  $("serverInfo").textContent = "Хранилище: " + status.storage;
  $("status").innerHTML =
    "Twitch API: <b class='" + (status.twitchConfigured ? "good" : "error") + "'>" +
    (status.twitchConfigured ? "настроен" : "не настроен") + "</b><br>" +
    "Worker: <b class='" + (workerState === "ok" ? "good" : "warn") + "'>" + workerState +
    "</b><br>Последний сигнал: " + time(status.worker.heartbeat?.at) +
    "<br>Синхронизация Drops: " + (status.twitchAccount?.connected ? "подключена" : "не подключена") +
    "<br>Воспроизведение и Claim автоматически не выполняются";
  renderTasks(taskData.tasks || []);
  renderDrops(dropsData);
}

function renderTasks(tasks) {
  $("taskCount").textContent = String(tasks.length);
  const root = $("tasks");
  root.replaceChildren();
  if (!tasks.length) {
    root.textContent = "Очередь пока пуста.";
    return;
  }
  for (const task of tasks) {
    const card = document.createElement("div");
    card.className = "task";
    const heading = document.createElement("div");
    heading.className = "row";
    const title = document.createElement("strong");
    title.textContent = task.campaign + " · " + task.game;
    const state = document.createElement("span");
    state.className = "pill";
    state.textContent = task.status;
    heading.append(title, state);

    const detail = document.createElement("p");
    detail.className = "muted";
    const stream = task.currentStream;
    detail.textContent = stream
      ? "Найден канал: " + stream.name + " (@" + stream.login + ") · " + stream.viewers +
        " зрителей · " + stream.url
      : "Текущий подходящий канал пока не найден.";
    const meta = document.createElement("p");
    meta.className = "muted";
    meta.textContent = "Проверка: " + time(task.lastCheckedAt) +
      " · переходов-кандидатов: " + (task.switchCount || 0) +
      (task.lastError ? " · ошибка: " + task.lastError : "");

    const actions = document.createElement("div");
    actions.className = "row";
    const start = document.createElement("button");
    start.textContent = "Запустить мониторинг";
    start.disabled = !!task.active;
    start.onclick = async () => {
      try {
        await api("/api/manage/tasks/" + encodeURIComponent(task.id) + "/start", { method: "POST", body: "{}" });
        await load();
      } catch (e) { show(e.message, "error"); }
    };
    const stop = document.createElement("button");
    stop.className = "secondary";
    stop.textContent = "Остановить";
    stop.disabled = !task.active;
    stop.onclick = async () => {
      try {
        await api("/api/manage/tasks/" + encodeURIComponent(task.id) + "/stop", { method: "POST", body: "{}" });
        await load();
      } catch (e) { show(e.message, "error"); }
    };
    const remove = document.createElement("button");
    remove.className = "danger";
    remove.textContent = "Удалить";
    remove.onclick = async () => {
      try {
        await api("/api/manage/tasks/" + encodeURIComponent(task.id), { method: "DELETE" });
        await load();
      } catch (e) { show(e.message, "error"); }
    };
    actions.append(start, stop, remove);
    card.append(heading, detail, meta, actions);
    root.append(card);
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
      $("deviceStatus").textContent = "Аккаунт " + result.account.displayName + " подключён к Render.";
      $("deviceFlow").hidden = true;
      show("Twitch подключён. Получаю список кампаний и инвентарь…", "good");
      await api("/api/manage/twitch/drops/sync", { method: "POST", body: "{}" });
      await load();
      show("Twitch-аккаунт подключён. Кампании и прогресс загружены.", "good");
    } else {
      $("deviceStatus").textContent = result.status === "expired" ? "Код авторизации истёк." : "Авторизация отменена.";
      show($("deviceStatus").textContent, "warn");
    }
  } catch (error) {
    clearInterval(devicePollTimer);
    devicePollTimer = null;
    $("deviceStatus").textContent = error.message;
    show(error.message, "error");
  } finally {
    devicePollBusy = false;
  }
}

$("connect").onclick = async () => {
  const candidate = $("apiKey").value.trim();
  if (!candidate) return show("Введи ключ из Render.", "warn");
  const previous = apiKey;
  setConnected(candidate);
  try {
    await load();
    show("Подключение к серверному менеджеру успешно.", "good");
    sessionStorage.setItem("tdaManagerKey", candidate);
  } catch (error) {
    setConnected(previous);
    show(error.message, "error");
  }
};

$("disconnect").onclick = () => {
  sessionStorage.removeItem("tdaManagerKey");
  setConnected("");
  show("Ключ очищен из этой вкладки.");
};

$("refresh").onclick = () => load().then(() => show("Данные обновлены.", "good")).catch(e => show(e.message, "error"));

$("linkTwitch").onclick = async () => {
  try {
    if (!apiKey) throw new Error("Сначала подключи серверный менеджер через TDA_API_KEY.");
    const result = await api("/api/manage/twitch/device/start", { method: "POST", body: "{}" });
    $("deviceFlow").hidden = false;
    $("deviceCode").textContent = result.userCode;
    $("deviceLink").href = result.verificationUri;
    $("deviceStatus").textContent = "Код действует около " + Math.ceil(result.expiresIn / 60) + " минут. Подтверди его на Twitch.";
    window.open(result.verificationUri, "_blank", "noopener");
    clearInterval(devicePollTimer);
    devicePollTimer = setInterval(pollDeviceAuthorization, Math.max(5000, result.interval * 1000));
    show("Код авторизации создан. Подтверди вход в Twitch.", "good");
  } catch (error) { show(error.message, "error"); }
};

$("copyDeviceCode").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("deviceCode").textContent);
    show("Код скопирован.", "good");
  } catch {
    show("Не удалось скопировать код. Выдели его и скопируй вручную.", "warn");
  }
};

$("unlinkTwitch").onclick = async () => {
  try {
    await api("/api/manage/twitch/account", { method: "DELETE" });
    clearInterval(devicePollTimer);
    await load();
    show("Twitch отключён от Render. Сохранённые OAuth-токены удалены.", "good");
  } catch (error) { show(error.message, "error"); }
};

$("syncDrops").onclick = async () => {
  try {
    $("syncDrops").disabled = true;
    $("syncDrops").textContent = "Синхронизация…";
    const result = await api("/api/manage/twitch/drops/sync", { method: "POST", body: "{}" });
    renderDrops({ connected: true, account: result.snapshot.account, snapshot: result.snapshot });
    show("Кампании и прогресс обновлены из Twitch.", "good");
  } catch (error) {
    show(error.message, "error");
  } finally {
    $("syncDrops").textContent = "Обновить список";
    $("syncDrops").disabled = $("twitchAccountState").textContent.startsWith("НЕ ПОДКЛЮЧЁН");
  }
};

const saved = sessionStorage.getItem("tdaManagerKey");
if (saved) {
  setConnected(saved);
  load().catch(error => show(error.message, "error"));
}
