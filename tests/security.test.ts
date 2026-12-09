import test from "node:test";
import assert from "node:assert/strict";
import { isProtectedAdminPath } from "../src/lib/admin-path";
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
