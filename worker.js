const store = require("./lib/store");
const manager = require("./lib/manager");

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required for a separate Render Background Worker");
  }
  const storage = await store.initStore();
  console.log("[worker] storage:", storage.mode);
  const stop = manager.startWorker();

  const shutdown = async signal => {
    console.log("[worker] received", signal, "- shutting down");
    stop();
    await store.closeStore();
    process.exit(0);
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch(error => {
  console.error("[worker] startup failed:", error.message);
  process.exit(1);
});
