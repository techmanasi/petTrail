import { Pool } from "pg";

if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL before opening the database.");
const processCache = globalThis as typeof globalThis & { pettrailPool?: Pool };
export const pool = processCache.pettrailPool ?? new Pool({ connectionString: process.env.DATABASE_URL });
if (process.env.NODE_ENV !== "production") processCache.pettrailPool = pool;
export default pool;
