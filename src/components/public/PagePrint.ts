// Prints the visible part of the live page onto a canvas, so the newspaper in
// the opening has the same layout as the page it settles into. Positions and
// styles are read from the browser; nothing is cloned or fetched.

type Box = { left: number; top: number; width: number; height: number };

/** Prints one part of the page as if it were scrolled into another place. */
export type PrintView = {
  root: HTMLElement;
  /** Distance from the top of the window to the top of the print. */
  lift: number;
  height: number;
  /** Only the paper itself, without anything written on it. */
  blank?: boolean;
};

// Where the print starts and how tall it is, set for each print. Printing is
// synchronous, apart from photos of the opening, which is never lifted.
let lift = 0;
let sheetHeight = 0;
const lifted = (box: DOMRect) =>
  lift ? new DOMRect(box.x, box.y - lift, box.width, box.height) : box;
const boxOf = (element: Element) => lifted(element.getBoundingClientRect());

const SIDES = ["Top", "Right", "Bottom", "Left"] as const;
const px = (value: string) => parseFloat(value) || 0;
const visible = (color: string) =>
  color !== "transparent" && !/^rgba\(.*, 0\)$|\/ 0\)$/.test(color);
/** Edges sit on whole device pixels, as the browser paints them. */
const snap = (value: number) =>
  Math.round(value * devicePixelRatio) / devicePixelRatio;

/** Splits a CSS list on its outer commas only. */
function splitList(value: string) {
  const parts = [""];
  let depth = 0;
  for (const char of value) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (char === "," && !depth) parts.push("");
    else parts[parts.length - 1] += char;
  }
  return parts.map((part) => part.trim());
}

const grain = new Map<string, HTMLCanvasElement>();
const grainUrl = (layer: string) => layer.match(/^url\("(data:.*)"\)$/)?.[1];

/** Decodes the paper grain early, so it is ready when the page is printed. */
export function loadGrain() {
  for (const element of document.querySelectorAll(".newspaper, .ink-edition"))
    for (const layer of splitList(getComputedStyle(element).backgroundImage)) {
      const url = grainUrl(layer);
      if (!url || grain.has(url)) continue;
      const image = new Image();
      image.onload = () => {
        try {
          // A plain copy: the SVG would be drawn again for every tile.
          // Reading it back also fails here where a canvas refuses SVG.
          const tile = document.createElement("canvas");
          tile.width = image.naturalWidth;
          tile.height = image.naturalHeight;
          const ctx = tile.getContext("2d")!;
          ctx.drawImage(image, 0, 0);
          ctx.getImageData(0, 0, 1, 1);
          grain.set(url, tile);
        } catch {
          /* Printed without grain. */
        }
      };
      image.src = url;
    }
}

function addStops(gradient: CanvasGradient, list: string[]) {
  const stops = list.map((stop, i) => {
    const end = stop.lastIndexOf(")") + 1;
    const at = stop.slice(end).trim();
    return {
      color: stop.slice(0, end),
      at: at ? px(at) / 100 : i / (list.length - 1),
    };
  });
  stops.forEach(({ color, at }, i) => {
    if (visible(color)) return gradient.addColorStop(at, color);
    // CSS fades a color out; canvas would fade it through black.
    for (const near of [stops[i - 1], stops[i + 1]])
      if (near && visible(near.color)) {
        const [r, g, b] = near.color.match(/[\d.]+/g)!;
        gradient.addColorStop(at, `rgba(${r},${g},${b},0)`);
      }
  });
}

/** Background gradients and grain. */
function printShade(ctx: CanvasRenderingContext2D, box: Box, value: string) {
  const { left, top, width, height } = box;
  for (const layer of splitList(value).reverse()) {
    const tile = grain.get(grainUrl(layer) ?? "");
    const [, kind, body] =
      layer.match(/^(linear|radial)-gradient\((.*)\)$/) ?? [];
    ctx.save();
    if (tile) {
      ctx.translate(left, top);
      ctx.fillStyle = ctx.createPattern(tile, "repeat")!;
      ctx.fillRect(0, 0, width, Math.min(height, sheetHeight - top));
    } else if (kind) {
      const [shape, ...stops] = splitList(body);
      const center = shape.match(/at ([\d.]+)% ([\d.]+)%/);
      if (kind === "linear" && shape.endsWith("deg")) {
        const angle = (px(shape) * Math.PI) / 180;
        const x = Math.sin(angle),
          y = -Math.cos(angle);
        const reach = (Math.abs(width * x) + Math.abs(height * y)) / 2;
        const cx = left + width / 2,
          cy = top + height / 2;
        const fill = ctx.createLinearGradient(
          cx - x * reach,
          cy - y * reach,
          cx + x * reach,
          cy + y * reach,
        );
        addStops(fill, stops);
        ctx.fillStyle = fill;
        ctx.fillRect(left, top, width, height);
      } else if (kind === "radial" && center) {
        const x = +center[1] / 100,
          y = +center[2] / 100;
        const rx = Math.max(x, 1 - x) * width * Math.SQRT2,
          ry = Math.max(y, 1 - y) * height * Math.SQRT2;
        const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        addStops(fill, stops);
        ctx.translate(left + x * width, top + y * height);
        ctx.scale(rx, ry);
        ctx.fillStyle = fill;
        ctx.fillRect(
          (-x * width) / rx,
          (-y * height) / ry,
          width / rx,
          height / ry,
        );
      }
    }
    ctx.restore();
  }
}

