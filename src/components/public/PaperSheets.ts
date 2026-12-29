// Enchanted pages. Each section is one newspaper page that scrolls normally.
// At its end it holds still, and scrolling makes its ink rise off the paper
// while the ink of the next page gathers. CSS does the holding (`.sheet-*` in
// paper.css); this file follows the scroll position and never moves the page,
// except to finish a change that the reader left halfway.
import type { PaperInk } from "./PaperInk";
import { loadGrain, printPage } from "./PagePrint";
import { photoDrift } from "./PaperScroll";

type Sheet = {
  track: HTMLElement;
  hold: HTMLElement;
  page: HTMLElement;
  /** Scroll positions between which this page can be read. */
  start: number;
  end: number;
};
type Edge = "start" | "end";

const SETTLE_MS = 110;
// Enough for a soft drawing; the live page is sharp as soon as ink rests.
const MAX_PIXELS = 2_200_000;
const rgb = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number);

/** Thins the bare paper behind photos, which tells the ink not to bend them. */
function markPhotos(
  blank: HTMLCanvasElement,
  photos: HTMLElement[],
  lift: number,
) {
  const ctx = blank.getContext("2d");
  if (!ctx) return;
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = "#0008";
  // The photo's own outline is drawn just outside its box.
  const frame = 5;
  for (const photo of photos) {
    const { left, top, width, height } = photo.getBoundingClientRect();
    ctx.fillRect(
      left - frame,
      top - lift - frame,
      width + frame * 2,
      height + frame * 2,
    );
  }
  ctx.restore();
}

