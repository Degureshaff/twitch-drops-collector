const $ = id => document.getElementById(id);
let campaigns = [];
let selected = new Set();
let currentUser = null;

const normalize = value => (value || "").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function setRunMessage(message, error = false) {
  const el = $("runStatus");
  if (el) {
    el.textContent = message;
    el.style.color = error ? "#fca5a5" : "#a995bd";
  }
}

async function getAccessToken(forceRefresh = false) {
  const data = await chrome.storage.local.get("twitchTokens");
  const saved = data.twitchTokens;

  if (!saved?.access_token) {
    throw new Error("Аккаунт Twitch не подключён. Нажми «Подключить».");
  }

  if (!forceRefresh) {
    let validation;
    try {
      validation = await fetch("https://id.twitch.tv/oauth2/validate", {
        headers: { Authorization: "OAuth " + saved.access_token }
      });
    } catch {
      throw new Error("Не удалось проверить авторизацию Twitch. Проверь интернет.");
    }
    if (validation.ok) return saved.access_token;
  }

  if (!saved.refresh_token) {
    await chrome.storage.local.remove(["twitchTokens", "twitchUser"]);
    throw new Error("Сессия Twitch истекла. Подключи аккаунт заново.");
  }

  const body = new URLSearchParams({
    client_id: globalThis.APP_CONFIG.twitchClientId,
    grant_type: "refresh_token",
    refresh_token: saved.refresh_token
  });

  let response;
  try {
    response = await fetch("https://id.twitch.tv/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body
    });
  } catch {
    throw new Error("Не удалось обновить сессию Twitch. Проверь интернет.");
  }

  const refreshed = await response.json().catch(() => ({}));
  if (!response.ok || !refreshed.access_token) {
    await chrome.storage.local.remove(["twitchTokens", "twitchUser"]);
    throw new Error("Не удалось обновить сессию Twitch. Нажми «Подключить» ещё раз.");
  }

  const nextTokens = {
    access_token: refreshed.access_token,
    refresh_token: refreshed.refresh_token || null,
    expires_at: Date.now() + (refreshed.expires_in || 0) * 1000,
    scope: refreshed.scope || []
  };
  await chrome.storage.local.set({ twitchTokens: nextTokens });
  return nextTokens.access_token;
}

async function helixGet(path) {
  const request = async token => fetch("https://api.twitch.tv/helix" + path, {
    headers: {
      "Client-Id": globalThis.APP_CONFIG.twitchClientId,
      Authorization: "Bearer " + token
    }
  });

  let token = await getAccessToken(false);
  let response = await request(token);

  if (response.status === 401) {
    token = await getAccessToken(true);
    response = await request(token);
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = payload.message || response.statusText || "ошибка Twitch API";
    throw new Error("Twitch API: " + detail + " (" + response.status + ")");
  }
  return payload;
}

async function findDropsStream(gameQuery) {
  const categoryUrl = new URLSearchParams({ query: gameQuery, first: "10" });
  const categoryData = await helixGet("/search/categories?" + categoryUrl.toString());
  const categories = Array.isArray(categoryData.data) ? categoryData.data : [];

  if (!categories.length) {
    throw new Error("Twitch не нашёл категорию «" + gameQuery + "». Укажи точное название игры на английском.");
  }

  const wanted = normalize(gameQuery);
  const ranked = categories.map(category => {
    const actual = normalize(category.name);
    let score = 0;
    if (actual === wanted) score = 100;
    else if (actual.startsWith(wanted) || wanted.startsWith(actual)) score = 75;
    else if (actual.includes(wanted) || wanted.includes(actual)) score = 60;
    return { category, score };
  }).sort((a, b) => b.score - a.score);

  if (!ranked.length || ranked[0].score < 55) {
    throw new Error("Не удалось точно сопоставить «" + gameQuery + "» с категорией Twitch. Введи точное название игры.");
  }

  const category = ranked[0].category;
  let cursor = "";
  let eligible = [];

  // Check up to three official Helix pages (300 streams maximum).
  for (let page = 0; page < 3; page++) {
    const streamParams = new URLSearchParams({ game_id: category.id, first: "100" });
    if (cursor) streamParams.set("after", cursor);

    const streamData = await helixGet("/streams?" + streamParams.toString());
    const streams = Array.isArray(streamData.data) ? streamData.data : [];
    eligible = eligible.concat(streams.filter(stream =>
      stream.type === "live" &&
      Array.isArray(stream.tags) &&
      stream.tags.some(tag => normalize(tag) === "dropsenabled")
    ));

    if (eligible.length || !streamData.pagination?.cursor) break;
    cursor = streamData.pagination.cursor;
  }

  const ownLogin = (currentUser?.login || "").toLowerCase();
  eligible = eligible.filter(stream => (stream.user_login || "").toLowerCase() !== ownLogin);
  eligible.sort((a, b) => (b.viewer_count || 0) - (a.viewer_count || 0));

  if (!eligible.length) {
    throw new Error("В категории «" + category.name + "» сейчас не найдено LIVE-эфиров с тегом DropsEnabled.");
  }

  return { category, stream: eligible[0], count: eligible.length };
}

