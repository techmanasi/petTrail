// B4 app/api/relay/ implements these transactional balance operations.
import type { PoolClient } from "pg";
import { z } from "zod";
import { id } from "./domain";
export const balance = z.strictObject({ remaining: z.int().nonnegative(), reportsCredited: z.int().nonnegative() });
export const creditRequest = z.strictObject({ guestId: id, sightingId: id });
export const debitRequest = z.strictObject({ guestId: id, threadId: id, body: z.string().trim().min(1) });
// Credit a report exactly once (+3 first, +2 later). Debit and insert message atomically.
export type CreditReport = (input: z.infer<typeof creditRequest>, transaction: PoolClient) => Promise<z.infer<typeof balance>>;
export type SendGuestMessage = (input: z.infer<typeof debitRequest>) => Promise<z.infer<typeof balance>>;
