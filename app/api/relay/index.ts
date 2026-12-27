import type { Pool } from "pg";
import type { CreditReport, SendGuestMessage } from "@/contracts/balance";
import { getDefaultPool, HttpError } from "@/app/api/intake/shared";

export const creditReport: CreditReport = async ({ guestId, reportId }, transaction) => {
  // Serialize credits per guest, including two concurrent first reports.
  const guest = await transaction.query("SELECT retention_until FROM guests WHERE id = $1 FOR UPDATE", [guestId]);
  if (!guest.rowCount) throw new Error("Unknown guest");
  const receipt = await transaction.query(
    "INSERT INTO report_credits (guest_id, report_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
    [guestId, reportId],
  );
  if (receipt.rowCount) {
    await transaction.query(
      `INSERT INTO message_balances (guest_id, remaining, reports_credited, retention_until)
       VALUES ($1, 3, 1, $2) ON CONFLICT (guest_id) DO UPDATE SET
       remaining = message_balances.remaining + CASE WHEN message_balances.reports_credited = 0 THEN 3 ELSE 2 END,
       reports_credited = message_balances.reports_credited + 1`,
      [guestId, guest.rows[0].retention_until],
    );
  }
  const result = await transaction.query(
    'SELECT remaining, reports_credited AS "reportsCredited" FROM message_balances WHERE guest_id = $1', [guestId],
  );
  return result.rows[0];
};

export function createGuestMessageSender(getPool: () => Promise<Pool>): SendGuestMessage {
  return async ({ guestId, threadId, body }) => {
  const pool = await getPool();
  const transaction = await pool.connect();
  try {
    await transaction.query("BEGIN");
    const thread = await transaction.query(
      "SELECT guest_id, retention_until FROM relay_threads WHERE id = $1 AND retention_until > now() FOR UPDATE", [threadId],
    );
    if (!thread.rowCount) throw new HttpError(404, "not_found", "Relay thread not found.");
    if (thread.rows[0].guest_id !== guestId) throw new HttpError(403, "forbidden", "This is not a guest reporter thread.");
    const balance = await transaction.query(
      `UPDATE message_balances SET remaining = remaining - 1 WHERE guest_id = $1 AND remaining > 0
       RETURNING remaining, reports_credited AS "reportsCredited"`, [guestId],
    );
    if (!balance.rowCount) throw new HttpError(403, "balance_exhausted", "Sign up to continue sending messages.");
    await transaction.query(
      "INSERT INTO messages (thread_id, sender, body, retention_until) VALUES ($1, 'reporter', $2, $3)",
      [threadId, body, thread.rows[0].retention_until],
    );
    await transaction.query("COMMIT");
    return balance.rows[0];
  } catch (error) {
    await transaction.query("ROLLBACK");
    throw error;
  } finally {
    transaction.release();
  }
  };
}

export const sendGuestMessage = createGuestMessageSender(getDefaultPool);
