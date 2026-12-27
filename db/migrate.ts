import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { resolve } from "node:path";
import type { Pool } from "pg";
import { assertLocalDatabase } from "../lib/db/guard";

async function connectWhenReady(pool: Pool) {
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      return await pool.connect();
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (!["ECONNREFUSED", "ECONNRESET", "57P03"].includes(code ?? "") || Date.now() >= deadline) throw error;
      await delay(500);
    }
  }
}

async function migrate(pool: Pool) {
  const client = await connectWhenReady(pool);
  try {
    await client.query("BEGIN");
    // Serialize the first install, subsequent migrations and local resets.
    await client.query("SELECT pg_advisory_xact_lock(1370283100)");
    await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
    const dir = resolve("db/migrations");
    for (const name of (await readdir(dir)).filter(file => file.endsWith(".sql")).sort()) {
      const prior = await client.query("SELECT 1 FROM schema_migrations WHERE name = $1", [name]);
      if (prior.rowCount) continue;
      await client.query(await readFile(resolve(dir, name), "utf8"));
      await client.query("INSERT INTO schema_migrations(name) VALUES ($1)", [name]);
      console.info("Applied", name);
    }
    if (process.argv.includes("--reset")) {
      await client.query("TRUNCATE owners_all, guests, owner_sessions, consents, pets_all, sightings_all, photos_all, match_candidates, directory, relay_threads_all, messages, message_balances, report_credits, alerts, push_subscriptions, home_areas, abuse_reports, agent_runs, agent_steps, removed_match_candidates, removed_alerts");
    }
    await client.query("COMMIT");
    console.info("Database migrations committed.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  if (!process.env.DATABASE_URL) {
    for (const file of [".env", ".env.example"]) {
      if (existsSync(file)) process.loadEnvFile(file);
    }
  }
  if (process.argv.includes("--reset")) assertLocalDatabase();
  const { pool } = await import("../lib/db/client");
  try {
    await migrate(pool);
  } finally {
    await pool.end();
  }
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
