
const express = require("express");
const app = express();

app.use(express.json());

const tasks = [];

app.get("/", (req, res) => {
  res.json({
    name: "Twitch Drops Auto Collector",
    version: "3.0.0",
    mode: "cloud",
    status: "online"
  });
});

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

app.get("/api/tasks", (req, res) => {
  res.json({ tasks });
});

app.post("/api/tasks", (req, res) => {
  const { game, campaign, channel } = req.body;

  if (!game || !campaign || !channel) {
    return res.status(400).json({
      error: "game, campaign and channel are required"
    });
  }

  const task = {
    id: Date.now().toString(),
    game,
    campaign,
    channel,
    status: "queued",
    progress: null
  };

  tasks.push(task);
  res.status(201).json(task);
});

const port = process.env.PORT || 3000;

app.listen(port, "0.0.0.0", () => {
  console.log(`Drops API listening on ${port}`);
});
