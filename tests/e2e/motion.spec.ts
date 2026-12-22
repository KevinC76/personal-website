import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name, exact: true });
const scene = (page: Page) => page.locator("#paper-scene");
async function settled(page: Page) {
  await expect(scene(page)).not.toHaveAttribute("data-motion", /.+/);
  await expect(page.locator(".paper-canvas canvas")).toHaveCount(0);
}
async function skip(page: Page) {
  await expect(page.getByRole("button", { name: "Skip intro" })).toBeVisible();
  await page.getByRole("button", { name: "Skip intro" }).click();
  await settled(page);
}
async function observeTurns(page: Page) {
  await page.addInitScript(() => {
    const state = window as unknown as {
      turns: { direction: string; duration: number }[];
    };
    state.turns = [];
    // Read as soon as the site starts a turn. Animation events depend on frames,
    // which a slow computer can drop before the scene is released.
    new MutationObserver((changes) => {
      const paper = changes[0].target as HTMLElement;
      const direction = paper.dataset.motion ?? "";
      if (!["forward", "backward"].includes(direction)) return;
      const turn = paper
        .getAnimations({ subtree: true })
        .find((a) =>
          (a as CSSAnimation).animationName?.startsWith("newspaper-turn"),
        );
      state.turns.push({
        direction,
        duration: Number(turn?.effect?.getTiming().duration) / 1000,
      });
    }).observe(document, {
      attributeFilter: ["data-motion"],
      subtree: true,
    });
  });
}

test("intro finishes once per session and releases the renderer", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Stages can be shorter than the gap between two polls, so record them all.
  await page.addInitScript(() => {
    const stages: string[] = [];
    Object.assign(window, { stages });
    new MutationObserver(() => {
      const stage = document.getElementById("paper-scene")?.dataset.stage ?? "";
      if (stage && stages.at(-1) !== stage) stages.push(stage);
    }).observe(document, {
      attributeFilter: ["data-stage"],
      childList: true,
      subtree: true,
    });
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(scene(page)).toHaveAttribute("data-motion", "opening");
  await expect(scene(page)).toHaveAttribute("data-renderer", /css|webgl/);
  await settled(page);
  expect(
    await page.evaluate(
      () => (window as unknown as { stages: string[] }).stages,
    ),
  ).toEqual(["torn", "assembling", "flat", "revealing"]);
  expect(
    await page.evaluate(
      () =>
        document.getAnimations().filter((a) => a.playState === "running")
          .length,
    ),
  ).toBe(0);
  await page.reload();
  await expect(scene(page)).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test("skip, rapid navigation and history preserve direction and timing", async ({
  page,
  isMobile,
}) => {
  await observeTurns(page);
  await page.goto("/");
  await skip(page);
  await nav(page, "About").click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(scene(page)).toHaveAttribute("data-motion", "forward");
  await nav(page, "All Projects").click();
  await expect(page).toHaveURL(/\/projects$/);
  await expect(scene(page)).toHaveAttribute("data-motion", "backward");
  await settled(page);
  await page.goBack();
  await expect(page).toHaveURL(/\/about$/);
  await expect(scene(page)).toHaveAttribute("data-motion", "forward");
  await settled(page);
  await page.goForward();
  await expect(page).toHaveURL(/\/projects$/);
  await expect(scene(page)).toHaveAttribute("data-motion", "backward");
  await settled(page);
  const turns = await page.evaluate(
    () =>
      (
        window as unknown as {
          turns: { direction: string; duration: number }[];
        }
      ).turns,
  );
  expect(turns.length).toBeGreaterThanOrEqual(3);
  expect(turns.every((t) => t.duration === (isMobile ? 0.65 : 0.9))).toBe(true);
  await expect(scene(page)).toHaveCount(1);
  await page.reload();
  await expect(scene(page)).toBeHidden();
  await nav(page, "Home").click();
  await expect(scene(page)).toHaveAttribute("data-motion", "backward");
  await settled(page);
});

for (const pathname of ["/about", "/projects"]) {
  test(`direct entry ${pathname} uses the current edition and Escape skips`, async ({
    page,
  }) => {
    await page.goto(pathname);
    await expect(scene(page)).toHaveAttribute("data-motion", "opening");
    const title = await page.getByRole("heading", { level: 1 }).textContent();
    await expect(
      page.locator(".paper-fallback .paper-print-headline").first(),
    ).toHaveText(title!);
    await page.keyboard.press("Escape");
    await settled(page);
  });
}

test("scroll interrupts the intro; reading uses bounded motion and stays idle", async ({
  page,
}) => {
  await page.goto("/");
  await expect(scene(page)).toHaveAttribute("data-motion", "opening");
  await page.evaluate(() => window.scrollBy(0, 350));
  await settled(page);
  await page.locator("#tools").scrollIntoViewIfNeeded();
  await expect(page.locator("#tools")).toBeInViewport();
  await page.waitForTimeout(850);
  const result = await page.evaluate(() => ({
    animations: document
      .getAnimations()
      .filter((a) => a.playState === "running").length,
    drift: Array.from(
      document.querySelectorAll<HTMLElement>(".editorial-picture"),
    ).map((el) =>
      Math.abs(parseFloat(el.style.getPropertyValue("--photo-drift")) || 0),
    ),
    overflow: document.documentElement.scrollWidth > innerWidth,
  }));
  expect(result.animations).toBe(0);
  expect(result.drift.every((value) => value <= 12)).toBe(true);
  expect(result.overflow).toBe(false);
});

test("blocked storage still limits intro to the persistent layout", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => {
      throw new Error("Storage disabled");
    };
    Storage.prototype.setItem = () => {
      throw new Error("Storage disabled");
    };
  });
  await page.goto("/");
  await skip(page);
  await nav(page, "About").click();
  await expect(scene(page)).toHaveAttribute("data-motion", "forward");
  await settled(page);
  await nav(page, "Home").click();
  await expect(scene(page)).toHaveAttribute("data-motion", "backward");
  await settled(page);
});