function castShadow(
  ctx: CanvasRenderingContext2D,
  value: string,
  scale: number,
) {
  const match = value.match(
    /^((?:rgb|rgba|oklab|color)\([^)]*\)) (-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px/,
  );
  if (!match || value.includes("inset")) return;
  ctx.shadowColor = match[1];
  ctx.shadowOffsetX = +match[2] * scale;
  ctx.shadowOffsetY = +match[3] * scale;
  ctx.shadowBlur = +match[4] * scale;
}

function printBox(
  ctx: CanvasRenderingContext2D,
  box: Box,
  style: CSSStyleDeclaration,
  scale: number,
) {
  const left = snap(box.left),
    top = snap(box.top);
  const width = snap(box.left + box.width) - left,
    height = snap(box.top + box.height) - top;
  ctx.save();
  if ("filter" in ctx) ctx.filter = style.filter;
  if (visible(style.backgroundColor)) {
    ctx.save();
    castShadow(ctx, style.boxShadow, scale);
    ctx.fillStyle = style.backgroundColor;
    ctx.fillRect(left, top, width, height);
    ctx.restore();
  }
  if (style.backgroundImage !== "none")
    printShade(ctx, { left, top, width, height }, style.backgroundImage);
  for (const side of SIDES) {
    const size = px(style[`border${side}Width`]);
    if (!size || style[`border${side}Style`] === "none") continue;
    ctx.fillStyle = style[`border${side}Color`];
    const double = style[`border${side}Style`] === "double" && size >= 3;
    const line = double ? Math.max(1, Math.round(size / 3)) : size;
    for (const inset of double ? [0, size - line] : [0]) {
      if (side === "Top") ctx.fillRect(left, top + inset, width, line);
      else if (side === "Bottom")
        ctx.fillRect(left, top + height - inset - line, width, line);
      else if (side === "Left") ctx.fillRect(left + inset, top, line, height);
      else ctx.fillRect(left + width - inset - line, top, line, height);
    }
  }
  const outline = px(style.outlineWidth);
  if (outline && style.outlineStyle === "solid") {
    const gap = px(style.outlineOffset) + outline / 2;
    ctx.strokeStyle = style.outlineColor;
    ctx.lineWidth = outline;
    ctx.strokeRect(left - gap, top - gap, width + gap * 2, height + gap * 2);
  }
  ctx.restore();
}

function setFont(ctx: CanvasRenderingContext2D, style: CSSStyleDeclaration) {
  ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  // Also kern around spaces, as the page does.
  ctx.textRendering = "optimizeLegibility";
  ctx.letterSpacing = `${px(style.letterSpacing)}px`;
  ctx.fillStyle = style.color;
}

type Underline = {
  element: Element;
  color: string;
  offset: number;
};

function printText(
  ctx: CanvasRenderingContext2D,
  node: Text,
  style: CSSStyleDeclaration,
  scale: number,
  underline?: Underline,
) {
  // Whole lines keep the spacing between words; the breaks are the browser's.
  const lines: {
    start: number;
    end: number;
    left: number;
    right: number;
    top: number;
  }[] = [];
  const range = document.createRange();
  const place = (start: number, end: number) => {
    range.setStart(node, start);
    range.setEnd(node, end);
    const boxes = Array.from(range.getClientRects(), lifted);
    if (boxes.length > 1 && end - start > 1) {
      // A word can break too, for example after a hyphen.
      for (let i = start; i < end; i++) place(i, i + 1);
      return;
    }
    const box = boxes.find(({ width }) => width);
    if (!box || box.top > sheetHeight) return;
    const line = lines.at(-1);
    if (line && Math.abs(line.top - box.top) < 1) {
      line.end = end;
      line.right = box.right;
    } else
      lines.push({
        start,
        end,
        left: box.left,
        right: box.right,
        top: box.top,
      });
  };
  for (const word of node.data.matchAll(/\S+/g))
    place(word.index, word.index + word[0].length);
  if (!lines.length) return;
  ctx.save();
  setFont(ctx, style);
  castShadow(ctx, style.textShadow, scale);
  const ascent = ctx.measureText("x").fontBoundingBoxAscent;
  for (const { start, end, left, right, top } of lines) {
    const text = node.data.slice(start, end).replace(/\s+/g, " ");
    ctx.fillText(
      style.textTransform === "uppercase" ? text.toUpperCase() : text,
      left,
      top + ascent,
      right - left + 0.5,
    );
    if (underline?.element.contains(node)) {
      ctx.save();
      ctx.fillStyle = underline.color;
      ctx.fillRect(
        left,
        snap(top + ascent + underline.offset),
        right - left,
        Math.max(1, Math.round(px(style.fontSize) / 16)),
      );
      ctx.restore();
    }
  }
  ctx.restore();
}

