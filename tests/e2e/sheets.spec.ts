import { expect, test, type Page } from "@playwright/test";

const layer = (page: Page) => page.locator(".ink-layer");
/** Skips the opening, which has its own tests. */
async function open(page: Page, path = "/") {
  await page.addInitScript(() =>
    sessionStorage.setItem("portfolio-newspaper-opened-v2", "true"),
  );
  await page.goto(path);
  await expect(page.locator(".paper-experience")).toHaveAttribute(
    "data-sheets-ready",
    "true",
  );
}
/** Where each page starts and ends, from the layout alone. */
const pages = (page: Page) =>
  page.evaluate(() => {
    const height = document.querySelector(".ink-layer")!.clientHeight;
    const tracks = [...document.querySelectorAll(".sheet-track")];
    return tracks.map((track, i) => {
      const hold = track.querySelector(".sheet-hold")!.getBoundingClientRect();
      const sheet = track.querySelector(".sheet")!.getBoundingClientRect();
      const top = track.getBoundingClientRect().top + scrollY;
      return {
        start: i ? top + hold.height - sheet.height : 0,
        end: i < tracks.length - 1 ? top + hold.height - height : Infinity,
      };
    });
  });
const scrollTo = (page: Page, top: number) =>
  page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), top);
const position = (page: Page) => page.evaluate(() => scrollY);
async function rests(page: Page, top: number) {
  await expect
    .poll(async () => Math.abs((await position(page)) - top))
    .toBeLessThan(2);
  await expect(layer(page)).not.toHaveAttribute("data-spell", /.+/);
  // Still there a moment later: finishing one change must not start another.
  const before = await position(page);
  await page.waitForTimeout(250);
  expect(await position(page)).toBe(before);
}

for (const path of ["/", "/about", "/projects"])
  test(`ink moves between every page of ${path} and always comes to rest`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await open(page, path);
    const all = await pages(page);
    expect(all.length).toBeGreaterThan(2);
    for (let i = 0; i < all.length - 1; i++) {
      // Stopping early on the way down still finishes the change.
      await scrollTo(page, all[i].end - 10);
      await scrollTo(page, all[i].end + (all[i + 1].start - all[i].end) * 0.3);
      await expect(layer(page)).toHaveAttribute("data-spell", /ink|fade/);
      await rests(page, all[i + 1].start);
      await expect(page.locator(".sheet").nth(i + 1)).toHaveCSS("opacity", "1");
    }
    // And on the way back up.
    const last = all.length - 1;
    await scrollTo(
      page,
      all[last].start - (all[last].start - all[last - 1].end) * 0.3,
    );
    await rests(page, all[last - 1].end);
    await expect(page.locator(".sheet").nth(last)).toHaveCSS("opacity", "0");
    const idle = await page.evaluate(() => ({
      running: document
        .getAnimations()
        .filter((animation) => animation.playState === "running").length,
      overflow: document.documentElement.scrollWidth > innerWidth,
    }));
    expect(idle).toEqual({ running: 0, overflow: false });
    expect(errors).toEqual([]);
  });

test("keyboard focus never lands on a page hidden under another", async ({
  page,
}) => {
  await open(page);
  const count = await page.locator("main a, main button, main input").count();
  await page.locator("#main-content").focus();
  const covered = () =>
    page.evaluate(() => {
      const element = document.activeElement!;
      if (!element.closest(".sheet")) return null;
      const { left, top, width, height } = element.getBoundingClientRect();
      const front = document.elementFromPoint(
        left + Math.min(width / 2, 40),
        top + height / 2,
      );
      return front && (element.contains(front) || front.contains(element))
        ? null
        : element.outerHTML.slice(0, 120);
    });
  for (const key of ["Tab", "Shift+Tab"])
    for (let i = 0; i < count; i++) {
      await page.keyboard.press(key);
      await expect.poll(covered).toBeNull();
    }
});

test("a direct link opens the contact page at rest", async ({ page }) => {
  await open(page, "/#contact");
  await rests(page, (await pages(page)).at(-1)!.start);
  await page.getByRole("textbox", { name: "Your name" }).click();
  await page.keyboard.type("A reader");
  await expect(page.getByRole("textbox", { name: "Your name" })).toHaveValue(
    "A reader",
  );
});

test("reduced motion shows every page as one plain newspaper", async ({
  page,
}) => {
  await open(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const experience = page.locator(".paper-experience");
  await expect(experience).not.toHaveAttribute("data-sheets", /.*/);
  await expect(layer(page)).toBeHidden();
  const enchanted = await page.evaluate(
    () =>
      [...document.querySelectorAll(".sheet")].filter((sheet) => {
        const { opacity, position } = getComputedStyle(sheet);
        return opacity !== "1" || position === "sticky";
      }).length,
  );
  expect(enchanted).toBe(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(experience).toHaveAttribute("data-sheets", "on");
});

test("without WebGL the paper fades through blank instead", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: Parameters<typeof original>
    ) {
      if (String(args[0]).startsWith("webgl")) return null;
      return original.apply(this, args);
    } as typeof original;
  });
  await open(page);
  const [first, second] = await pages(page);
  await page.evaluate(() => (window.scrollTo = () => {}));
  await page.evaluate(
    (top) => (document.scrollingElement!.scrollTop = top),
    (first.end + second.start) / 2,
  );
  await expect(layer(page)).toHaveAttribute("data-spell", "fade");
  await expect(layer(page)).toHaveCSS("opacity", "1");
});

test("pages stay readable when the site's code never arrives", async ({
  page,
}) => {
  await page.route(
    (url) => url.pathname.endsWith(".js"),
    (route) => route.abort(),
  );
  await page.goto("/");
  await expect(page.locator(".paper-experience")).not.toHaveAttribute(
    "data-sheets",
    /.*/,
    { timeout: 6000 },
  );
  await expect(page.locator(".sheet").last()).toHaveCSS("opacity", "1");
});
