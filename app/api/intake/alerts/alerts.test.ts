import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAlertHandlers } from "./handlers";

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("alert settings", () => {
  const ownerId = randomUUID();
  let pool: Pool;
  let handlers: ReturnType<typeof createAlertHandlers>;

  beforeAll(async () => {
    pool = new Pool({ connectionString: databaseUrl });
    await pool.query("INSERT INTO owners (id, login, password_hash, retention_until) VALUES ($1, $2, 'x', now() + interval '1 day')",
      [ownerId, `alerts-${ownerId}`]);
    handlers = createAlertHandlers({
      getPool: async () => pool,
      auth: { currentOwner: async () => ({ id: ownerId, login: "alerts" }) },
    });
  });

  afterAll(async () => {
    await pool.query("DELETE FROM owners WHERE id = $1", [ownerId]);
    await pool.end();
  });

  const put = async (body: object) => (await handlers.set(new Request("http://test/api/intake/alerts", {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }))).json();

  it("pauses each kind on its own, for a time or until turned on", async () => {
    const off = { paused: false, until: null };
    expect(await (await handlers.get(new Request("http://test/api/intake/alerts"))).json()).toEqual({ sighting: off, nearby: off });

    for (const [pause, hours] of [["1h", 1], ["6h", 6], ["12h", 12], ["1d", 24]] as const) {
      const saved = await put({ kind: "sighting", pause });
      expect(saved.sighting.paused).toBe(true);
      expect(Math.abs(Date.parse(saved.sighting.until) - Date.now() - hours * 3_600_000)).toBeLessThan(60_000);
      expect(saved.nearby).toEqual(off);
    }

    expect((await put({ kind: "nearby", pause: "always" })).nearby).toEqual({ paused: true, until: null });
    expect((await put({ kind: "nearby", pause: "off" })).nearby).toEqual(off);
  });

  it("reads an expired pause as on", async () => {
    await pool.query("UPDATE owners SET sighting_alerts_paused_until = now() - interval '1 minute' WHERE id = $1", [ownerId]);
    const saved = await (await handlers.get(new Request("http://test/api/intake/alerts"))).json();
    expect(saved.sighting).toEqual({ paused: false, until: null });
  });

  it("needs a signed-in owner", async () => {
    const anonymous = createAlertHandlers({ getPool: async () => pool, auth: { currentOwner: async () => null } });
    expect((await anonymous.get(new Request("http://test/api/intake/alerts"))).status).toBe(401);
  });
});
