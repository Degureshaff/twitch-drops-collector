const crypto = require("node:crypto");
const store = require("./store");
const twitch = require("./twitch");
const twitchUser = require("./twitch-user");

const POLL_MS = Math.max(30000, Number(process.env.WORKER_POLL_MS || 60000));
let running = false;

function addEvent(task, type, message, extra = {}) {
  const events = Array.isArray(task.events) ? task.events : [];
  events.unshift({ at: new Date().toISOString(), type, message, ...extra });
  task.events = events.slice(0, 30);
  task.updatedAt = new Date().toISOString();
}

async function createTask(input) {
  const campaign = String(input.campaign || "").trim();
  const game = String(input.game || "").trim();
  if (!campaign || !game) throw new Error("Both campaign and game/category are required");
  if (campaign.length > 160 || game.length > 120) throw new Error("Campaign or game name is too long");

  const category = await twitch.resolveCategory(game);
  const now = new Date().toISOString();
  const task = {
    id: crypto.randomUUID(),
    campaign,
    game: category.name,
    gameId: category.id,
    active: false,
    status: "queued",
    currentStream: null,
    triedChannels: [],
    switchCount: 0,
    createdAt: now,
    updatedAt: now,
    lastCheckedAt: null,
    lastError: null,
    events: []
  };
  addEvent(task, "created", "Task added to the server queue", { gameId: category.id });
  await store.saveTask(task);
  return task;
}

async function startTask(id) {
  const task = await store.getTask(id);
  if (!task) return null;
  task.active = true;
  task.status = "searching";
  task.lastError = null;
  addEvent(task, "started", "Server monitoring started");
  await store.saveTask(task);
  return task;
}

async function stopTask(id) {
  const task = await store.getTask(id);
  if (!task) return null;
  task.active = false;
  task.status = "stopped";
  addEvent(task, "stopped", "Server monitoring stopped");
  await store.saveTask(task);
  return task;
}

async function tickTask(task) {
  task.lastCheckedAt = new Date().toISOString();

  if (task.currentStream?.login) {
    const current = await twitch.getLiveStream(task.currentStream.login);
    if (current && String(current.id) === String(task.currentStream.id)) {
      task.status = "live-channel-detected";
      task.lastError = null;
      task.currentStream.viewers = current.viewer_count;
      task.currentStream.title = current.title;
      addEvent(task, "still-live", "The selected channel is still live", { channel: task.currentStream.login });
      await store.saveTask(task);
      return;
    }

    const oldLogin = task.currentStream.login;
    if (!task.triedChannels.includes(oldLogin.toLowerCase())) {
      task.triedChannels.push(oldLogin.toLowerCase());
    }
    addEvent(task, "channel-offline", "The selected channel is no longer live; looking for another eligible channel", {
      channel: oldLogin
    });
    task.currentStream = null;
  }

  const candidates = await twitch.getLiveStreams(task.gameId, task.triedChannels);
  if (candidates.length) {
    const next = candidates[0];
    task.currentStream = next;
    task.status = "next-channel-found";
    task.lastError = null;
    task.switchCount += 1;
    addEvent(task, "candidate-found", "Another eligible LIVE channel was found", {
      channel: next.login,
      url: next.url,
      candidateCount: candidates.length
    });
  } else {
    task.status = "waiting-for-eligible-stream";
    addEvent(task, "no-candidate", "No unused LIVE stream with the DropsEnabled tag was found");
  }
  await store.saveTask(task);
}

async function runTick() {
  if (running) return;
  running = true;
  try {
    try { await twitchUser.syncDropsIfDue(); } catch (error) { console.warn("[worker] Drops account sync failed:", error.message); }
    const tasks = await store.listTasks();
    const active = tasks.filter(task => task.active);
    for (const task of active) {
      try {
        await tickTask(task);
      } catch (error) {
        task.lastError = error.message;
        task.status = "monitor-error";
        task.lastCheckedAt = new Date().toISOString();
        addEvent(task, "error", "Server check failed: " + error.message);
        await store.saveTask(task);
      }
    }
    await store.setMeta("workerHeartbeat", {
      at: new Date().toISOString(),
      status: "ok",
      activeTasks: active.length,
      pollMs: POLL_MS
    });
  } catch (error) {
    await store.setMeta("workerHeartbeat", {
      at: new Date().toISOString(),
      status: "error",
      error: error.message
    });
    throw error;
  } finally {
    running = false;
  }
}

function startWorker() {
  if (!twitch.isConfigured()) {
    throw new Error("Set TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET before starting the worker");
  }
  console.log("[worker] server-side Drops stream monitor started; poll interval " + POLL_MS + "ms");
  runTick().catch(error => console.error("[worker] initial tick failed:", error.message));
  const timer = setInterval(() => {
    runTick().catch(error => console.error("[worker] tick failed:", error.message));
  }, POLL_MS);
  return () => clearInterval(timer);
}

module.exports = { createTask, startTask, stopTask, runTick, startWorker, POLL_MS };
