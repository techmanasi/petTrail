import type { CreditReport, SendGuestMessage } from "@/contracts/balance";
import { NotImplemented } from "@/contracts/stub";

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

export const sendGuestMessage: SendGuestMessage = () => {
  throw new NotImplemented("B4 sendGuestMessage");
};
