// Synthetic directory entries for the demo (S1 can call seedDirectory, or run:
// DATABASE_URL=... npx tsx app/community/seed-directory.ts). Safe to run twice.
import { Pool } from "pg";

export const TEST_ENTRIES = [
  { kind: "volunteer", label: "Test volunteer A", area: "Paper Park" },
  { kind: "clinic", label: "Test clinic B", area: "Sample Street" },
  { kind: "shelter", label: "Test shelter C", area: "Example Quarter" },
] as const;

export async function seedDirectory(pool: Pick<Pool, "query">) {
  // The relay recipient has an unusable password hash: nobody can sign in as it.
  const relay = await pool.query(
    `INSERT INTO owners (login, password_hash, retention_until) VALUES ('directory-relay.invalid', 'disabled', now() + interval '90 days')
     ON CONFLICT (login) DO UPDATE SET retention_until = EXCLUDED.retention_until RETURNING id`,
  );
  for (const entry of TEST_ENTRIES) {
    await pool.query(
      `INSERT INTO directory (kind, label, general_area, relay_owner_id, retention_until)
       SELECT $1::text, $2::text, $3::text, $4::uuid, now() + interval '90 days'
       WHERE NOT EXISTS (SELECT 1 FROM directory WHERE kind = $1::text AND label = $2::text)`,
      [entry.kind, entry.label, entry.area, relay.rows[0].id],
    );
  }
}

if (process.argv[1]?.endsWith("seed-directory.ts")) {
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL first.");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  seedDirectory(pool).then(() => console.info(`Seeded ${TEST_ENTRIES.length} test directory entries.`)).finally(() => pool.end());
}
