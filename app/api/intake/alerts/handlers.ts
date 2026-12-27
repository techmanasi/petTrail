import type { Pool } from "pg";
import type { AlertKind, AlertSettings, Pause } from "@/contracts/alerts";
import { api } from "@/contracts/http";
import { currentOwner } from "@/lib/auth";
import { bodyJson, getDefaultPool, json, requireOwner, run, type AuthDependencies } from "../shared";

type Dependencies = { getPool: () => Promise<Pool>; auth: Pick<AuthDependencies, "currentOwner"> };

const COLUMNS: Record<AlertKind, string> = {
  sighting: "sighting_alerts_paused_until",
  nearby: "nearby_alerts_paused_until",
};
const HOURS: Record<Exclude<Pause, "off" | "always">, number> = { "1h": 1, "6h": 6, "12h": 12, "1d": 24 };

async function read(pool: Pool, ownerId: string): Promise<AlertSettings> {
  // The database clock decides, as it does when an alert is sent.
  const fields = Object.entries(COLUMNS).map(([kind, column]) =>
    `COALESCE(${column} > now(), false) AS "${kind}Paused",
     CASE WHEN ${column} > now() AND ${column} < 'infinity' THEN ${column} END AS "${kind}Until"`);
  const row = (await pool.query(`SELECT ${fields.join(", ")} FROM owners WHERE id = $1`, [ownerId])).rows[0];
  const state = (kind: AlertKind) => ({
    paused: Boolean(row[`${kind}Paused`]),
    until: row[`${kind}Until`] ? new Date(row[`${kind}Until`]).toISOString() : null,
  });
  return { sighting: state("sighting"), nearby: state("nearby") };
}

export function createAlertHandlers(overrides: Partial<Dependencies> = {}) {
  const deps: Dependencies = { getPool: getDefaultPool, auth: { currentOwner }, ...overrides };

  const get = async (request: Request) => run(async () => {
    const owner = await requireOwner(request, deps.auth);
    const pool = await deps.getPool();
    return json(api.getAlertSettings.response.parse(await read(pool, owner.id)));
  });

  const set = async (request: Request) => run(async () => {
    const owner = await requireOwner(request, deps.auth);
    const input = api.setAlertPause.request.parse({ params: {}, query: {}, body: await bodyJson(request) });
    const { kind, pause } = input.body;
    const pool = await deps.getPool();
    const column = COLUMNS[kind];
    if (pause === "off" || pause === "always") {
      await pool.query(`UPDATE owners SET ${column} = $2 WHERE id = $1`, [owner.id, pause === "always" ? "infinity" : null]);
    } else {
      await pool.query(`UPDATE owners SET ${column} = now() + make_interval(hours => $2) WHERE id = $1`, [owner.id, HOURS[pause]]);
    }
    return json(api.setAlertPause.response.parse(await read(pool, owner.id)));
  });

  return { get, set };
}
