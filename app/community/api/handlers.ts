// N2 HTTP adapters: directory and relay contact, abuse reports, push
// subscriptions and nearby-alert opt-in. Access is checked against the stored
// target on every call.
import { randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { api } from "@/contracts/http";
import { id as uuid } from "@/contracts/domain";
import { currentOwner, getOrCreateGuest } from "@/lib/auth";
import {
  bodyJson, DAY_MS, getDefaultPool, hashToken, HttpError, json, type Params, reporter, type Reporter, requireOwner, run,
  setSessionCookie, type AuthDependencies,
} from "@/app/api/intake/shared";

type Dependencies = { getPool: () => Promise<Pool>; auth: Pick<AuthDependencies, "currentOwner" | "getOrCreateGuest"> };

export const MAX_MESSAGE = 1000;
export const MAX_REASON = 500;
export const MAX_AREA = 80;
export const REPORTS_PER_DAY = 20;
export const SUBSCRIPTIONS_PER_OWNER = 10;

async function transact<T>(pool: Pool, work: (db: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Serialises one reporter's writes, so limits and de-duplication hold under concurrency. */
async function lockReporter(db: PoolClient, identity: Reporter) {
  await db.query(`SELECT 1 FROM ${identity.kind === "guest" ? "guests" : "owners"} WHERE id = $1 FOR UPDATE`, [identity.id]);
}

function tooLong(value: string, limit: number) {
  if (value.length > limit) throw new HttpError(400, "too_long", `Use ${limit} characters or fewer.`);
}

/** The server later posts to this URL, so only a public HTTPS host name is accepted. */
function assertPushEndpoint(endpoint: string) {
  const url = new URL(endpoint);
  const host = url.hostname.toLowerCase();
  const isPublicName = host.includes(".") && !/^[\d.]+$/.test(host) && !host.startsWith("[")
    && !/\.(local|internal|localhost)\.?$/.test(host);
  if (url.protocol !== "https:" || url.username || url.password || !isPublicName) {
    throw new HttpError(400, "invalid_endpoint", "That push address is not accepted.");
  }
}

async function assertMayReport(db: PoolClient, identity: Reporter, target: { kind: "pet" | "sighting" | "message"; id: string }) {
  const missing = new HttpError(404, "not_found", "There is nothing to report at that address.");
  if (target.kind === "pet") {
    const found = await db.query("SELECT 1 FROM pets WHERE id = $1 AND status <> 'unlisted'", [target.id]);
    if (!found.rowCount) throw missing;
    return;
  }
  const result = target.kind === "sighting"
    ? await db.query(
      `SELECT COALESCE(s.owner_id = $2 OR s.guest_id = $2 OR g.owner_id = $2
         OR EXISTS (SELECT 1 FROM pets p WHERE p.owner_id = $2 AND (p.id = s.reported_pet_id
           OR EXISTS (SELECT 1 FROM match_candidates c WHERE c.pet_id = p.id AND c.sighting_id = s.id)))
         OR EXISTS (SELECT 1 FROM relay_threads t WHERE t.sighting_id = s.id AND t.recipient_id = $2), false) AS allowed
       FROM sightings s LEFT JOIN guests g ON g.id = s.guest_id WHERE s.id = $1`, [target.id, identity.id])
    : await db.query(
      `SELECT COALESCE(t.recipient_id = $2 OR t.reporter_id = $2 OR t.guest_id = $2 OR g.owner_id = $2, false) AS allowed
       FROM messages m JOIN relay_threads t ON t.id = m.thread_id LEFT JOIN guests g ON g.id = t.guest_id
       WHERE m.id = $1`, [target.id, identity.id]);
  if (!result.rows[0]) throw missing;
  if (!result.rows[0].allowed) throw new HttpError(403, "forbidden", "You cannot report something you cannot see.");
}

export function createCommunityHandlers(overrides: Partial<Dependencies> = {}) {
  const deps: Dependencies = { getPool: getDefaultPool, auth: { currentOwner, getOrCreateGuest }, ...overrides };

  const directory = async (request: Request) => run(async () => {
    void request;
    const pool = await deps.getPool();
    // relay_owner_id is deliberately never selected: contact goes through the relay.
    const result = await pool.query(
      `SELECT id, label, kind, general_area AS "generalArea" FROM directory
       WHERE retention_until > now() ORDER BY kind, label, id`,
    );
    return json(api.directory.response.parse(result.rows));
  });

  const contactDirectory = async (request: Request, context: Params<{ id: string }>) => run(async () => {
    const input = api.contactDirectory.request.parse({ params: await context.params, query: {}, body: await bodyJson(request) });
    tooLong(input.body.body, MAX_MESSAGE);
    const identity = await reporter(request, deps.auth);
    const pool = await deps.getPool();
    const threadId = await transact(pool, async db => {
      await lockReporter(db, identity);
      const entry = (await db.query(
        "SELECT id, relay_owner_id, retention_until FROM directory WHERE id = $1 AND retention_until > now()",
        [input.params.id],
      )).rows[0];
      if (!entry) throw new HttpError(404, "not_found", "That directory entry is not listed.");
      if (identity.kind === "owner" && entry.relay_owner_id === identity.id) {
        throw new HttpError(409, "own_entry", "This is your own directory entry.");
      }
      if (identity.kind === "guest") {
        const debit = await db.query(
          "UPDATE message_balances SET remaining = remaining - 1 WHERE guest_id = $1 AND remaining > 0", [identity.id],
        );
        if (!debit.rowCount) {
          throw new HttpError(403, "balance_exhausted", "No messages left. Sign up to continue, or send a sighting report first.");
        }
      }
      let thread = (await db.query(
        `SELECT t.id, t.retention_until FROM relay_threads t LEFT JOIN guests g ON g.id = t.guest_id
         WHERE t.directory_id = $1 AND (t.guest_id = $2 OR t.reporter_id = $2 OR g.owner_id = $2) LIMIT 1`,
        [entry.id, identity.id],
      )).rows[0];
      thread ??= (await db.query(
        `INSERT INTO relay_threads (private_token_hash, recipient_id, guest_id, reporter_id, directory_id, retention_until)
         VALUES ($1, $2, $3, $4, $5, LEAST($6::timestamptz, now() + interval '90 days')) RETURNING id, retention_until`,
        [hashToken(randomBytes(32).toString("base64url")), entry.relay_owner_id,
          identity.kind === "guest" ? identity.id : null, identity.kind === "owner" ? identity.id : null,
          entry.id, entry.retention_until],
      )).rows[0];
      await db.query(
        "INSERT INTO messages (thread_id, sender, body, retention_until) VALUES ($1, 'reporter', $2, $3)",
        [thread.id, input.body.body, thread.retention_until],
      );
      return thread.id as string;
    });
    return setSessionCookie(json(api.contactDirectory.response.parse({ threadId }), 201), identity.cookie);
  });

  const reportAbuse = async (request: Request) => run(async () => {
    const input = api.reportAbuse.request.parse({ params: {}, query: {}, body: await bodyJson(request) });
    const { target, reason } = input.body;
    tooLong(reason, MAX_REASON);
    const identity = await reporter(request, deps.auth);
    const pool = await deps.getPool();
    const column = { pet: "pet_id", sighting: "sighting_id", message: "message_id" }[target.kind];
    const by = identity.kind === "guest" ? "guest_id" : "owner_id";
    const report = await transact(pool, async db => {
      await lockReporter(db, identity);
      await assertMayReport(db, identity, target);
      const earlier = await db.query(`SELECT id FROM abuse_reports WHERE ${by} = $1 AND ${column} = $2 LIMIT 1`, [identity.id, target.id]);
      if (earlier.rows[0]) return { id: earlier.rows[0].id as string, status: 200 };
      const recent = await db.query(
        `SELECT COUNT(*)::int AS count FROM abuse_reports WHERE ${by} = $1 AND created_at > now() - interval '1 day'`, [identity.id],
      );
      if (recent.rows[0].count >= REPORTS_PER_DAY) throw new HttpError(429, "rate_limited", "Too many reports today. Try again tomorrow.");
      const created = await db.query(
        `INSERT INTO abuse_reports (${by}, ${column}, reason, retention_until) VALUES ($1, $2, $3, $4) RETURNING id`,
        [identity.id, target.id, reason, new Date(Date.now() + 90 * DAY_MS)],
      );
      return { id: created.rows[0].id as string, status: 201 };
    });
    return setSessionCookie(json(api.reportAbuse.response.parse({ id: report.id }), report.status), identity.cookie);
  });

  const subscribe = async (request: Request) => run(async () => {
    const owner = await requireOwner(request, deps.auth);
    const input = api.subscribe.request.parse({ params: {}, query: {}, body: await bodyJson(request) });
    const { endpoint, keys } = input.body;
    assertPushEndpoint(endpoint);
    const pool = await deps.getPool();
    const subscriptionId = await transact(pool, async db => {
      await lockReporter(db, { kind: "owner", id: owner.id, cookie: null });
      const count = await db.query(
        "SELECT COUNT(*)::int AS count FROM push_subscriptions WHERE owner_id = $1 AND endpoint <> $2", [owner.id, endpoint],
      );
      if (count.rows[0].count >= SUBSCRIPTIONS_PER_OWNER) throw new HttpError(429, "rate_limited", "Too many devices are subscribed.");
      // The WHERE clause stops one owner taking over another owner's subscription.
      const saved = await db.query(
        `INSERT INTO push_subscriptions (owner_id, endpoint, p256dh, auth, retention_until)
         SELECT id, $2, $3, $4, retention_until FROM owners WHERE id = $1
         ON CONFLICT (endpoint) DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, retention_until = EXCLUDED.retention_until
         WHERE push_subscriptions.owner_id = EXCLUDED.owner_id
         RETURNING id`, [owner.id, endpoint, keys.p256dh, keys.auth],
      );
      if (!saved.rows[0]) throw new HttpError(409, "endpoint_in_use", "This device is subscribed under another account.");
      return saved.rows[0].id as string;
    });
    return json(api.subscribe.response.parse({ id: subscriptionId }), 201);
  });

  const unsubscribe = async (request: Request, context: Params<{ id: string }>) => run(async () => {
    const owner = await requireOwner(request, deps.auth);
    const { id } = await context.params;
    if (!uuid.safeParse(id).success) throw new HttpError(404, "not_found", "Subscription not found.");
    const pool = await deps.getPool();
    const found = (await pool.query("SELECT owner_id FROM push_subscriptions WHERE id = $1", [id])).rows[0];
    if (!found) throw new HttpError(404, "not_found", "Subscription not found.");
    if (found.owner_id !== owner.id) throw new HttpError(403, "forbidden", "This subscription belongs to another owner.");
    await pool.query("DELETE FROM push_subscriptions WHERE id = $1 AND owner_id = $2", [id, owner.id]);
    return json({ ok: true });
  });

  const optInNearby = async (request: Request) => run(async () => {
    const owner = await requireOwner(request, deps.auth);
    const input = api.optInNearby.request.parse({ params: {}, query: {}, body: await bodyJson(request) });
    const { generalArea, center, consentId } = input.body;
    tooLong(generalArea, MAX_AREA);
    const pool = await deps.getPool();
    await transact(pool, async db => {
      const consent = (await db.query(
        "SELECT owner_id, purpose, withdrawn_at FROM consents WHERE id = $1 FOR UPDATE", [consentId],
      )).rows[0];
      if (!consent) throw new HttpError(404, "not_found", "Consent not found.");
      if (consent.owner_id !== owner.id) throw new HttpError(403, "forbidden", "This consent belongs to someone else.");
      if (consent.purpose !== "nearby_alerts" || consent.withdrawn_at) {
        throw new HttpError(403, "consent_required", "Consent for nearby alerts is required.");
      }
      await db.query(
        `INSERT INTO home_areas (owner_id, rounded_lat, rounded_lon, general_area, consent_id, retention_until)
         SELECT o.id, $2, $3, $4, c.id, LEAST(o.retention_until, c.retention_until)
         FROM owners o, consents c WHERE o.id = $1 AND c.id = $5
         ON CONFLICT (owner_id) DO UPDATE SET rounded_lat = EXCLUDED.rounded_lat, rounded_lon = EXCLUDED.rounded_lon,
           general_area = EXCLUDED.general_area, consent_id = EXCLUDED.consent_id, retention_until = EXCLUDED.retention_until`,
        [owner.id, center.lat, center.lon, generalArea, consentId],
      );
    });
    return json(api.optInNearby.response.parse({ ok: true }));
  });

  const optOutNearby = async (request: Request) => run(async () => {
    const owner = await requireOwner(request, deps.auth);
    const pool = await deps.getPool();
    await transact(pool, async db => {
      await db.query("DELETE FROM home_areas WHERE owner_id = $1", [owner.id]);
      await db.query(
        "UPDATE consents SET withdrawn_at = now() WHERE owner_id = $1 AND purpose = 'nearby_alerts' AND withdrawn_at IS NULL",
        [owner.id],
      );
    });
    return json(api.optOutNearby.response.parse({ ok: true }));
  });

  return { directory, contactDirectory, reportAbuse, subscribe, unsubscribe, optInNearby, optOutNearby };
}