async function openChannel(login) {
  const tabs = await chrome.tabs.query({ url: "https://www.twitch.tv/*" });
  const existing = tabs.find(tab => {
    try {
      const url = new URL(tab.url);
      const firstPath = url.pathname.split("/").filter(Boolean)[0] || "";
      return firstPath.toLowerCase() === login.toLowerCase();
    } catch {
      return false;
    }
  });

  if (existing) {
    await chrome.tabs.update(existing.id, { active: true });
    try {
      const ping = await chrome.tabs.sendMessage(existing.id, { type: "TDA_PLAYER_PING" });
      if (!ping?.ok || ping.channel !== login.toLowerCase()) {
        await chrome.tabs.reload(existing.id);
      }
    } catch {
      // A tab left open before the extension update may not have the new content script.
      await chrome.tabs.reload(existing.id);
    }
    return existing.id;
  }

  const tab = await chrome.tabs.create({
    url: "https://www.twitch.tv/" + encodeURIComponent(login),
    active: true
  });
  return tab.id;
}

async function render() {
  const data = await chrome.storage.local.get([
    "twitchUser", "dropCampaigns", "dropScanMeta", "dropQueue",
    "dropRunState", "dropProgress", "watchPlayback"
  ]);

  currentUser = data.twitchUser || null;
  campaigns = Array.isArray(data.dropCampaigns) ? data.dropCampaigns : [];
  selected = new Set(Array.isArray(data.dropQueue) ? data.dropQueue : []);

  if ($("campaignMetric")) $("campaignMetric").textContent = campaigns.length;
  if ($("queueMetric")) $("queueMetric").textContent = selected.size;
  if ($("queueSummary")) $("queueSummary").textContent =
    selected.size ? ("Выбрано: " + selected.size) : "Выбери кампании";

  const progressItems = Array.isArray(data.dropProgress?.items) ? data.dropProgress.items : [];
  const progress = progressItems[0];

  if ($("progressTitle")) $("progressTitle").textContent = progress?.title || "Прогресс просмотра";
  if ($("progressPercent")) $("progressPercent").textContent = progress ? progress.percent + "%" : "—";
  if ($("progressFill")) $("progressFill").style.width = progress ? progress.percent + "%" : "0%";
  if ($("progressRemaining")) {
    $("progressRemaining").textContent = progress
      ? (progress.remainingPercent === 0
        ? "Награда готова к получению"
        : "Осталось примерно " + progress.remainingPercent + "% просмотра")
      : "Осталось: нет данных";
  }
  if ($("progressUpdated")) {
    $("progressUpdated").textContent = data.dropProgress?.scannedAt
      ? "Последняя проверка: " + new Date(data.dropProgress.scannedAt).toLocaleTimeString()
      : "Открой Twitch → Drops → Инвентарь для чтения прогресса.";
  }

  $("account").textContent = currentUser
    ? currentUser.display_name || currentUser.login || "Подключён"
    : "Не подключён";
  $("status").textContent = currentUser ? "ПОДКЛЮЧЁН" : "НЕ ПОДКЛЮЧЁН";
  $("status").style.color = currentUser ? "#6ee7b7" : "#fca5a5";
  $("connect").hidden = !!currentUser;
  $("disconnect").hidden = !currentUser;

  $("scanInfo").textContent = data.dropScanMeta?.scannedAt
    ? "Найдено: " + campaigns.length + " · " + new Date(data.dropScanMeta.scannedAt).toLocaleTimeString()
    : "Открой «Все кампании» на Twitch";

  $("campaignList").replaceChildren();

  if (!campaigns.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.innerHTML = '<div class="orb">✦</div><p>Пока нет считанных кампаний. Открой Twitch → Drops → Все кампании и нажми «Обновить».</p><button id="openDropsInline">Открыть кампании Twitch</button>';
    $("campaignList").append(empty);
    $("openDropsInline").addEventListener("click", () =>
      openDrops().catch(e => setRunMessage("Не удалось открыть Twitch: " + e.message, true))
    );
  }

  campaigns.forEach(campaign => {
    const card = document.createElement("label");
    card.className = "campaign";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = selected.has(campaign.title);
    checkbox.addEventListener("change", async () => {
      if (checkbox.checked) {
        selected.add(campaign.title);
        if (!$("gameSearch").value.trim()) $("gameSearch").value = campaign.title;
      } else {
        selected.delete(campaign.title);
      }
      await saveQueue();
    });

    if (campaign.image) {
      const img = document.createElement("img");
      img.src = campaign.image;
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      card.append(img);
    }

    const body = document.createElement("span");
    body.className = "campaignBody";
    const title = document.createElement("strong");
    title.textContent = campaign.title || "Кампания Twitch Drops";
    const sub = document.createElement("span");
    sub.textContent = [campaign.publisher, campaign.dates].filter(Boolean).join(" · ");
    body.append(title, sub);
    card.append(checkbox, body);
    $("campaignList").append(card);
  });

  if (!$("gameSearch").value.trim() && selected.size === 1) {
    $("gameSearch").value = [...selected][0];
  }

  const running = !!data.dropRunState?.active;
  const run = data.dropRunState || {};
  const playback = data.watchPlayback || {};
  const playbackMatches = !!run.channel && playback.channel === run.channel;

  if ($("watchFeatureDetail") && $("watchFeatureState")) {
    if (running && playbackMatches) {
      const statusMap = {
        playing: ["Воспроизведение обнаружено. Начисление подтверждай по Twitch Drops.", "ПЛЕЕР ИДЁТ"],
        paused: ["Плеер на паузе. Нажми Play на Twitch.", "ПАУЗА"],
        buffering: ["Плеер загружается или буферизуется.", "ЗАГРУЗКА"],
        ended: ["Трансляция завершилась. Ищу следующий Drops-эфир.", "ЭФИР ЗАВЕРШЁН"],
        "autoplay-blocked": ["Браузер запретил автозапуск. Нажми Play в Twitch — просмотр идёт в этой вкладке.", "НУЖЕН PLAY"],
        "video-not-found": ["Канал открыт. Ожидаю появления видеоплеера.", "ОЖИДАНИЕ"]
      };
      const status = statusMap[playback.state] || statusMap["video-not-found"];
      $("watchFeatureDetail").textContent = status[0];
      $("watchFeatureState").textContent = status[1];
    } else if (running) {
      $("watchFeatureDetail").textContent = "Канал " + run.channel + " открыт. Ожидаю загрузки плеера.";
      $("watchFeatureState").textContent = "ОЖИДАНИЕ";
    } else {
      $("watchFeatureDetail").textContent = "Найти эфир, отслеживать его состояние и переключить канал после завершения.";
      $("watchFeatureState").textContent = "HELIX API";
    }
  }

  $("start").disabled = !currentUser || selected.size === 0 || running;
  $("start").title = !currentUser
    ? "Сначала подключи Twitch"
    : selected.size === 0
      ? "Отметь хотя бы одну кампанию"
      : "Найти подходящий live-эфир";

  if (running) {
    const playerText = run.status === "waiting-for-eligible-stream"
      ? "Подходящий эфир не найден. Расширение продолжает поиск автоматически."
      : run.status === "switched-awaiting-play"
        ? "Открыт следующий канал: " + run.channel + ". Если видео не запустилось, нажми Play."
        : playbackMatches && playback.state === "playing"
      ? "Плеер воспроизводится. Проверь прогресс на Twitch — только Twitch подтверждает начисление времени."
      : "Эфир открыт: " + run.channel + ". Нажми Play вручную, чтобы начать просмотр.";
    setRunMessage("Кампания: " + (run.campaign || run.gameName || "Drops") + ". " + playerText);
  } else if (!currentUser) {
    setRunMessage("Сначала подключи аккаунт Twitch.");
  } else if (!campaigns.length) {
    setRunMessage("Сначала открой кампании Twitch и нажми «Обновить».");
  } else if (selected.size === 0) {
    setRunMessage("Отметь кампанию и укажи название игры/категории для поиска эфира.");
  } else {
    setRunMessage("Готово к поиску эфира. Twitch учитывает прогресс только на одном канале одновременно.");
  }

  $("stop").hidden = !running;
  $("start").hidden = running;
}

