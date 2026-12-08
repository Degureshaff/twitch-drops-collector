const express = require("express");
const crypto = require("node:crypto");
const path = require("node:path");
const store = require("./lib/store");
const manager = require("./lib/manager");
const twitch = require("./lib/twitch");
const twitchUser = require("./lib/twitch-user");

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));
app.use(express.static(path.join(__dirname, "public")));

const VERSION = "5.1.0";
const API_KEY = process.env.TDA_API_KEY || "";

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function requireApiKey(req, res, next) {
  if (!API_KEY) {
    return res.status(503).json({
      error: "Server manager is not configured. Set TDA_API_KEY in Render environment variables."
    });
  }
  const header = req.get("authorization") || "";
  const supplied = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!safeEqual(supplied, API_KEY)) return res.status(401).json({ error: "Invalid manager API key" });
  next();
}

app.get("/", (_req, res) => {
  res.json({
    name: "Twitch Drops Auto Collector",
    version: VERSION,
    mode: "server-side drops dashboard sync",
    status: "online",
    playback: "not provided",
    note: "Reads the authenticated viewer's Twitch Drops dashboard and inventory."
  });
});

app.get("/manager", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "manager.html"));
});

app.get("/api/health", async (_req, res) => {
  const heartbeat = await store.getMeta("workerHeartbeat").catch(() => null);
  res.json({
    status: "ok",
    version: VERSION,
    storage: store.storageMode(),
    twitchConfigured: twitch.isConfigured(),
    twitchViewerAuthConfigured: twitchUser.configured(),
    workerHeartbeat: heartbeat,
    mode: "server-side-drops-dashboard"
  });
});

app.get("/api/manage/status", requireApiKey, async (_req, res) => {
  const heartbeat = await store.getMeta("workerHeartbeat");
  const heartbeatAt = heartbeat?.at ? Date.parse(heartbeat.at) : 0;
  const twitchAccount = await twitchUser.accountStatus();
  res.json({
    version: VERSION,
    storage: store.storageMode(),
    twitchConfigured: twitch.isConfigured(),
    twitchViewerAuthConfigured: twitchUser.configured(),
    twitchAccount,
    worker: {
      status: heartbeatAt && Date.now() - heartbeatAt < 180000 ? heartbeat.status : "not-running-or-stale",
      heartbeat
    },
    capabilities: {
      campaignDashboard: true,
      viewerInventory: true,
      userProgress: true,
      streamDiscovery: true,
      liveStatusMonitoring: true,
      findNextEligibleChannel: true,
      streamPlayback: false,
      claimRewards: false
    }
  });
});

app.post("/api/manage/twitch/device/start", requireApiKey, async (_req, res) => {
  try {
    res.json(await twitchUser.startDeviceAuth());
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/manage/twitch/device/poll", requireApiKey, async (_req, res) => {
  try {
    res.json(await twitchUser.pollDeviceAuth());
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get("/api/manage/twitch/account", requireApiKey, async (_req, res) => {
  res.json(await twitchUser.accountStatus());
});

app.delete("/api/manage/twitch/account", requireApiKey, async (_req, res) => {
  await twitchUser.disconnect();
  res.json({ ok: true });
});

app.get("/api/manage/twitch/drops", requireApiKey, async (_req, res) => {
  res.json(await twitchUser.dropsStatus());
});

app.post("/api/manage/twitch/drops/sync", requireApiKey, async (_req, res) => {
  try {
    const snapshot = await twitchUser.syncDrops(true);
    res.json({ ok: true, snapshot });
  } catch (error) {
    res.status(502).json({ error: error.message });
  }
});

app.get("/api/manage/tasks", requireApiKey, async (_req, res) => {
  res.json({ tasks: await store.listTasks() });
});

app.post("/api/manage/tasks", requireApiKey, async (req, res) => {
  try {
    const task = await manager.createTask(req.body || {});
    res.status(201).json({ task });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/manage/tasks/:id/start", requireApiKey, async (req, res) => {
  const task = await manager.startTask(req.params.id);
  if (!task) return res.status(404).json({ error: "Task not found" });
  res.json({ task });
});

app.post("/api/manage/tasks/:id/stop", requireApiKey, async (req, res) => {
  const task = await manager.stopTask(req.params.id);
  if (!task) return res.status(404).json({ error: "Task not found" });
  res.json({ task });
});

app.delete("/api/manage/tasks/:id", requireApiKey, async (req, res) => {
  const deleted = await store.deleteTask(req.params.id);
  if (!deleted) return res.status(404).json({ error: "Task not found" });
  res.json({ ok: true });
});

const port = process.env.PORT || 3000;

async function main() {
  const storage = await store.initStore();
  console.log("[server] storage:", storage.mode);
  app.listen(port, "0.0.0.0", () => {
    console.log("[server] Drops manager API listening on port " + port);
  });

  if (process.env.RUN_INLINE_WORKER === "true" && twitch.isConfigured()) {
    console.warn("[server] inline monitor enabled; use a dedicated Render Background Worker for continuous monitoring");
    manager.startWorker();
  }
}

main().catch(error => {
  console.error("[server] startup failed:", error);
  process.exit(1);
});
