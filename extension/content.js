(() => {
  if (window.__tdaDropsScanner) return;
  window.__tdaDropsScanner = true;

  const clean = value => (value || "").replace(/\s+/g, " ").trim();
  const datePattern = /(\d{1,2}\s+[а-яё]{3,}|[A-Z][a-z]{2},?\s+\d{1,2}|\d{1,2}\s+[A-Z][a-z]{2})/i;
  const excluded = /^(drops и награды|инвентарь|все кампании|значок за посты в соцсетях|доступные кампании|доступные кампании drops)$/i;
  const ignoredRoutes = new Set([
    "directory", "downloads", "jobs", "login", "logout", "p", "search",
    "settings", "subscriptions", "turbo", "wallet", "videos", "activate",
    "drops", "inventory", "store", "moderator", "payments"
  ]);

  function channelFromPath() {
    const channel = (location.pathname.split("/").filter(Boolean)[0] || "").toLowerCase();
    if (!channel || ignoredRoutes.has(channel) || channel.includes(".")) return "";
    return channel;
  }

  // This reports the real visible page player state only.
  // It never starts playback or invents elapsed watch time.
  let endedNotified = false;
  let autoplayAttemptKey = "";
  let autoplayState = "not-attempted";
  let autoplayPromise = false;

  function reportPlayback() {
    const channel = channelFromPath();
    if (!channel) return;

    const video = document.querySelector("video");
    let state = "video-not-found";
    if (video) {
      if (video.ended) state = "ended";
      else if (video.paused) state = "paused";
      else if (video.readyState < 2) state = "buffering";
      else state = "playing";
    }

    if (state === "ended" && !endedNotified) {
      endedNotified = true;
      chrome.runtime.sendMessage({ type: "TDA_STREAM_ENDED" }).catch(() => {});
    } else if (state === "playing") {
      endedNotified = false;
      autoplayState = "started";
    } else if (state === "paused" && autoplayState === "blocked") {
      state = "autoplay-blocked";
    }

    const now = Date.now();
    const current = {
      channel,
      url: location.href,
      state,
      currentTime: video && Number.isFinite(video.currentTime) ? video.currentTime : null,
      updatedAt: now
    };
    const fingerprint = channel + "|" + state;

    if (fingerprint === lastPlaybackFingerprint && now - lastPlaybackWrite < 15000) return;
    lastPlaybackFingerprint = fingerprint;
    lastPlaybackWrite = now;
    chrome.storage.local.set({ watchPlayback: current });
  }

  // Start playback in the user's local Twitch tab only for the active queued channel.
  // Respect browser autoplay restrictions; never force mute or fabricate watch time.
  async function attemptLocalPlayback() {
    if (autoplayPromise) return;
    const channel = channelFromPath();
    const video = document.querySelector("video");
    if (!channel || !video || video.ended || !video.paused) return;

    let run;
    try {
      const data = await chrome.storage.local.get("dropRunState");
      run = data.dropRunState;
    } catch {
      return;
    }

    if (!run?.active || (run.channel || "").toLowerCase() !== channel) return;

    const source = video.currentSrc || video.src || "player";
    const attemptKey = channel + "|" + source;
    if (autoplayAttemptKey === attemptKey) return;

    autoplayAttemptKey = attemptKey;
    autoplayPromise = true;
    autoplayState = "starting";

    try {
      await video.play();
      autoplayState = "started";
    } catch (error) {
      autoplayState = error?.name === "NotAllowedError" ? "blocked" : "failed";
    } finally {
      autoplayPromise = false;
      reportPlayback();
    }
  }

  function scanCampaigns() {
    const nodes = [...document.querySelectorAll('[aria-expanded], [role="button"], button')];
    const found = new Map();

    for (const node of nodes) {
      const text = clean(node.innerText || node.textContent);
      if (!text || text.length < 12 || text.length > 900 || !datePattern.test(text)) continue;

      let card = node;
      for (let i = 0; i < 5 && card.parentElement; i++) {
        const parent = card.parentElement;
        const parentText = clean(parent.innerText || parent.textContent);
        if (parentText.length > 900 || !datePattern.test(parentText)) break;
        card = parent;
        if (card.querySelector("img") && parentText.length > 20) break;
      }

      const full = clean(card.innerText || card.textContent);
      if (!full || full.length > 900) continue;

      const lines = (card.innerText || card.textContent).split(/\n+/).map(clean).filter(Boolean);
      const title = lines.find(line =>
        !datePattern.test(line) && !excluded.test(line) && line.length > 2 && line.length < 100
      );
      if (!title) continue;

      const img = card.querySelector("img");
      const dates = lines.find(line => datePattern.test(line)) || "";
      const publisher = lines.find(line =>
        line !== title && line !== dates && !excluded.test(line) && line.length < 80
      ) || "";
      const image = img?.currentSrc || img?.src || "";
      const key = title.toLocaleLowerCase();
      const item = { title, publisher, dates, image, source: "twitch-page" };

      if (!found.has(key) || (image && !found.get(key).image)) found.set(key, item);
    }

    const campaigns = [...found.values()];
    if (campaigns.length || location.pathname.includes("/drops/campaigns")) {
      chrome.storage.local.set({
        dropCampaigns: campaigns,
        dropScanMeta: { scannedAt: Date.now(), url: location.href, count: campaigns.length }
      });
    }
    return campaigns.length;
  }

  function scanProgress() {
    const nodes = [...document.querySelectorAll('[role="progressbar"], progress, [aria-valuenow]')];
    const found = [];
    const seen = new Set();

    for (const node of nodes) {
      let now = Number(node.getAttribute("aria-valuenow"));
      let max = Number(node.getAttribute("aria-valuemax"));

      if (node instanceof HTMLProgressElement) {
        now = node.value;
        max = node.max || 1;
      }

      if (!Number.isFinite(now) || !Number.isFinite(max) || max <= 0 || now < 0 || now > max) {
        const hint = clean([
          node.getAttribute("aria-valuetext"),
          node.getAttribute("aria-label"),
          node.textContent
        ].filter(Boolean).join(" "));
        const match = hint.match(/(?:^|\D)(\d{1,3})\s*%/);
        if (!match) continue;
        now = Number(match[1]);
        max = 100;
      }

      const percent = Math.max(0, Math.min(100, Math.round(now / max * 100)));
      let card = node.parentElement;
      let best = card;

      for (let i = 0; i < 6 && card; i++, card = card.parentElement) {
        const text = clean(card.innerText || card.textContent);
        if (text.length > 1000) break;
        if (text.length >= 18) best = card;
        if (card.querySelector("img") && text.length >= 18) {
          best = card;
          break;
        }
      }

      const lines = (best?.innerText || best?.textContent || "").split(/\n+/).map(clean).filter(Boolean);
      const title = lines.find(line =>
        line.length > 2 &&
        line.length < 100 &&
        !/\d+\s*%/.test(line) &&
        !/progress|прогресс|watch time|время просмотра|claim|получить награду/i.test(line)
      ) || "Текущая награда";

      const key = title.toLocaleLowerCase() + "|" + percent;
      if (seen.has(key)) continue;
      seen.add(key);

      found.push({
        title,
        percent,
        remainingPercent: 100 - percent,
        current: now,
        total: max,
        label: clean(node.getAttribute("aria-valuetext") || ""),
        source: "twitch-page",
        url: location.href
      });
    }

    if (found.length || location.pathname.includes("/drops/inventory")) {
      chrome.storage.local.set({
        dropProgress: { items: found, scannedAt: Date.now(), url: location.href }
      });
    }
    return found.length;
  }

  function scanAll() {
    return { campaigns: scanCampaigns(), progress: scanProgress() };
  }

  let mode = "";
  let lastPath = "";
  let scanTimer = null;
  let playbackTimer = null;
  let observer = null;
  let lastPlaybackFingerprint = "";
  let lastPlaybackWrite = 0;

  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scanAll, 700);
  }

  function activateRoute() {
    const nextMode = location.pathname.startsWith("/drops/") ? "drops" : "channel";
    const pathChanged = location.pathname !== lastPath;
    lastPath = location.pathname;

    if (nextMode === mode) {
      if (pathChanged && nextMode === "drops") scheduleScan();
      if (pathChanged && nextMode === "channel") reportPlayback();
      return;
    }

    mode = nextMode;
    clearTimeout(scanTimer);
    if (playbackTimer) clearInterval(playbackTimer);
    if (observer) observer.disconnect();
    observer = null;
    playbackTimer = null;

    if (mode === "drops") {
      observer = new MutationObserver(scheduleScan);
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["aria-valuenow", "aria-valuemax", "aria-valuetext", "style"]
      });
      scanAll();
    } else {
      reportPlayback();
      attemptLocalPlayback();
      playbackTimer = setInterval(() => {
        attemptLocalPlayback();
        reportPlayback();
      }, 5000);
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "TDA_PLAYER_PING") {
      const video = document.querySelector("video");
      sendResponse({
        ok: true,
        channel: channelFromPath(),
        state: !video ? "video-not-found" : video.ended ? "ended" : video.paused ? "paused" : video.readyState < 2 ? "buffering" : "playing"
      });
    }
    if (message?.type === "TDA_SCAN") {
      if (mode !== "drops") {
        sendResponse({ ok: false, error: "Not on a Twitch Drops page" });
      } else {
        const result = scanAll();
        sendResponse({ ok: true, ...result, count: result.campaigns });
      }
    }
    if (message?.type === "TDA_SCAN_PROGRESS") {
      if (mode !== "drops") {
        sendResponse({ ok: false, progress: 0 });
      } else {
        sendResponse({ ok: true, progress: scanProgress() });
      }
    }
    return true;
  });

  activateRoute();
  window.addEventListener("popstate", activateRoute);
  window.setInterval(activateRoute, 1200);
})();