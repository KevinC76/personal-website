"use client";
import { createBrowserClient } from "@supabase/ssr";
import { authCookieOptions, supabaseConfig } from "@/lib/config";
import {
  capAuthCookie,
  parseDocumentCookies,
  serializeCookie,
} from "@/lib/auth-cookies";
let instance: ReturnType<typeof createBrowserClient> | undefined;
export function browserSupabase() {
  const { url, key } = supabaseConfig();
  return (instance ??= createBrowserClient(url, key, {
    cookieOptions: authCookieOptions(location.protocol === "https:"),
    cookies: {
      getAll: () => parseDocumentCookies(document.cookie),
      setAll: (items) =>
        items.forEach(({ name, value, options }) => {
          document.cookie = serializeCookie(
            name,
            value,
            capAuthCookie(name, options),
          );
        }),
    },
  }));
}
