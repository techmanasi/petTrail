// B1: scrypt password hashing from node:crypto.
// Stored format: scrypt$<N>$<r>$<p>$<salt hex>$<hash hex>.
// Both operations are async: the threadpool runs scrypt, so sign-in requests
// never block the event loop (and concurrent requests keep being served).
import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback) as (
  password: string, salt: Buffer, keylen: number,
  options: { N: number; r: number; p: number; maxmem?: number },
) => Promise<Buffer>;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
// scrypt needs 128*N*r*p bytes plus overhead; give it clear headroom over the
// 16 MB that N=16384, r=8, p=1 requires.
const SCRYPT_MAXMEM = 64 * 1024 * 1024;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password.normalize("NFKC"), salt, KEY_LENGTH,
    { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAXMEM });
  return ["scrypt", SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString("hex"), hash.toString("hex")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  if (expected.length === 0) return false;
  try {
    const hash = await scrypt(password.normalize("NFKC"), Buffer.from(saltHex, "hex"), expected.length,
      { N: Number(n), r: Number(r), p: Number(p), maxmem: SCRYPT_MAXMEM });
    return hash.length === expected.length && timingSafeEqual(hash, expected);
  } catch {
    // Unusable stored parameters: not a match.
    return false;
  }
}

/**
 * A real scrypt hash of an unrelated secret, verified against when the login is
 * unknown. Both branches of a sign-in then spend the same time, so response
 * timing does not reveal whether a login exists.
 */
export const dummyHash: Promise<string> = hashPassword(randomBytes(32).toString("base64url"));

// Token hashes for cookies are plain SHA-256: the raw token in the cookie is the secret.
export const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

export const randomToken = (): string => randomBytes(32).toString("base64url");
