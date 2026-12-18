// The restore cut-off for sessions, shared by the jwt callback (lib/auth/options.ts) and proxy.ts.
// No heavy imports here: proxy.ts must not pull Prisma or the auth options in.

type IssuedToken = { authTime?: unknown; iat?: unknown };

/**
 * True when the token was issued before auth.sessionsValidAfter (set by a restore).
 * authTime is set once at sign-in; iat is refreshed on every re-encode, so it is only the fallback.
 * The cut-off is read only when the token carries an issue time.
 */
export async function isCutByRestore(token: IssuedToken, readSessionsValidAfter: () => Promise<number | null>) {
  const issuedAt = token.authTime ?? token.iat;
  if (typeof issuedAt !== "number") return false;
  const validAfter = await readSessionsValidAfter();
  return validAfter !== null && issuedAt * 1000 < validAfter;
}
