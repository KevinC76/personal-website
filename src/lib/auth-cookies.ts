// Artex #10: @supabase/ssr always writes auth cookies with a 400-day Max-Age and
// ignores cookieOptions.maxAge, so lifetimes are capped where this app writes them.
export const AUTH_SESSION_MAX_AGE = 7 * 24 * 60 * 60; // re-issued on each token refresh
export const AUTH_VERIFIER_MAX_AGE = 10 * 60; // PKCE verifier lives for one sign-in

type CookieOptions = {
  maxAge?: number;
  path?: string;
  sameSite?: boolean | "lax" | "strict" | "none";
  secure?: boolean;
  domain?: string;
};

export function capAuthCookie<T extends CookieOptions>(
  name: string,
  options: T,
): T {
  // Deletions (Max-Age 0) and session-only cookies pass through untouched.
  if (!options.maxAge || options.maxAge <= 0) return options;
  const cap = name.endsWith("-code-verifier")
    ? AUTH_VERIFIER_MAX_AGE
    : AUTH_SESSION_MAX_AGE;
  return { ...options, maxAge: Math.min(options.maxAge, cap) };
}

export function parseDocumentCookies(cookieHeader: string) {
  return cookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.includes("="))
    .map((part) => {
      const at = part.indexOf("=");
      const raw = part.slice(at + 1);
      let value = raw;
      try {
        value = decodeURIComponent(raw);
      } catch {
        /* keep the raw value */
      }
      return { name: part.slice(0, at), value };
    });
}

export function serializeCookie(
  name: string,
  value: string,
  options: CookieOptions,
) {
  const { maxAge, path = "/", sameSite, secure, domain } = options;
  return [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${path}`,
    ...(maxAge !== undefined ? [`Max-Age=${Math.floor(maxAge)}`] : []),
    ...(domain ? [`Domain=${domain}`] : []),
    ...(sameSite
      ? [
          `SameSite=${sameSite === true ? "Strict" : sameSite[0].toUpperCase() + sameSite.slice(1)}`,
        ]
      : []),
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}