async function saveQueue() {
  await chrome.storage.local.set({ dropQueue: [...selected] });
  await render();
}

async function openDrops() {
  const tabs = await chrome.tabs.query({ url: "https://www.twitch.tv/drops/*" });
  if (tabs.length) await chrome.tabs.update(tabs[0].id, { active: true });
  else await chrome.tabs.create({ url: "https://www.twitch.tv/drops/campaigns" });
}

async function refreshCampaigns() {
  $("refresh").disabled = true;
  $("refresh").textContent = "Сканирую…";
  try {
    const tabs = await chrome.tabs.query({ url: "https://www.twitch.tv/drops/*" });
    if (!tabs.length) {
      await openDrops();
      $("scanInfo").textContent = "Страница открыта. Дождись загрузки кампаний и нажми «Обновить» ещё раз.";
    } else {
      const tab = tabs.find(t => t.url?.includes("/drops/campaigns")) || tabs[0];
      try {
        const response = await chrome.tabs.sendMessage(tab.id, { type: "TDA_SCAN" });
        await new Promise(resolve => setTimeout(resolve, 350));
        if (response?.ok) setRunMessage("Сканирование завершено. Найдено кампаний: " + response.count + ".");
        else setRunMessage("Twitch не ответил на сканирование. Обнови страницу Twitch.", true);
      } catch {
        setRunMessage("Не удалось связаться со страницей Twitch. Обнови вкладку Twitch и повтори сканирование.", true);
      }
    }
    await render();
  } catch (error) {
    setRunMessage("Ошибка сканирования: " + error.message, true);
  } finally {
    $("refresh").disabled = false;
    $("refresh").textContent = "Обновить";
  }
}

