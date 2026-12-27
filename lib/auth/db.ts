// B1: database access for auth. The default pool is imported lazily so that
// importing lib/auth never requires DATABASE_URL, and tests can pass their own
// transactional client (PoolClient) for rollback.
import type { QueryResult, QueryResultRow } from "pg";

export interface Db {
  query<T extends QueryResultRow = QueryResultRow>(text: string, values?: readonly unknown[]): Promise<QueryResult<T>>;
}

export async function database(): Promise<Db> {
  const { pool } = await import("@/lib/db/client");
  return pool;
}
