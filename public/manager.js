const $ = id => document.getElementById(id);
let apiKey = "";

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

async function load() {
  if (!apiKey) return show("Сначала введи TDA_API_KEY из Render.", "warn");
  const [status, taskData] = await Promise.all([
    api("/api/manage/status"),
    api("/api/manage/tasks")
  ]);
  const workerState = status.worker.status;
  $("serverInfo").textContent = "Хранилище: " + status.storage;
  $("status").innerHTML =
    "Twitch API: <b class='" + (status.twitchConfigured ? "good" : "error") + "'>" +
    (status.twitchConfigured ? "настроен" : "не настроен") + "</b><br>" +
    "Worker: <b class='" + (workerState === "ok" ? "good" : "warn") + "'>" + workerState +
    "</b><br>Последний сигнал: " + time(status.worker.heartbeat?.at) +
    "<br>Мониторинг каналов: " + (status.capabilities.liveStatusMonitoring ? "доступен" : "недоступен") +
    "<br>Воспроизведение и Claim: не выполняются сервером";
  renderTasks(taskData.tasks || []);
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
      try { await api("/api/manage/tasks/" + encodeURIComponent(task.id) + "/start", { method: "POST", body: "{}" }); await load(); }
      catch (e) { show(e.message, "error"); }
    };
    const stop = document.createElement("button");
    stop.className = "secondary";
    stop.textContent = "Остановить";
    stop.disabled = !task.active;
    stop.onclick = async () => {
      try { await api("/api/manage/tasks/" + encodeURIComponent(task.id) + "/stop", { method: "POST", body: "{}" }); await load(); }
      catch (e) { show(e.message, "error"); }
    };
    const remove = document.createElement("button");
    remove.className = "danger";
    remove.textContent = "Удалить";
    remove.onclick = async () => {
      try { await api("/api/manage/tasks/" + encodeURIComponent(task.id), { method: "DELETE" }); await load(); }
      catch (e) { show(e.message, "error"); }
    };
    actions.append(start, stop, remove);
    card.append(heading, detail, meta, actions);
    root.append(card);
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

$("add").onclick = async () => {
  try {
    if (!apiKey) throw new Error("Сначала подключи сервер.");
    const campaign = $("campaign").value.trim();
    const game = $("game").value.trim();
    await api("/api/manage/tasks", { method: "POST", body: JSON.stringify({ campaign, game }) });
    $("campaign").value = "";
    await load();
    show("Задача добавлена в серверную очередь. Нажми «Запустить мониторинг».", "good");
  } catch (error) {
    show(error.message, "error");
  }
};

const saved = sessionStorage.getItem("tdaManagerKey");
if (saved) {
  setConnected(saved);
  load().catch(error => show(error.message, "error"));
}
