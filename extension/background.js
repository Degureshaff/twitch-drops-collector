// MV3 background worker: advances to another eligible live Drops stream when the current one ends.
importScripts("config.js");

const ALARM = "tda-stream-watchdog";
const clean = value => (value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");

async function token(forceRefresh = false) {
  const { twitchTokens } = await chrome.storage.local.get("twitchTokens");
  if (!twitchTokens?.access_token) throw new Error("Twitch account is not connected");
  if (!forceRefresh) {
    const check = await fetch("https://id.twitch.tv/oauth2/validate", {
      headers: { Authorization: "OAuth " + twitchTokens.access_token }
    });
    if (check.ok) return twitchTokens.access_token;
  }
  if (!twitchTokens.refresh_token) throw new Error("Twitch session expired");
  const body = new URLSearchParams({
    client_id: globalThis.APP_CONFIG.twitchClientId,
    grant_type: "refresh_token",
    refresh_token: twitchTokens.refresh_token
  });
  const response = await fetch("https://id.twitch.tv/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });
  const next = await response.json();
  if (!response.ok || !next.access_token) throw new Error("Could not refresh Twitch session");
  await chrome.storage.local.set({ twitchTokens: {
    access_token: next.access_token,
    refresh_token: next.refresh_token || twitchTokens.refresh_token,
    expires_at: Date.now() + (next.expires_in || 0) * 1000,
    scope: next.scope || twitchTokens.scope || []
  }});
  return next.access_token;
}

async function helix(path) {
  let access = await token(false);
  let response = await fetch("https://api.twitch.tv/helix" + path, {
    headers: { "Client-Id": globalThis.APP_CONFIG.twitchClientId, Authorization: "Bearer " + access }
  });
  if (response.status === 401) {
    access = await token(true);
    response = await fetch("https://api.twitch.tv/helix" + path, {
      headers: { "Client-Id": globalThis.APP_CONFIG.twitchClientId, Authorization: "Bearer " + access }
    });
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Twitch API error " + response.status);
  return data;
}

async function findNext(run) {
  const { twitchUser } = await chrome.storage.local.get("twitchUser");
  let cursor = "";
  const tried = new Set((run.triedChannels || []).map(x => x.toLowerCase()));
  if (run.channel) tried.add(run.channel.toLowerCase());
  for (let page = 0; page < 5; page++) {
    const params = new URLSearchParams({ game_id: run.gameId, first: "100" });
    if (cursor) params.set("after", cursor);
    const data = await helix("/streams?" + params.toString());
    const candidates = (data.data || []).filter(s =>
      s.type === "live" &&
      Array.isArray(s.tags) &&
      s.tags.some(tag => clean(tag) === "dropsenabled") &&
      !tried.has((s.user_login || "").toLowerCase()) &&
      (s.user_login || "").toLowerCase() !== (twitchUser?.login || "").toLowerCase()
    );
    if (candidates.length) {
      candidates.sort((a,b) => (b.viewer_count || 0) - (a.viewer_count || 0));
      return candidates[0];
    }
    if (!data.pagination?.cursor) break;
    cursor = data.pagination.cursor;
  }
  return null;
}

async function switchChannel(reason = "stream-ended") {
  const { dropRunState: run } = await chrome.storage.local.get("dropRunState");
  if (!run?.active || !run.gameId) return;
  try {
    const stream = await findNext(run);
    if (!stream) {
      await chrome.storage.local.set({ dropRunState: {
        ...run, status: "waiting-for-eligible-stream", lastSwitchCheck: Date.now(),
        lastSwitchReason: reason, message: "Подходящий эфир пока не найден. Поиск продолжится автоматически."
      }});
      return;
    }
    let tabId = run.tabId;
    const tab = tabId ? await chrome.tabs.get(tabId).catch(() => null) : null;
    const url = "https://www.twitch.tv/" + encodeURIComponent(stream.user_login);
    if (tab) await chrome.tabs.update(tabId, { url, active: true });
    else {
      const created = await chrome.tabs.create({ url, active: true });
      tabId = created.id;
    }
    const triedChannels = [...new Set([...(run.triedChannels || []), run.channel].filter(Boolean))].slice(-100);
    await chrome.storage.local.set({ dropRunState: {
      ...run, channel: stream.user_login, channelName: stream.user_name,
      streamId: stream.id, tabId, triedChannels, status: "switched-awaiting-play",
      switchedAt: Date.now(), switchCount: (run.switchCount || 0) + 1,
      lastSwitchReason: reason, message: "Открыт следующий Drops-эфир. Нажми Play, если Twitch не запустил видео."
    }});
    chrome.alarms.create(ALARM, { periodInMinutes: 1 });
  } catch (error) {
    await chrome.storage.local.set({ dropRunState: {
      ...run, status: "switch-error", lastError: error.message, lastSwitchCheck: Date.now()
    }});
  }
}

async function checkCurrentStream() {
  const { dropRunState: run } = await chrome.storage.local.get("dropRunState");
  if (!run?.active || !run.channel) {
    chrome.alarms.clear(ALARM);
    return;
  }
  try {
    const params = new URLSearchParams({ user_login: run.channel });
    const data = await helix("/streams?" + params.toString());
    const live = (data.data || []).some(s => s.type === "live" && (!run.streamId || s.id === run.streamId));
    if (!live) await switchChannel("stream-offline");
  } catch (error) {
    await chrome.storage.local.set({ dropRunState: { ...run, lastCheckError: error.message, lastSwitchCheck: Date.now() }});
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "TDA_STREAM_ENDED") {
    switchChannel("player-ended").then(() => sendResponse({ ok: true })).catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (message?.type === "TDA_START_WATCHDOG") {
    chrome.alarms.create(ALARM, { periodInMinutes: 1 });
    sendResponse({ ok: true });
  }
  return false;
});

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === ALARM) checkCurrentStream();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.storage.local.get("dropRunState").then(({dropRunState}) => {
    if (dropRunState?.active) chrome.alarms.create(ALARM, { periodInMinutes: 1 });
  });
});
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get("dropRunState").then(({dropRunState}) => {
    if (dropRunState?.active) chrome.alarms.create(ALARM, { periodInMinutes: 1 });
  });
});
