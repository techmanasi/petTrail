// B1: scrypt password hashing from node:crypto.
// Stored format: scrypt$<N>$<r>$<p>$<salt hex>$<hash hex>.
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password.normalize("NFKC"), salt, KEY_LENGTH,
    { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return ["scrypt", SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString("hex"), hash.toString("hex")].join("$");
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, n, r, p, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const hash = scryptSync(password.normalize("NFKC"), Buffer.from(saltHex, "hex"), expected.length,
    { N: Number(n), r: Number(r), p: Number(p) });
  return hash.length === expected.length && timingSafeEqual(hash, expected);
}

// Token hashes for cookies are plain SHA-256: the raw token in the cookie is the secret.
export const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

export const randomToken = (): string => randomBytes(32).toString("base64url");
