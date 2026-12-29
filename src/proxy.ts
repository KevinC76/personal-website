import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import {
  authCookieOptions,
  isSupabaseConfigured,
  supabaseConfig,
} from "@/lib/config";
import { isProtectedAdminPath } from "@/lib/admin-path";
import { capAuthCookie } from "@/lib/auth-cookies";

function privateHeaders(response: NextResponse) {
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

/** /ingest is forwarded to PostHog, which must never receive the admin session. */
function withoutCredentials(request: NextRequest) {
  const headers = new Headers(request.headers);
  for (const name of ["cookie", "authorization", "x-vercel-oidc-token"])
    headers.delete(name);
  return NextResponse.next({ request: { headers } });
}

export async function proxy(request: NextRequest) {
  if (/^\/ingest(\/|$)/i.test(request.nextUrl.pathname))
    return withoutCredentials(request);
  let response = NextResponse.next({ request });
  let signedIn = false;
  if (isSupabaseConfigured()) {
    const { url, key } = supabaseConfig();
    const client = createServerClient(url, key, {
      cookieOptions: authCookieOptions(request.nextUrl.protocol === "https:"),
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (items, headers) => {
          items.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          items.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, capAuthCookie(name, options)),
          );
          Object.entries(headers).forEach(([key, value]) =>
            response.headers.set(key, value),
          );
        },
      },
    });
    const { data } = await client.auth.getClaims();
    signedIn = Boolean(data?.claims?.sub);
  }
  // First gate only (Artex #6): every private page and action still calls requireAdmin().
  if (!signedIn && isProtectedAdminPath(request.nextUrl.pathname)) {
    const denied =
      request.method === "GET" || request.method === "HEAD"
        ? NextResponse.redirect(new URL("/admin/login", request.url))
        : new NextResponse(null, { status: 401 });
    response.cookies.getAll().forEach((cookie) => denied.cookies.set(cookie));
    return privateHeaders(denied);
  }
  return privateHeaders(response);
}
export const config = {
  matcher: [
    "/admin",
    "/admin.rsc",
    "/admin/:path*",
    "/auth/:path*",
    // Rewrites ignore case, so /INGEST must be caught as well.
    "/:ingest([iI][nN][gG][eE][sS][tT])/:path*",
  ],
};
