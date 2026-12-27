import type { Pool } from "pg";
import type { SendGuestMessage } from "@/contracts/balance";
import { api } from "@/contracts/http";
import { currentOwner, getOrCreateGuest } from "@/lib/auth";
import { sendGuestMessage } from "./index";
import {
  bodyJson, getDefaultPool, hashToken, HttpError, iso, json, Params, reporter, run, setSessionCookie, tokenHashMatches,
  type AuthDependencies, type Reporter,
} from "../intake/shared";

type RelayDependencies = {
  getPool: () => Promise<Pool>;
  auth: Pick<AuthDependencies, "currentOwner" | "getOrCreateGuest">;
  sendGuestMessage: SendGuestMessage;
};
type ThreadAccess = { sender: "owner" | "reporter"; guestId: string | null; charge: boolean; cookie: Reporter["cookie"] };
const defaults: RelayDependencies = { getPool: getDefaultPool, auth: { currentOwner, getOrCreateGuest }, sendGuestMessage };

function relayCookie(request: Request) {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === "pettrail_relay" && value.length) return value.join("=");
  }
  return null;
}

async function loadThread(pool: Pool, threadId: string) {
  const result = await pool.query(
    `SELECT id, recipient_id, guest_id, reporter_id, sighting_id, retention_until, private_token_hash,
       (SELECT owner_id FROM guests WHERE guests.id = relay_threads.guest_id) AS upgraded_owner_id
     FROM relay_threads WHERE id = $1 AND retention_until > now()`, [threadId],
  );
  return result.rows[0] ?? null;
}

async function threadAccess(request: Request, pool: Pool, auth: RelayDependencies["auth"], threadId: string): Promise<ThreadAccess & { thread: Record<string, unknown> }> {
  const thread = await loadThread(pool, threadId);
  if (!thread) throw new HttpError(404, "not_found", "Relay thread not found.");
  const owner = await auth.currentOwner(request);
  if (owner && thread.recipient_id === owner.id) return { thread, sender: "owner", guestId: thread.guest_id, charge: false, cookie: null };
  if (owner && (thread.reporter_id === owner.id || thread.upgraded_owner_id === owner.id)) {
    return { thread, sender: "reporter", guestId: thread.guest_id, charge: false, cookie: null };
  }
  const token = relayCookie(request);
  if (token && tokenHashMatches(token, thread.private_token_hash)) {
    if (!thread.guest_id) throw new HttpError(403, "forbidden", "This private link is not a guest reporter link.");
    return { thread, sender: "reporter", guestId: thread.guest_id, charge: true, cookie: null };
  }
  if (owner) throw new HttpError(403, "forbidden", "You are not a member of this relay thread.");
  const guest = await auth.getOrCreateGuest(request);
  if (thread.guest_id === guest.guest.id) {
    return { thread, sender: "reporter", guestId: thread.guest_id, charge: true, cookie: guest.cookie };
  }
  throw new HttpError(403, "forbidden", "You are not a member of this relay thread.");
}

// The balance is shown only to a viewer it limits, so an upgraded guest keeps the composer.
async function threadResponse(pool: Pool, threadId: string, charged: boolean) {
  const thread = await loadThread(pool, threadId);
  if (!thread) throw new HttpError(404, "not_found", "Relay thread not found.");
  const messages = await pool.query(
    `SELECT id, sender, body, created_at AS "createdAt" FROM messages
     WHERE thread_id = $1 AND retention_until > now() ORDER BY created_at, id`, [threadId],
  );
  let balance = null;
  if (charged && thread.guest_id) {
    const result = await pool.query('SELECT remaining, reports_credited AS "reportsCredited" FROM message_balances WHERE guest_id = $1', [thread.guest_id]);
    balance = result.rows[0] ?? null;
  }
  return api.readThread.response.parse({
    id: thread.id, balance,
    messages: messages.rows.map(message => ({ ...message, createdAt: iso(message.createdAt) })),
  });
}

