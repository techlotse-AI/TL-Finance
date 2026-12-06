import { compare, hash } from "bcryptjs";

const BCRYPT_COST = 12;
/** bcrypt only hashes the first 72 bytes; longer passwords are rejected by the schemas. */
export const MAX_PASSWORD_BYTES = 72;

export function hashPassword(password: string): Promise<string> {
  return hash(password, BCRYPT_COST);
}

export function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return compare(password, passwordHash);
}

let dummyHash: Promise<string> | null = null;

/**
 * Verifies a password when a hash is known and otherwise burns the same
 * bcrypt work against a throwaway hash, always returning false. Sign-in uses
 * it so an unknown email, a deactivated account and a locked account all take
 * as long as a real wrong-password attempt.
 */
export async function verifyPasswordConstantWork(password: string, passwordHash: string | null): Promise<boolean> {
  if (passwordHash) return compare(password, passwordHash);
  dummyHash ??= hash("tl-finance-dummy-password", BCRYPT_COST);
  await compare(password, await dummyHash);
  return false;
}
