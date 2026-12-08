const { Pool } = require("pg");

let pool = null;
const memoryTasks = new Map();
const memoryMeta = new Map();

async function initStore() {
  if (!process.env.DATABASE_URL) {
    console.warn("[store] DATABASE_URL missing; using volatile memory storage");
    return { mode: "memory" };
  }

  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === "disable" ? false : { rejectUnauthorized: false },
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
  });

  await pool.query("SELECT 1");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS drops_tasks (
      id TEXT PRIMARY KEY,
      payload JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS manager_meta (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  return { mode: "postgres" };
}

function storageMode() {
  return pool ? "postgres" : "memory";
}

async function listTasks() {
  if (!pool) return [...memoryTasks.values()].sort((a, b) => b.createdAt - a.createdAt);
  const result = await pool.query("SELECT payload FROM drops_tasks ORDER BY created_at DESC");
  return result.rows.map(row => row.payload);
}

async function getTask(id) {
  if (!pool) return memoryTasks.get(id) || null;
  const result = await pool.query("SELECT payload FROM drops_tasks WHERE id = $1", [id]);
  return result.rows[0]?.payload || null;
}

async function saveTask(task) {
  if (!pool) {
    memoryTasks.set(task.id, task);
    return task;
  }
  await pool.query(
    `INSERT INTO drops_tasks (id, payload, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
    [task.id, JSON.stringify(task)]
  );
  return task;
}

async function deleteTask(id) {
  if (!pool) return memoryTasks.delete(id);
  const result = await pool.query("DELETE FROM drops_tasks WHERE id = $1", [id]);
  return result.rowCount > 0;
}

async function setMeta(key, value) {
  if (!pool) {
    memoryMeta.set(key, value);
    return;
  }
  await pool.query(
    `INSERT INTO manager_meta (key, value, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, JSON.stringify(value)]
  );
}

async function getMeta(key) {
  if (!pool) return memoryMeta.get(key) || null;
  const result = await pool.query("SELECT value FROM manager_meta WHERE key = $1", [key]);
  return result.rows[0]?.value || null;
}

async function closeStore() {
  if (pool) await pool.end();
}

module.exports = {
  initStore, storageMode, listTasks, getTask, saveTask, deleteTask,
  setMeta, getMeta, closeStore
};