/** Decorative ::before / ::after marks: a glyph, or a plain line. */
function printMark(
  ctx: CanvasRenderingContext2D,
  element: Element,
  box: Box,
  parent: CSSStyleDeclaration,
  pseudo: "::before" | "::after",
) {
  const style = getComputedStyle(element, pseudo);
  const glyph = style.content.match(/^"(.*)"$/)?.[1];
  if (glyph === undefined || style.position !== "absolute") return;
  const move = new DOMMatrixReadOnly(
    style.transform === "none" ? "" : style.transform,
  );
  const x = box.left + px(parent.borderLeftWidth) + px(style.left) + move.e;
  const y = box.top + px(parent.borderTopWidth) + px(style.top) + move.f;
  ctx.save();
  ctx.globalAlpha = px(style.opacity);
  if (glyph) {
    setFont(ctx, style);
    const text = ctx.measureText(glyph);
    const content = text.fontBoundingBoxAscent + text.fontBoundingBoxDescent;
    ctx.fillText(
      glyph,
      x,
      y + (px(style.height) - content) / 2 + text.fontBoundingBoxAscent,
    );
  } else if (visible(style.backgroundColor)) {
    ctx.fillStyle = style.backgroundColor;
    ctx.fillRect(snap(x), snap(y), px(style.width) * move.a, px(style.height));
  }
  ctx.restore();
}

function printOrnament(
  ctx: CanvasRenderingContext2D,
  svg: SVGSVGElement,
  scale: number,
) {
  for (const shape of svg.querySelectorAll<SVGGraphicsElement>(
    "path, circle",
  )) {
    const matrix = shape.getScreenCTM();
    if (!matrix) continue;
    const path = new Path2D(shape.getAttribute("d") ?? undefined);
    if (shape instanceof SVGCircleElement)
      path.arc(
        shape.cx.baseVal.value,
        shape.cy.baseVal.value,
        shape.r.baseVal.value,
        0,
        Math.PI * 2,
      );
    const style = getComputedStyle(shape);
    ctx.save();
    ctx.setTransform(
      matrix.a * scale,
      matrix.b * scale,
      matrix.c * scale,
      matrix.d * scale,
      matrix.e * scale,
      (matrix.f - lift) * scale,
    );
    if (style.fill !== "none") {
      ctx.globalAlpha = px(style.fillOpacity);
      ctx.fillStyle = style.fill;
      ctx.fill(path);
    }
    if (style.stroke !== "none") {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = style.stroke;
      ctx.lineWidth = px(style.strokeWidth);
      ctx.setLineDash(
        (style.strokeDasharray.match(/[\d.]+/g) ?? []).map(Number),
      );
      ctx.stroke(path);
    }
    ctx.restore();
  }
}

function printPhoto(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  scale: number,
) {
  // A cross-origin picture would make the canvas unreadable for WebGL.
  if (new URL(image.currentSrc, location.href).origin !== location.origin)
    return;
  const frame = image.parentElement!;
  const outer = boxOf(frame);
  const frameStyle = getComputedStyle(frame);
  const style = getComputedStyle(image);
  const inner = {
    left: outer.left + px(frameStyle.borderLeftWidth),
    top: outer.top + px(frameStyle.borderTopWidth),
    width: frame.clientWidth,
    height: frame.clientHeight,
  };
  const clip = ({ left, top, width, height }: Box) => {
    ctx.beginPath();
    ctx.rect(left, top, width, height);
    ctx.clip();
  };
  const box = boxOf(image);
  // object-fit: cover. The whole photo is drawn and clipped, because browsers
  // disagree on the source size of a high-density image.
  const cover = Math.max(
    box.width / image.naturalWidth,
    box.height / image.naturalHeight,
  );
  const width = image.naturalWidth * cover,
    height = image.naturalHeight * cover;
  const [x, y] = style.objectPosition.split(" ").map((v) => px(v) / 100);
  ctx.save();
  clip(inner);
  ctx.save();
  clip(box);
  const filters = [style.filter, frameStyle.filter].filter(
    (filter) => filter !== "none",
  );
  if ("filter" in ctx && filters.length) ctx.filter = filters.join(" ");
  ctx.drawImage(
    image,
    box.left + (box.width - width) * x,
    box.top + (box.height - height) * y,
    width,
    height,
  );
  ctx.restore();
  // The darkened edges of an old photograph.
  const tone = getComputedStyle(frame, "::after");
  ctx.globalCompositeOperation = "multiply";
  printShade(ctx, inner, tone.backgroundImage);
  const [, edge, blur] =
    tone.boxShadow.match(/^(rgba?\([^)]*\)) 0px 0px ([\d.]+)px 0px inset$/) ??
    [];
  if (edge) {
    ctx.shadowColor = edge;
    ctx.shadowBlur = +blur * scale;
    ctx.beginPath();
    ctx.rect(
      inner.left - 99,
      inner.top - 99,
      inner.width + 198,
      inner.height + 198,
    );
    ctx.rect(inner.left, inner.top, inner.width, inner.height);
    ctx.fill("evenodd");
  }
  ctx.restore();
  if (!("filter" in ctx) && frameStyle.filter.includes("grayscale")) {
    // Without canvas filters, remove the color by blending.
    const plain = ctx as CanvasRenderingContext2D;
    plain.save();
    plain.globalCompositeOperation = "saturation";
    plain.fillStyle = "#000";
    plain.fillRect(outer.left, outer.top, outer.width, outer.height);
    plain.restore();
  }
}