test("unavailable WebGL completes the CSS fallback", async ({ page }) => {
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
  await page.goto("/");
  await expect(scene(page)).toHaveAttribute("data-renderer", "css");
  await expect(page.locator(".paper-fallback")).toBeVisible();
  await settled(page);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

for (const pathname of ["/", "/projects", "/about"]) {
  test(`the opening newspaper has the same layout as ${pathname}`, async ({
    page,
  }) => {
    // Without WebGL the print is readable as an image; both versions share it.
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
    await page.goto(pathname);
    await expect(scene(page)).toHaveAttribute("data-motion", "opening");
    const print = await scene(page).evaluate((el) =>
      el.style.getPropertyValue("--page-print"),
    );
    await settled(page);
    // Photos may still be loading when the page is printed; compare above them.
    const { width, height, full } = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      full: innerHeight,
      height: Math.floor(
        Math.min(
          innerHeight,
          ...Array.from(
            document.querySelectorAll(".editorial-picture"),
            (el) => el.getBoundingClientRect().top - 8,
          ),
        ),
      ),
    }));
    const compare = async (image: Buffer) =>
      sharp(
        await sharp(image)
          .resize({ width, height: full, fit: "fill" })
          .png()
          .toBuffer(),
      )
        .extract({ left: 0, top: 0, width, height })
        .greyscale()
        .blur(2)
        .raw()
        .toBuffer();
    const base64 = print.match(/base64,([^"]+)/)?.[1];
    expect(base64).toBeTruthy();
    const [printed, live] = await Promise.all([
      compare(Buffer.from(base64!, "base64")),
      compare(await page.screenshot()),
    ]);
    // The worst small tile, so one misplaced word cannot hide in the average.
    const size = 24;
    let worst = { difference: 0, left: 0, top: 0 };
    for (let top = 0; top + size <= height; top += size)
      for (let left = 0; left + size <= width; left += size) {
        let sum = 0;
        for (let y = top; y < top + size; y++)
          for (let x = left; x < left + size; x++)
            sum += Math.abs(live[y * width + x] - printed[y * width + x]);
        const difference = sum / size ** 2;
        if (difference > worst.difference) worst = { difference, left, top };
      }
    // Linux text rendering alone scores 12; one misprinted word scores 17.
    expect(worst.difference, JSON.stringify(worst)).toBeLessThan(15);
  });
}

test("slow renderer stays on fallback and cannot mount late", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: Parameters<typeof original>
    ) {
      if (args[0] === "webgl2") {
        const until = performance.now() + 450;
        while (performance.now() < until) {
          /* Simulate a slow graphics driver. */
        }
      }
      return original.apply(this, args);
    } as typeof original;
  });
  await page.goto("/");
  await expect(scene(page)).toHaveAttribute("data-renderer", "css");
  await settled(page);
  await expect(page.locator(".paper-canvas canvas")).toHaveCount(0);
});