$("connect").addEventListener("click", async () => {
  try {
    await chrome.tabs.create({ url: chrome.runtime.getURL("auth.html") });
    window.close();
  } catch (error) {
    setRunMessage("Не удалось открыть авторизацию: " + error.message, true);
  }
});

$("disconnect").addEventListener("click", async () => {
  await chrome.storage.local.remove(["twitchUser", "twitchTokens", "authSession"]);
  await render();
});

$("refresh").addEventListener("click", refreshCampaigns);

$("scanProgress").addEventListener("click", async () => {
  const button = $("scanProgress");
  button.disabled = true;
  button.textContent = "…";

  try {
    const tabs = await chrome.tabs.query({ url: "https://www.twitch.tv/drops/*" });
    const inventory = tabs.find(tab => tab.url?.includes("/drops/inventory"));

    if (!inventory) {
      await chrome.tabs.create({ url: "https://www.twitch.tv/drops/inventory" });
      setRunMessage("Открыл инвентарь Twitch. Дождись загрузки страницы и нажми «Обновить» рядом с прогрессом.");
    } else {
      const response = await chrome.tabs.sendMessage(inventory.id, { type: "TDA_SCAN_PROGRESS" });
      await new Promise(resolve => setTimeout(resolve, 250));
      await render();
      setRunMessage(
        response?.ok
          ? "Проверка прогресса завершена. Найдено индикаторов: " + response.progress + "."
          : "Twitch не вернул данные прогресса.",
        !response?.ok
      );
    }
  } catch (error) {
    setRunMessage("Не удалось прочитать прогресс: " + error.message, true);
  } finally {
    button.disabled = false;
    button.textContent = "Обновить";
  }
});

