import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { config, proxy } from "../src/proxy";
import { isAdminPath, isProtectedAdminPath } from "../src/lib/admin-path";
import {
  clientIp,
  contactKeys,
  createMemoryLimiter,
} from "../src/lib/contact-rules";

// Artex #6: the proxy gate must cover .rsc variants and children, never the login page.
test("protected admin paths include .rsc variants but not login or lookalikes", () => {
  for (const path of [
    "/admin",
    "/admin/",
    "/admin.rsc",
    "/admin/preview",
    "/admin/preview.rsc",
  ])
    assert.equal(isProtectedAdminPath(path), true, path);
  for (const path of [
    "/admin/login",
    "/admin/login.rsc",
    "/administrator",
    "/",
    "/about",
  ])
    assert.equal(isProtectedAdminPath(path), false, path);
});

test("client IP prefers Vercel-controlled headers", () => {
  assert.equal(
    clientIp(
      new Headers({
        "x-vercel-forwarded-for": "1.1.1.1",
        "x-forwarded-for": "9.9.9.9",
      }),
    ),
    "1.1.1.1",
  );
  assert.equal(
    clientIp(new Headers({ "x-forwarded-for": "2.2.2.2, 3.3.3.3" })),
    "2.2.2.2",
  );
  assert.equal(clientIp(new Headers()), "unknown");
});

// Artex #1, #8, #9: bursts, repeated senders and duplicates are throttled.
test("contact limiter enforces per-IP, per-sender, global and duplicate rules", () => {
  let now = 0;
  const admit = createMemoryLimiter(() => now);
  const key = (ip: string, email: string, n: number) =>
    contactKeys(ip, email, "Reader", `Message number ${n} for the editor.`);
  assert.equal(admit(key("ip-a", "a@example.com", 1)), "ok");
  assert.equal(admit(key("ip-a", "A@Example.com ", 1)), "duplicate");
  assert.equal(admit(key("ip-a", "a@example.com", 2)), "ok");
  assert.equal(admit(key("ip-a", "a@example.com", 3)), "ok");
  assert.equal(admit(key("ip-a", "b@example.com", 4)), "limited");
  now += 11 * 60_000;
  assert.equal(admit(key("ip-a", "b@example.com", 5)), "ok");
  for (let i = 0; i < 2; i++)
    assert.equal(admit(key(`ip-s${i}`, "a@example.com", 10 + i)), "ok");
  assert.equal(admit(key("ip-s9", "a@example.com", 20)), "limited");
  now += 2 * 864e5;
  for (let i = 0; i < 20; i++)
    assert.equal(admit(key(`ip-g${i}`, `g${i}@example.com`, 100 + i)), "ok");
  assert.equal(admit(key("ip-new", "new@example.com", 200)), "limited");
});

// Artex #10: the SDK forces 400-day cookies; the app caps them where it writes them.
test("auth cookie lifetimes are capped, deletions untouched", async () => {
  const { capAuthCookie, serializeCookie, parseDocumentCookies } =
    await import("../src/lib/auth-cookies");
  const sdk = { path: "/", sameSite: "lax" as const, maxAge: 34_560_000 };
  for (const name of [
    "sb-ref-auth-token-code-verifier",
    "sb-ref-auth-token-flows-code-verifier",
    "sb-ref-auth-token-flow-26c0e5-code-verifier",
  ])
    assert.equal(capAuthCookie(name, sdk).maxAge, 600, name);
  assert.equal(capAuthCookie("sb-ref-auth-token", sdk).maxAge, 604_800);
  assert.equal(capAuthCookie("sb-ref-auth-token.1", sdk).maxAge, 604_800);
  assert.equal(capAuthCookie("sb-ref-auth-token", { maxAge: 0 }).maxAge, 0);
  assert.equal(capAuthCookie("sb-ref-auth-token", { maxAge: 60 }).maxAge, 60);
  assert.equal(
    serializeCookie("sb-ref-auth-token", "base64-a=b", {
      ...capAuthCookie("sb-ref-auth-token", sdk),
      secure: true,
    }),
    "sb-ref-auth-token=base64-a%3Db; Path=/; Max-Age=604800; SameSite=Lax; Secure",
  );
  assert.deepEqual(parseDocumentCookies("a=1; sb-x=base64-a%3Db; junk"), [
    { name: "a", value: "1" },
    { name: "sb-x", value: "base64-a=b" },
  ]);
});

test("the PostHog proxy never forwards the admin session", async () => {
  for (const path of ["/ingest", "/ingest/e/", "/INGEST/e/"]) {
    const url = `https://example.com${path}`;
    assert.equal(
      unstable_doesMiddlewareMatch({ config, nextConfig: {}, url }),
      true,
      path,
    );
    const response = await proxy(
      new NextRequest(url, {
        method: "POST",
        headers: {
          cookie: "sb-project-auth-token=secret",
          authorization: "Bearer secret",
          "x-vercel-oidc-token": "secret",
          "content-type": "application/json",
        },
      }),
    );
    // Next drops every request header that is missing from this list.
    const forwarded = response.headers
      .get("x-middleware-override-headers")
      ?.split(",");
    assert.deepEqual(forwarded, ["content-type"], path);
  }
});

test("session recording is off for every admin page, login included", () => {
  for (const path of ["/admin", "/admin/", "/admin/login", "/admin/preview"])
    assert.equal(isAdminPath(path), true, path);
  for (const path of ["/", "/about", "/administrator"])
    assert.equal(isAdminPath(path), false, path);
});
