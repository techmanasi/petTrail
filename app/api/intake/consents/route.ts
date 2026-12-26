import { NextResponse } from "next/server";
import { api } from "@/contracts/http";
import { NotImplemented } from "@/contracts/stub";

export function POST(): never {
  throw new NotImplemented("B2 giveConsent");
}

export async function GET(request: Request) {
  const { currentOwner, getOrCreateGuest } = await import("@/lib/auth");
  const owner = await currentOwner(request);
  const session = owner ? null : await getOrCreateGuest(request);
  const { pool } = await import("@/lib/db/client");
  const result = await pool.query(
    `SELECT id, purpose, withdrawn_at AS "withdrawnAt" FROM consents
     WHERE owner_id = $1 OR guest_id = $2 OR guest_id IN (SELECT id FROM guests WHERE owner_id = $1)
     ORDER BY granted_at, id`,
    [owner?.id ?? null, session?.guest.id ?? null],
  );
  const grants = result.rows.map(row => ({ ...row, withdrawnAt: row.withdrawnAt?.toISOString() ?? null }));
  const response = NextResponse.json(api.listConsents.response.parse(grants));
  if (session?.cookie) response.cookies.set({ ...session.cookie, expires: new Date(session.cookie.expires) });
  return response;
}