test("resize, visibility and live reduced-motion changes release the scene", async ({
  page,
}) => {
  await page.goto("/");
  await expect(scene(page)).toHaveAttribute("data-motion", "opening");
  await page.setViewportSize({ width: 800, height: 500 });
  await settled(page);
  await nav(page, "About").click();
  await expect(scene(page)).toHaveAttribute("data-motion", "forward");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await settled(page);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await nav(page, "Home").click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await settled(page);
  await expect(scene(page)).toBeHidden();
});

test("reduced motion and hash links provide immediate access", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await settled(page);
  await expect(scene(page)).toBeHidden();
  await nav(page, "About").click();
  await settled(page);
  await page.locator('a[href="/#contact"]').click();
  await expect(page).toHaveURL(/\/#contact$/);
  await expect(page.locator("#contact")).toBeInViewport();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await settled(page);
  await expect(page.locator("#contact")).toBeInViewport();
});

test("keyboard focus dismisses intro without losing the skip link", async ({
  page,
}) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to content" }),
  ).toBeFocused();
  await settled(page);
  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();
});

test("failed hydration cannot leave a blocking intro", async ({ page }) => {
  await page.route(
    (url) => url.pathname.endsWith(".js"),
    (route) => route.abort(),
  );
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(scene(page)).toBeHidden({ timeout: 6000 });
  await nav(page, "About").click();
  await expect(page).toHaveURL(/\/about$/);
});

test("HTML remains navigable without JavaScript", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(baseURL!);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(scene(page)).toBeHidden();
  await nav(page, "All Projects").click();
  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await context.close();
});

/** Holds back the 3D code only; the rest of the page loads normally. */
async function holdIntroCode(page: Page, gate: Promise<void>) {
  const requested: string[] = [];
  await page.route(
    (url) =>
      url.pathname.startsWith("/_next/static/") && url.pathname.endsWith(".js"),
    async (route) => {
      const response = await route.fetch();
      if ((await response.text()).includes("WEBGL_debug_renderer_info")) {
        requested.push(route.request().url());
        await gate;
      }
      await route.fulfill({ response }).catch(() => {
        /* The page has closed. */
      });
    },
  );
  return requested;
}

test("a slow 3D download falls back once and cannot mount late", async ({
  page,
}) => {
  let release: () => void = () => {};
  const requested = await holdIntroCode(
    page,
    new Promise<void>((resolve) => {
      release = resolve;
    }),
  );
  try {
    await page.goto("/", { waitUntil: "commit" });
    await expect(scene(page)).toHaveAttribute("data-renderer", "css");
  } finally {
    release();
  }
  expect(requested).not.toHaveLength(0);
  await page.waitForTimeout(300);
  await expect(page.locator(".paper-canvas canvas")).toHaveCount(0);
  await settled(page);
});

test("visits without an intro never download the 3D code", async ({ page }) => {
  const requested = await holdIntroCode(page, Promise.resolve());
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(scene(page)).toBeHidden();
  expect(requested).toHaveLength(0);
});

test("computers without a graphics card get the CSS version", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (name) {
      const UNMASKED_RENDERER_WEBGL = 0x9246;
      return name === UNMASKED_RENDERER_WEBGL
        ? "ANGLE (Google, Vulkan (SwiftShader Device))"
        : original.call(this, name);
    };
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(scene(page)).toHaveAttribute("data-renderer", "css");
  await skip(page);
});