export function createRelayHandlers(overrides: Partial<Omit<RelayDependencies, "auth">> & { auth?: RelayDependencies["auth"] } = {}) {
  const deps: RelayDependencies = { ...defaults, ...overrides, auth: overrides.auth ?? defaults.auth };

  const openThread = async (request: Request) => run(async () => {
    const input = api.openThread.request.parse({ params: {}, query: {}, body: await bodyJson(request) });
    const pool = await deps.getPool();
    const result = await pool.query(
      "SELECT id, guest_id, retention_until FROM relay_threads WHERE private_token_hash = $1 AND retention_until > now()",
      [hashToken(input.body.token)],
    );
    const thread = result.rows[0];
    if (!thread || !thread.guest_id) throw new HttpError(403, "invalid_private_link", "This private link is not valid.");
    const response = json(api.openThread.response.parse({ threadId: thread.id }));
    response.cookies.set({
      name: "pettrail_relay", value: input.body.token, httpOnly: true, sameSite: "lax",
      path: `/api/relay/threads/${thread.id}`, secure: process.env.NODE_ENV === "production", expires: thread.retention_until,
    });
    return response;
  });

  const listThreads = async (request: Request) => run(async () => {
    api.listThreads.request.parse({ params: {}, query: {}, body: undefined });
    const identity = await reporter(request, deps.auth);
    const pool = await deps.getPool();
    const result = await pool.query(
      `SELECT t.id AS "threadId", t.sighting_id AS "sightingId" FROM relay_threads t
       LEFT JOIN guests g ON g.id = t.guest_id
       WHERE t.retention_until > now() AND
         (t.guest_id = $1 OR t.reporter_id = $1 OR t.recipient_id = $1 OR g.owner_id = $1)
       ORDER BY t.id`, [identity.id],
    );
    return setSessionCookie(json(api.listThreads.response.parse(result.rows)), identity.cookie);
  });

  const readThread = async (request: Request, context: Params<{ threadId: string }>) => run(async () => {
    const input = api.readThread.request.parse({ params: await context.params, query: {}, body: undefined });
    const pool = await deps.getPool();
    const access = await threadAccess(request, pool, deps.auth, input.params.threadId);
    return setSessionCookie(json(await threadResponse(pool, input.params.threadId, access.charge)), access.cookie);
  });

  const sendMessage = async (request: Request, context: Params<{ threadId: string }>) => run(async () => {
    const input = api.sendMessage.request.parse({ params: await context.params, query: {}, body: await bodyJson(request) });
    const pool = await deps.getPool();
    const access = await threadAccess(request, pool, deps.auth, input.params.threadId);
    if (access.charge) {
      if (!access.guestId) throw new HttpError(403, "forbidden", "This thread has no guest balance.");
      await deps.sendGuestMessage({ guestId: access.guestId, threadId: input.params.threadId, body: input.body.body });
    } else {
      await pool.query("INSERT INTO messages (thread_id, sender, body, retention_until) VALUES ($1, $2, $3, $4)",
        [input.params.threadId, access.sender, input.body.body, access.thread.retention_until]);
    }
    return setSessionCookie(json(await threadResponse(pool, input.params.threadId, access.charge), 201), access.cookie);
  });

  const getBalance = async (request: Request) => run(async () => {
    api.getBalance.request.parse({ params: {}, query: {}, body: undefined });
    const identity = await reporter(request, deps.auth);
    const pool = await deps.getPool();
    const result = identity.kind === "guest"
      ? await pool.query('SELECT remaining, reports_credited AS "reportsCredited" FROM message_balances WHERE guest_id = $1', [identity.id])
      : await pool.query(
        `SELECT mb.remaining, mb.reports_credited AS "reportsCredited" FROM message_balances mb
         JOIN guests g ON g.id = mb.guest_id WHERE g.owner_id = $1`, [identity.id],
      );
    return setSessionCookie(json(api.getBalance.response.parse(result.rows[0] ?? null)), identity.cookie);
  });

  return { openThread, listThreads, readThread, sendMessage, getBalance };
}
