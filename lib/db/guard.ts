// db:seed and db:reset write demo accounts or erase every table, so they refuse
// any database that is not plainly local.
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "db"]);

export function assertLocalDatabase(env: Record<string, string | undefined> = process.env) {
  if (env.ALLOW_DB_RESET === "1") return;
  let host = "";
  try {
    const url = new URL(env.DATABASE_URL ?? "");
    // The pg driver lets a ?host= parameter override the host in the address.
    host = url.searchParams.getAll("host").at(-1) || url.hostname;
  } catch {
    // An unset or unreadable address is not local.
  }
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error("Refusing to seed or reset: DATABASE_URL must point at 127.0.0.1, localhost or db. Set ALLOW_DB_RESET=1 to override.");
  }
}