export function installPaperSheets(root: HTMLElement, reduced: MediaQueryList) {
  const layer = root.querySelector<HTMLElement>(".ink-layer");
  const sheets: Sheet[] = Array.from(
    root.querySelectorAll<HTMLElement>(".sheet-track"),
    (track) => ({
      track,
      hold: track.querySelector<HTMLElement>(".sheet-hold")!,
      page: track.querySelector<HTMLElement>(".sheet")!,
      start: 0,
      end: Infinity,
    }),
  );
  if (!layer || sheets.length < 2) {
    delete root.dataset.sheets;
    return () => {};
  }

  let on = false;
  let alive = true;
  let frame = 0;
  let idle = 0;
  let settling: ReturnType<typeof setTimeout> | undefined;
  let touching = false;
  let lastY = scrollY;
  let direction = 1;
  let ink: PaperInk | null | undefined;
  let size = { width: 0, height: 0, scale: 1 };
  const printed = new Set<string>();

  const key = (index: number, edge: Edge) => `${index}:${edge}`;
  const turnLength = (index: number) =>
    sheets[index + 1].start - sheets[index].end;
  /** The page change under way: the page it leaves, and how far it is. */
  const turn = () => {
    const index = sheets.findIndex(
      ({ end }, i) =>
        i < sheets.length - 1 &&
        scrollY >= end + 1 &&
        scrollY <= sheets[i + 1].start - 1,
    );
    return index < 0
      ? null
      : {
          index,
          progress: (scrollY - sheets[index].end) / turnLength(index),
        };
  };

  const measure = () => {
    const width = layer.clientWidth;
    const height = layer.clientHeight;
    const scale = Math.min(
      1.5,
      devicePixelRatio,
      Math.sqrt(MAX_PIXELS / (width * height)),
    );
    if (
      size.width !== width ||
      size.height !== height ||
      size.scale !== scale
    ) {
      size = { width, height, scale };
      printed.clear();
      ink?.keep([]);
      ink?.resize(width, height, scale);
    }
    // Holding positions first: they do not change the height of anything.
    const heights = sheets.map(
      ({ hold }) => hold.getBoundingClientRect().height,
    );
    sheets.forEach(({ hold }, i) =>
      hold.style.setProperty("--hold-height", `${heights[i]}px`),
    );
    sheets.forEach((sheet, i) => {
      const top = sheet.track.getBoundingClientRect().top + scrollY;
      const lead = i
        ? heights[i] - sheet.page.getBoundingClientRect().height
        : 0;
      // Whole pixels: Safari cannot scroll to a fraction of one.
      sheet.start = i ? Math.ceil(top + lead) : 0;
      // A page of exactly one window has a single resting place, not two.
      sheet.end =
        i < sheets.length - 1
          ? Math.max(sheet.start, Math.floor(top + heights[i] - height))
          : Infinity;
    });
  };

  const print = (index: number, edge: Edge) => {
    const name = key(index, edge);
    if (!ink || printed.has(name)) return;
    const { page } = sheets[index];
    const box = page.getBoundingClientRect();
    const lift = edge === "start" ? box.top : box.bottom - size.height;
    // Photos drift with the scroll; print them where they will be by then.
    const photos = Array.from(
      page.querySelectorAll<HTMLElement>(".editorial-picture"),
      (photo) => {
        const before = photo.style.getPropertyValue("--photo-drift");
        const { top, height } = photo.getBoundingClientRect();
        return { photo, before, drift: photoDrift(top - lift, height) };
      },
    );
    photos.forEach(({ photo, drift }) =>
      photo.style.setProperty("--photo-drift", drift),
    );
    try {
      const view = { root: page, lift, height: size.height };
      const width = size.width * size.scale;
      const { canvas, complete } = printPage(width, undefined, view);
      const { canvas: blank } = printPage(width / 2, undefined, {
        ...view,
        blank: true,
      });
      markPhotos(
        blank,
        photos.map(({ photo }) => photo),
        lift,
      );
      ink.add({ key: name, ink: canvas, blank });
      // Without its photo the print is still usable, but not final.
      if (complete) printed.add(name);
    } catch {
      loseInk();
    } finally {
      photos.forEach(({ photo, before }) =>
        photo.style.setProperty("--photo-drift", before),
      );
    }
  };
  const loseInk = () => {
    ink?.dispose();
    ink = null;
    printed.clear();
  };
  const forget = (page: Element) => {
    const index = sheets.findIndex((sheet) => sheet.page === page);
    printed.delete(key(index, "start"));
    printed.delete(key(index, "end"));
  };

  /** Prints the pages around the reader while the browser has time. */
  const prepare = () => {
    if (idle || !on || !ink) return;
    const work = () => {
      idle = 0;
      if (!on || !ink || !alive || document.hidden) return;
      const paper = document.getElementById("paper-scene");
      if (paper?.dataset.motion || turn()) return;
      const current = currentSheet();
      const wanted: [number, Edge][] = [];
      if (current < sheets.length - 1)
        wanted.push([current, "end"], [current + 1, "start"]);
      if (current) wanted.push([current, "start"], [current - 1, "end"]);
      ink.keep(wanted.map(([index, edge]) => key(index, edge)));
      for (const name of [...printed]) if (!ink.has(name)) printed.delete(name);
      const next = wanted.find(
        ([index, edge]) =>
          !printed.has(key(index, edge)) && !ink?.has(key(index, edge)),
      );
      if (!next) return;
      print(...next);
      prepare();
    };
    idle = window.requestIdleCallback
      ? window.requestIdleCallback(work, { timeout: 1200 })
      : window.setTimeout(work, 120);
  };
  const currentSheet = () => {
    let current = 0;
    for (let i = 1; i < sheets.length; i++)
      if (scrollY >= sheets[i].start - turnLength(i - 1) / 2) current = i;
    return current;
  };

  /** Without a graphics card: the paper simply goes blank and returns. */
  const fade = (index: number, progress: number) => {
    const [from, to] = [sheets[index].page, sheets[index + 1].page].map((el) =>
      rgb(getComputedStyle(el).backgroundColor),
    );
    const mix = Math.max(0, Math.min(1, (progress - 0.4) / 0.2));
    layer.style.backgroundColor = `rgb(${from
      .slice(0, 3)
      .map((value, i) => Math.round(value + (to[i] - value) * mix))
      .join(",")})`;
    layer.style.opacity = String(
      Math.min(1, (0.5 - Math.abs(progress - 0.5)) * 2.6),
    );
  };

  const update = () => {
    frame = 0;
    if (!on) return;
    const current = currentSheet();
    sheets.forEach(({ page }, i) => {
      if (i <= current !== "inked" in page.dataset) {
        if (i <= current) page.dataset.inked = "";
        else delete page.dataset.inked;
      }
    });
    const now = turn();
    if (!now) {
      delete layer.dataset.spell;
      prepare();
      return;
    }
    const { index, progress } = now;
    let drawn = false;
    if (ink) {
      const from = key(index, "end"),
        to = key(index + 1, "start");
      if (!ink.has(from)) print(index, "end");
      if (!ink?.has(to)) print(index + 1, "start");
      drawn = ink?.draw(from, to, progress, index * 0.37) ?? false;
    }
    if (drawn) {
      layer.style.removeProperty("background-color");
      layer.style.removeProperty("opacity");
    } else fade(index, progress);
    layer.dataset.spell = drawn ? "ink" : "fade";
  };
  const schedule = () => {
    if (!frame && on) frame = requestAnimationFrame(update);
  };

  /** Finishes a change left halfway, so nobody is left with blank paper. */
  const settle = () => {
    clearTimeout(settling);
    if (!on || touching) return;
    settling = setTimeout(() => {
      const now = turn();
      if (!now || touching || !on) return;
      const forward = direction > 0 ? now.progress > 0.06 : now.progress > 0.94;
      scrollTo({
        top: forward ? sheets[now.index + 1].start : sheets[now.index].end,
        behavior: "smooth",
      });
    }, SETTLE_MS);
  };
  const scrolled = () => {
    if (scrollY !== lastY) direction = Math.sign(scrollY - lastY);
    lastY = scrollY;
    schedule();
    settle();
  };
  const touch = (event: TouchEvent) => {
    touching = event.touches.length > 0;
    if (touching) clearTimeout(settling);
    else settle();
  };

  /** Pages overlap while they change, so links must aim for a resting page. */
  const show = (target: Element, always: boolean) => {
    const index = sheets.findIndex(({ page }) => page.contains(target));
    if (!on || index < 0) return;
    const { page, start, end } = sheets[index];
    const box = target.getBoundingClientRect();
    const resting = scrollY >= start - 1 && scrollY <= end + 1;
    if (!always && resting && box.top >= 0 && box.bottom <= innerHeight) return;
    const offset = box.top - page.getBoundingClientRect().top;
    // Near the start of a page, show that page from its start.
    const top = Math.max(
      start,
      Math.min(end, start + offset - innerHeight * 0.3),
    );
    if (Math.abs(top - scrollY) < 1) return;
    scrollTo({ top, behavior: "instant" });
    lastY = scrollY;
    clearTimeout(settling);
    update();
  };
  const followHash = () => {
    let target: Element | null = null;
    try {
      target = document.getElementById(
        decodeURIComponent(location.hash.slice(1)),
      );
    } catch {
      /* Not a valid address: the browser ignores it as well. */
    }
    if (!target) return;
    // While the page loads, the browser repeats its own jump to the target. That
    // can move the page between two readings in measure(), so measure again.
    measure();
    show(target, true);
  };
  const focused = (event: FocusEvent) => {
    if (
      event.target instanceof Element &&
      event.target.matches(":focus-visible")
    )
      show(event.target, false);
  };
  const photoArrived = (event: Event) => {
    const page =
      event.target instanceof HTMLImageElement &&
      event.target.closest(".sheet");
    if (!page) return;
    // Print again, now with the photo.
    const index = sheets.findIndex((sheet) => sheet.page === page);
    forget(page);
    if (ink && !turn())
      ink.keep(
        sheets.flatMap((_, i) =>
          i === index ? [] : [key(i, "start"), key(i, "end")],
        ),
      );
    prepare();
  };
  const resized = new ResizeObserver((entries) => {
    if (!on) return;
    entries.forEach(({ target }) => forget(target));
    measure();
    if (!turn()) ink?.keep([...printed]);
    schedule();
  });

  const start = () => {
    root.dataset.sheets = "on";
    root.dataset.sheetsReady = "true";
    on = true;
    measure();
    sheets.forEach(({ page }) => resized.observe(page));
    resized.observe(layer);
    update();
    if (location.hash) {
      followHash();
      // The router and the browser scroll to the target as well, later.
      requestAnimationFrame(followHash);
    }
    if (ink !== undefined) return;
    loadGrain();
    void Promise.all([import("./PaperInk"), document.fonts.ready])
      .then(([{ createPaperInk }]) => {
        if (!alive || !on || ink !== undefined) return;
        ink = createPaperInk(layer, () => {
          loseInk();
          schedule();
        });
        ink?.resize(size.width, size.height, size.scale);
        schedule();
      })
      .catch(() => {
        ink = null;
      });
  };
  const stop = () => {
    on = false;
    cancelAnimationFrame(frame);
    frame = 0;
    clearTimeout(settling);
    if (window.cancelIdleCallback) window.cancelIdleCallback(idle);
    else clearTimeout(idle);
    idle = 0;
    resized.disconnect();
    delete layer.dataset.spell;
    layer.removeAttribute("style");
  };
  const preferenceChanged = () => {
    if (!reduced.matches) return start();
    stop();
    delete root.dataset.sheets;
  };

  if (reduced.matches) delete root.dataset.sheets;
  else start();
  window.addEventListener("scroll", scrolled, { passive: true });
  window.addEventListener("hashchange", followHash);
  document.addEventListener("touchstart", touch, { passive: true });
  document.addEventListener("touchend", touch, { passive: true });
  document.addEventListener("touchcancel", touch, { passive: true });
  root.addEventListener("focusin", focused);
  root.addEventListener("load", photoArrived, true);
  reduced.addEventListener("change", preferenceChanged);
  return () => {
    alive = false;
    stop();
    ink?.dispose();
    window.removeEventListener("scroll", scrolled);
    window.removeEventListener("hashchange", followHash);
    document.removeEventListener("touchstart", touch);
    document.removeEventListener("touchend", touch);
    document.removeEventListener("touchcancel", touch);
    root.removeEventListener("focusin", focused);
    root.removeEventListener("load", photoArrived, true);
    reduced.removeEventListener("change", preferenceChanged);
  };
}