test("context loss releases a running 3D renderer", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(scene(page)).toHaveAttribute("data-renderer", /css|webgl/);
  // Slow computers, and those without a graphics card, have no 3D to lose.
  if ((await scene(page).getAttribute("data-renderer")) === "webgl")
    await page
      .locator(".paper-canvas canvas")
      .evaluate((el) =>
        el.dispatchEvent(new Event("webglcontextlost", { cancelable: true })),
      );
  await settled(page);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("normal hash navigation skips the turn and preserves the target", async ({
  page,
}) => {
  await page.goto("/about");
  await skip(page);
  await page.locator('a[href="/#contact"]').click();
  await expect(page).toHaveURL(/\/#contact$/);
  await settled(page);
  await expect(page.locator("#contact")).toBeInViewport();
});

test("slow navigation releases its cover while the destination loads", async ({
  page,
}) => {
  let allowRoute: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    allowRoute = resolve;
  });
  await page.route("**/about?*", async (route) => {
    await gate;
    await route.continue();
  });
  try {
    await page.goto("/");
    await skip(page);
    await nav(page, "About").click();
    await expect(scene(page)).toHaveAttribute("data-motion", "cover");
    await settled(page);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  } finally {
    allowRoute();
  }
  await expect(page).toHaveURL(/\/about$/);
  await settled(page);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("a turning newspaper keeps the outgoing edition and bends connected faces", async ({
  page,
  isMobile,
}) => {
  await page.goto("/");
  await skip(page);
  const outgoing = await page.getByRole("heading", { level: 1 }).textContent();
  await nav(page, "All Projects").click();
  await expect(page).toHaveURL(/\/projects$/);
  await expect(scene(page)).toHaveAttribute("data-motion", "forward");
  await expect(
    page.locator(".paper-turn .paper-print-headline").first(),
  ).toHaveText(outgoing!);
  await expect(page.locator(".paper-turn")).toBeVisible();
  const leaf = await page.evaluate(() => {
    const animations = document
      .getAnimations()
      .filter(
        (a) =>
          a.effect instanceof KeyframeEffect &&
          (a.effect.target as Element | null)?.closest("#paper-scene"),
      );
    animations.forEach((a) => {
      a.pause();
      a.currentTime = Number(a.effect!.getTiming().duration) * 0.4;
    });
    const segments = [
      ...document.querySelectorAll<HTMLElement>(".paper-leaf"),
    ].filter((el) => getComputedStyle(el).display !== "none");
    return {
      count: segments.length,
      transforms: segments.slice(1).map((el) => getComputedStyle(el).transform),
      reverse: getComputedStyle(document.querySelector(".paper-leaf-back")!)
        .transform,
      overflow: document.documentElement.scrollWidth > innerWidth,
    };
  });
  expect(leaf.count).toBe(isMobile ? 3 : 4);
  expect(leaf.transforms.every((value) => value.startsWith("matrix3d"))).toBe(
    true,
  );
  expect(new Set(leaf.transforms).size).toBe(leaf.transforms.length);
  expect(leaf.reverse).not.toBe("none");
  expect(leaf.overflow).toBe(false);
  await page.evaluate(() => document.getAnimations().forEach((a) => a.play()));
  await settled(page);
  const projects = await page.getByRole("heading", { level: 1 }).textContent();
  await nav(page, "Home").click();
  await expect(scene(page)).toHaveAttribute("data-direction", "backward");
  await expect(
    page.locator(".paper-turn .paper-print-headline").first(),
  ).toHaveText(projects!);
  await settled(page);
  expect(
    await page.evaluate(
      () =>
        document.getAnimations().filter((a) => a.playState === "running")
          .length,
    ),
  ).toBe(0);
});

test("opening holds the dark stage until the renderer is chosen", async ({
  page,
}) => {
  let allowScripts: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    allowScripts = resolve;
  });
  await page.addInitScript(() => {
    const state = window as unknown as { openingRenderers: string[] };
    state.openingRenderers = [];
    new MutationObserver(() => {
      const scene = document.querySelector<HTMLElement>("#paper-scene");
      if (scene?.dataset.motion === "opening" && scene.dataset.renderer)
        state.openingRenderers.push(scene.dataset.renderer);
    }).observe(document, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-motion", "data-renderer"],
    });
  });
  // Deployed chunks may use an immutable subdirectory or a query string.
  await page.route(
    (url) =>
      url.pathname.startsWith("/_next/static/") && url.pathname.endsWith(".js"),
    async (route) => {
      await gate;
      await route.continue();
    },
  );
  try {
    await page.goto("/", { waitUntil: "commit" });
    await expect(scene(page)).toHaveAttribute("data-motion", "preparing");
    await expect(page.locator(".paper-intro-backdrop")).toBeVisible();
    await expect(page.locator(".paper-fallback")).toBeHidden();
    await page.waitForTimeout(250);
    await expect(scene(page)).toHaveAttribute("data-motion", "preparing");
    await expect(page.locator(".paper-intro-caption")).toBeVisible();
  } finally {
    allowScripts();
  }
  await expect(scene(page)).toHaveAttribute("data-motion", "opening");
  await settled(page);
  const renderers = await page.evaluate(() => [
    ...new Set(
      (window as unknown as { openingRenderers: string[] }).openingRenderers,
    ),
  ]);
  expect(renderers).toHaveLength(1);
  expect(["css", "webgl"]).toContain(renderers[0]);
});