/**
 * Returns the print, plus a way to stop waiting for photos. A photo that is
 * still loading is added when it arrives, and onPhoto is called. Without a
 * view, the visible part of the page is printed.
 */
export function printPage(
  width: number,
  onPhoto?: () => void,
  view?: PrintView,
) {
  const page = view?.root ?? document.querySelector<HTMLElement>(".newspaper");
  lift = view?.lift ?? 0;
  sheetHeight = view?.height ?? innerHeight;
  const viewportWidth = document.documentElement.clientWidth;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round((width * sheetHeight) / viewportWidth);
  const ctx = canvas.getContext("2d");
  if (!ctx || !page) throw new Error("The page cannot be printed");
  const scale = canvas.width / viewportWidth;
  ctx.scale(scale, scale);
  // Inside the page, canvas text gets the same smoothing as the page's text.
  canvas.style.display = "none";
  page.append(canvas);
  const waiting = new AbortController();
  let underline: Underline | undefined;
  let complete = true;
  const walker = document.createTreeWalker(
    page,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    (node) => {
      if (!(node instanceof Element)) return NodeFilter.FILTER_ACCEPT;
      if (view?.blank && !node.matches(".sheet, .ink-edition"))
        return node.querySelector(".ink-edition")
          ? NodeFilter.FILTER_SKIP
          : NodeFilter.FILTER_REJECT;
      // A page waiting under this one has no ink yet.
      if (node.matches(".sheet") && getComputedStyle(node).opacity === "0")
        return NodeFilter.FILTER_REJECT;
      const box = boxOf(node);
      // Skips a whole hidden or below-the-fold section at once.
      return box.top > sheetHeight ||
        (view && box.bottom < 0) ||
        (!box.width && !box.height)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT;
    },
  );
  let style = getComputedStyle(page);
  let owner: Element = page;
  for (let node: Node | null = page; node; node = walker.nextNode()) {
    if (node instanceof Text) {
      if (view?.blank) continue;
      if (!node.data.trim() || !node.parentElement) continue;
      if (owner !== node.parentElement) {
        owner = node.parentElement;
        style = getComputedStyle(owner);
      }
      if (style.visibility === "visible")
        printText(ctx, node, style, scale, underline);
      continue;
    }
    if (!(node instanceof Element)) continue;
    if (node instanceof SVGElement) {
      if (node instanceof SVGSVGElement) printOrnament(ctx, node, scale);
      continue;
    }
    owner = node;
    style = getComputedStyle(node);
    if (style.textDecorationLine === "underline")
      underline = {
        element: node,
        color: style.textDecorationColor,
        offset: px(style.textUnderlineOffset) || px(style.fontSize) / 10,
      };
    const box = boxOf(node);
    if (box.bottom < 0 || style.visibility !== "visible") continue;
    if (node instanceof HTMLImageElement) {
      if (node.complete && node.naturalWidth) printPhoto(ctx, node, scale);
      else {
        complete = false;
        if (onPhoto)
          node.addEventListener(
            "load",
            () => {
              printPhoto(ctx, node, scale);
              onPhoto();
            },
            { once: true, signal: waiting.signal },
          );
      }
      continue;
    }
    printBox(ctx, box, style, scale);
    printMark(ctx, node, box, style, "::before");
    printMark(ctx, node, box, style, "::after");
  }
  canvas.remove();
  lift = 0;
  return { canvas, complete, stop: () => waiting.abort() };
}