$("inventoryTab").addEventListener("click", () => {
  $("inventoryTab").classList.add("active");
  $("campaignTab").classList.remove("active");
  chrome.tabs.create({ url: "https://www.twitch.tv/drops/inventory" });
});

$("campaignTab").addEventListener("click", () => {
  $("campaignTab").classList.add("active");
  $("inventoryTab").classList.remove("active");
  render().catch(error => setRunMessage(error.message, true));
});

$("start").addEventListener("click", async () => {
  const button = $("start");
  if (button.disabled) return;

  button.disabled = true;
  setRunMessage("Ищу категорию и live-эфир с официальным тегом DropsEnabled…");

  try {
    const data = await chrome.storage.local.get(["twitchUser", "dropCampaigns", "dropQueue"]);
    currentUser = data.twitchUser || null;
    if (!currentUser) throw new Error("Аккаунт Twitch не подключён. Нажми «Подключить».");

    const queue = Array.isArray(data.dropQueue) ? data.dropQueue : [];
    const selectedCampaigns = queue
      .map(title => (Array.isArray(data.dropCampaigns) ? data.dropCampaigns : []).find(c => c.title === title))
      .filter(Boolean);

    if (!selectedCampaigns.length) throw new Error("Нет выбранных кампаний. Отметь кампанию галочкой.");

    const manualQuery = $("gameSearch").value.trim();
    const searches = manualQuery
      ? [{ campaign: selectedCampaigns[0], query: manualQuery }]
      : selectedCampaigns.map(campaign => ({ campaign, query: campaign.title }));

    let match = null;
    let lastError = null;

    for (const item of searches) {
      setRunMessage("Проверяю категорию: " + item.query + "…");
      try {
        const found = await findDropsStream(item.query);
        match = { ...found, campaign: item.campaign };
        break;
      } catch (error) {
        lastError = error;
      }
    }

    if (!match) throw lastError || new Error("Не найден подходящий Drops-enabled эфир.");

    setRunMessage("Найден эфир " + match.stream.user_name + ". Открываю канал…");
    const tabId = await openChannel(match.stream.user_login);

    const runState = {
      active: true,
      mode: "user-assisted-live-watch",
      campaign: match.campaign.title,
      gameName: match.category.name,
      gameId: match.category.id,
      triedChannels: [],
      switchCount: 0,
      channel: match.stream.user_login,
      channelName: match.stream.user_name,
      streamId: match.stream.id,
      tabId,
      eligibleTag: "DropsEnabled",
      startedAt: Date.now(),
      queue: queue,
      count: queue.length,
      status: "channel-opened"
    };

    await chrome.storage.local.set({ dropRunState: runState });
    chrome.runtime.sendMessage({ type: "TDA_START_WATCHDOG" }).catch(() => {});
    await render();

    setRunMessage(
      "Найден подходящий эфир: " + match.stream.user_name +
      " · " + match.category.name +
      ". Канал открыт — нажми Play вручную. Проверка прогресса выполняется на Twitch."
    );
  } catch (error) {
    setRunMessage(error.message || "Не удалось найти Drops-enabled эфир.", true);
    await render();
  }
});

$("stop").addEventListener("click", async () => {
  try {
    await chrome.storage.local.set({
      dropRunState: { active: false, stoppedAt: Date.now(), status: "stopped" }
    });
    await render();
    setRunMessage("Отслеживание остановлено. Вкладка Twitch останется открытой.");
  } catch (error) {
    setRunMessage("Не удалось остановить отслеживание: " + error.message, true);
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (
    changes.dropCampaigns ||
    changes.dropScanMeta ||
    changes.twitchUser ||
    changes.dropQueue ||
    changes.dropRunState ||
    changes.dropProgress ||
    changes.watchPlayback
  )) {
    render().catch(error => setRunMessage("Ошибка интерфейса: " + error.message, true));
  }
});

render().catch(error => setRunMessage("Не удалось загрузить расширение: " + error.message, true));