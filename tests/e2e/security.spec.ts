import { expect, test } from "@playwright/test";

// Regression tests for the Artex findings (findings-20261209-015101.md).
const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";
const origin = new URL(base).origin;
const letter = (n: number) => ({
  name: "Security test",
  email: `reader${n}@example.com`,
  message: `Rate limit regression letter number ${n}.`,
});

test("#5 contact rejects requests without a same-origin Origin", async ({
  request,
}) => {
  const missing = await request.post("/api/contact", { data: letter(1) });
  expect(missing.status()).toBe(403);
  const crossSite = await request.post("/api/contact", {
    headers: { origin, "sec-fetch-site": "cross-site" },
    data: letter(1),
  });
  expect(crossSite.status()).toBe(403);
});

test("#1 #9 contact throttles bursts from one client with 429", async ({
  request,
}) => {
  const ip = `203.0.113.${Math.floor(Math.random() * 250) + 1}`;
  const statuses: number[] = [];
  for (let i = 0; i < 4; i++) {
    const response = await request.post("/api/contact", {
      headers: { origin, "x-forwarded-for": ip },
      data: letter(Date.now() + i),
    });
    statuses.push(response.status());
    if (response.status() === 429)
      expect(response.headers()["retry-after"]).toBe("600");
  }
  expect(statuses.slice(0, 3)).not.toContain(429);
  expect(statuses[3]).toBe(429);
});

test("#6 admin gate covers .rsc and non-GET methods", async ({ request }) => {
  for (const path of ["/admin", "/admin.rsc", "/admin/preview"]) {
    const response = await request.get(path, {
      maxRedirects: 0,
      headers: { RSC: "1" },
    });
    expect(response.status(), path).toBe(307);
    expect(response.headers()["location"], path).toContain("/admin/login");
  }
  const post = await request.post("/admin", {
    maxRedirects: 0,
    headers: { "content-type": "text/plain" },
    data: "[]",
  });
  expect(post.status()).toBe(401);
  expect((await request.get("/admin/login")).status()).toBe(200);
});

test("#3 security headers are present on public pages", async ({ request }) => {
  const headers = (await request.get("/")).headers();
  expect(headers["content-security-policy"]).toContain(
    "frame-ancestors 'none'",
  );
  expect(headers["content-security-policy"]).toContain("object-src 'none'");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["permissions-policy"]).toContain("camera=()");
});

test("CSP does not block the public site", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy|Refused to/i.test(message.text()))
      violations.push(message.text());
  });
  for (const path of ["/", "/about", "/projects", "/admin/login"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }
  expect(violations).toEqual([]);
});

// Vercel builds its own routes from next.config.ts, so also run this against a deployment
// with TEST_BASE_URL: the endless redirect of December 2026 never happened locally.
test("a trailing slash redirects once to the address without it", async ({
  request,
}) => {
  for (const path of ["/about", "/projects", "/admin/login"]) {
    const response = await request.get(`${path}/`, { maxRedirects: 0 });
    expect(response.status(), path).toBe(308);
    const { pathname } = new URL(response.headers()["location"], base);
    expect(pathname).toBe(path);
  }
});