test("page turns stay pinned to the viewport edge without transparent gutters", async ({
  page,
  isMobile,
}) => {
  await page.goto("/");
  await skip(page);
  if (!isMobile)
    await page.addStyleTag({
      content:
        "html { overflow-y: scroll; scrollbar-gutter: stable; } ::-webkit-scrollbar { width: 17px; }",
    });
  for (const [link, direction] of [
    ["All Projects", "forward"],
    ["Home", "backward"],
  ] as const) {
    await nav(page, link).click();
    await expect(scene(page)).toHaveAttribute("data-motion", direction);
    await page.evaluate(() =>
      document.getAnimations().forEach((a) => a.pause()),
    );
    for (const progress of [0, 0.15, 0.3, 0.45, 0.65]) {
      const bounds = await page.evaluate(
        ({ progress, direction }) => {
          document.getAnimations().forEach((a) => {
            a.currentTime = Number(a.effect!.getTiming().duration) * progress;
          });
          const scene = document.querySelector<HTMLElement>("#paper-scene")!;
          const rect = scene
            .querySelector(".paper-turn")!
            .getBoundingClientRect();
          const viewport = scene.getBoundingClientRect();
          const edge = direction === "forward" ? viewport.left : viewport.right;
          const faces = [...scene.querySelectorAll(".paper-leaf-front")]
            .map((el) => el.getBoundingClientRect())
            .filter((r) => r.width > 0);
          return {
            anchorDistance: Math.min(
              Math.abs(rect.left - edge),
              Math.abs(rect.right - edge),
            ),
            coverageLeft: Math.min(...faces.map((r) => r.left)),
            coverageRight: Math.max(...faces.map((r) => r.right)),
            viewport: viewport.right,
            opacity: getComputedStyle(document.querySelector(".paper-enter")!)
              .opacity,
            printWidth: parseFloat(
              getComputedStyle(
                scene.querySelector(".paper-leaf-front .paper-print")!,
              ).width,
            ),
            width: scene.clientWidth,
          };
        },
        { progress, direction },
      );
      expect(bounds.anchorDistance).toBeLessThanOrEqual(2);
      expect(bounds.opacity).toBe("1");
      expect(bounds.printWidth).toBeCloseTo(bounds.width + 2, 0);
      if (progress === 0) {
        expect(bounds.coverageLeft).toBeLessThanOrEqual(0);
        expect(bounds.coverageRight).toBeGreaterThanOrEqual(bounds.viewport);
      }
    }
    await page.evaluate(() =>
      document.getAnimations().forEach((a) => a.play()),
    );
    await settled(page);
  }
});
