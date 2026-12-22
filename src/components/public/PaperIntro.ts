import {
  AmbientLight,
  CanvasTexture,
  Color,
  DirectionalLight,
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PCFShadowMap,
  PlaneGeometry,
  Scene,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
  WebGLRenderer,
} from "three";
import { printPage } from "./PagePrint";
import { pieceCenter, tornPieces, type Point } from "./PaperTear";

type Options = {
  host: HTMLElement;
  mobile: boolean;
  onError: () => void;
};

const clamp = (value: number, min = 0, max = 1) =>
  Math.max(min, Math.min(max, value));
const ease = (value: number) => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};
// Flatter at both ends than ease(): a held close-up, then a decisive pull back.
const pull = (value: number) => {
  const t = clamp(value);
  return t * t * t * (t * (t * 6 - 15) + 10);
};

const FLIGHT_MS = 520;
// The headline piece is already falling when the first frame is drawn.
const landingDelay = (order: number) => (order ? 110 + order * 130 : -190);

function printColumns(
  ctx: CanvasRenderingContext2D,
  columns: number,
  margin: number,
  top: number,
  fontSize: number,
) {
  const { width: w, height: h } = ctx.canvas;
  const words = Array.from(document.querySelectorAll(".newspaper main p"))
    .map((element) => element.textContent ?? "")
    .join(" ")
    .split(/\s+/)
    .filter(Boolean);
  let word = 0;
  const size = Math.max(7, fontSize);
  ctx.font = `${size}px Georgia`;
  const spaceWidth = ctx.measureText(" ").width;
  const wordWidths = new Map(
    [...new Set(words)].map((text) => [text, ctx.measureText(text).width]),
  );
  const colWidth = (w - margin * 2) / columns;
  ctx.fillStyle = "#30251ba6";
  ctx.textAlign = "left";
  for (let col = 0; col < columns; col++) {
    const x = margin + col * colWidth;
    for (let y = top; y < h - margin; y += size * 1.29) {
      let line = "";
      let lineWidth = 0;
      while (words.length) {
        const next = words[word % words.length];
        const nextWidth = wordWidths.get(next)! + (line ? spaceWidth : 0);
        if (line && lineWidth + nextWidth > colWidth - 24) break;
        line += `${line ? " " : ""}${next}`;
        lineWidth += nextWidth;
        word++;
      }
      ctx.fillText(line, x, y, colWidth - 24);
    }
    ctx.fillRect(x + colWidth - 14, top, 1, h - top - margin);
  }
}

/** Older editions pasted on the wall behind the assembling page. */
function wallTexture(mobile: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = mobile ? 512 : 1024;
  canvas.height = Math.round(
    (canvas.width * innerHeight) / document.documentElement.clientWidth,
  );
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");
  ctx.fillStyle = "#cdb98f";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  printColumns(ctx, mobile ? 3 : 6, 0, 8, 9);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function paperCrease(u: number, v: number) {
  return (
    (Math.abs(Math.sin(u * 19 + v * 8 + 0.4)) - 0.5) * 0.9 +
    (Math.abs(Math.sin(v * 23 - u * 7)) - 0.5) * 0.65 +
    Math.sin(u * 31 + v * 27) * 0.16
  );
}

function paperBump() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable");
  const pixels = context.createImageData(256, 256);
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      const value =
        128 +
        paperCrease(x / 255, 1 - y / 255) * 70 +
        Math.sin(x * 73 + y * 127) * 9;
      const i = (y * 256 + x) * 4;
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = value;
      pixels.data[i + 3] = 255;
    }
  context.putImageData(pixels, 0, 0);
  return new CanvasTexture(canvas);
}

/** Frame the real headline: how close to start, and where to look. */
function headlineFocus(viewportWidth: number) {
  const element = document.querySelector<HTMLElement>(".newspaper h1");
  if (!element) return { zoom: 2.4, x: 0.5, y: 0.4 };
  const range = document.createRange();
  range.selectNodeContents(element);
  const box = range.getBoundingClientRect();
  return {
    zoom: clamp(
      Math.min(
        (viewportWidth * 0.86) / Math.max(1, box.width),
        (innerHeight * 0.72) / Math.max(1, box.height),
      ),
      2,
      3.2,
    ),
    x: clamp((box.left + box.width / 2) / viewportWidth),
    y: clamp((box.top + box.height / 2) / innerHeight),
  };
}

function pieceGeometry(points: Point[], width: number, height: number) {
  const [first, ...rest] = points;
  const shape = new Shape();
  shape.moveTo(first[0], first[1]);
  for (const [x, y] of rest) shape.lineTo(x, y);
  shape.closePath();
  const geometry = new ShapeGeometry(shape);
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++)
    uv.setXY(
      i,
      position.getX(i) / width + 0.5,
      position.getY(i) / height + 0.5,
    );
  return geometry;
}

/** Pull torn edges inwards by an uneven amount, exposing the paper's pale core. */
function printedFace(points: Point[], width: number, height: number) {
  return points.map(([x, y], i): Point => {
    const [px, py] = points[(i + points.length - 1) % points.length];
    const [nx, ny] = points[(i + 1) % points.length];
    const length = Math.hypot(nx - px, ny - py) || 1;
    const depth = 0.026 + 0.018 * Math.sin(i * 2.7) + 0.012 * Math.sin(i * 7.1);
    // Points run clockwise with y up, so the inside is on the right.
    const onSide = Math.abs(Math.abs(x) - width / 2) < 1e-6;
    const onEnd = Math.abs(Math.abs(y) - height / 2) < 1e-6;
    return [
      x + (onSide ? 0 : ((ny - py) / length) * depth),
      y - (onEnd ? 0 : ((nx - px) / length) * depth),
    ];
  });
}

/** Nine torn pieces slam together while the camera pulls back to the page. */
export function createPaperIntro({ host, mobile, onError }: Options) {
  const viewportWidth = document.documentElement.clientWidth;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", {
    alpha: true,
    antialias: !mobile,
    powerPreference: "low-power",
  });
  if (!context) throw new Error("WebGL 2 unavailable");
  // Without a graphics card the processor draws the scene and the page freezes,
  // "Skip intro" included. Those computers get the lighter CSS version.
  const info = context.getExtension("WEBGL_debug_renderer_info");
  const gpu = String(
    context.getParameter(
      info ? info.UNMASKED_RENDERER_WEBGL : context.RENDERER,
    ),
  );
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpu)) {
    context.getExtension("WEBGL_lose_context")?.loseContext();
    throw new Error("WebGL runs without a graphics card");
  }
  let disposed = false;
  const cleanups: (() => void)[] = [
    () => context.getExtension("WEBGL_lose_context")?.loseContext(),
    () => canvas.remove(),
  ];
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const cleanup of cleanups.reverse()) {
      try {
        cleanup();
      } catch {
        /* Continue releasing the remaining resources. */
      }
    }
  };
  try {
    const renderer = new WebGLRenderer({
      canvas,
      context,
      alpha: true,
      antialias: !mobile,
    });
    cleanups.push(() => renderer.dispose());
    renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1 : 1.5));
    renderer.setSize(viewportWidth, innerHeight);
    renderer.setClearColor(0x000000, 0);
    const scene = new Scene();
    const height = 6;
    const width = (height * viewportWidth) / innerHeight;
    const camera = new PerspectiveCamera(
      35,
      viewportWidth / innerHeight,
      0.1,
      30,
    );
    camera.position.z = height / (2 * Math.tan((35 * Math.PI) / 360));
    const base = camera.position.z;
    const focus = headlineFocus(viewportWidth);
    // The opening frames this print up to three times closer than the page.
    const page = printPage(mobile ? 1024 : 2560, () => {
      texture.needsUpdate = true;
    });
    cleanups.push(page.stop);
    const texture = new CanvasTexture(page.canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = mobile ? 1 : 4;
    cleanups.push(() => texture.dispose());
    const fibers = mobile ? undefined : paperBump();
    if (fibers) cleanups.push(() => fibers.dispose());
    const paper = {
      ...(fibers && { bumpMap: fibers, bumpScale: 1.6 }),
      roughness: 1,
      metalness: 0,
    };
    const print = new MeshStandardMaterial({ ...paper, map: texture });
    const core = new MeshStandardMaterial({ color: 0xfff6e2, roughness: 1 });
    // Fades in over the joined pieces, closing the tears before the page shows.
    const healed = new MeshStandardMaterial({
      ...paper,
      map: texture,
      transparent: true,
      opacity: 0,
    });
    const wallPrint = wallTexture(mobile);
    cleanups.push(() => wallPrint.dispose());
    const backing = new MeshStandardMaterial({
      map: wallPrint,
      roughness: 1,
    });
    for (const material of [print, core, healed, backing])
      cleanups.push(() => material.dispose());
    const plane = new PlaneGeometry(width, height);
    cleanups.push(() => plane.dispose());
    const wall = new Mesh(plane, backing);
    wall.position.z = -0.5;
    wall.scale.setScalar(1.12);
    wall.receiveShadow = !mobile;
    const sheet = new Mesh(plane, healed);
    sheet.position.z = 0.02;
    sheet.visible = false;
    scene.add(wall, sheet);
    const wallStart = new Color(0x1f1b15),
      wallEnd = new Color(0x65543e);
    const focusX = (focus.x - 0.5) * width,
      focusY = (0.5 - focus.y) * height;
    // Center the headline, without looking past the edge of the page.
    const reachable = 1 - 1 / focus.zoom;
    const aimX = clamp(focusX / reachable, -width / 2, width / 2),
      aimY = clamp(focusY / reachable, -height / 2, height / 2);
    const pieces = tornPieces(mobile ? 14 : 26)
      .map((unit, index) => {
        const [u, v] = pieceCenter(unit);
        const x = (u - 0.5) * width,
          y = (0.5 - v) * height;
        const outline = unit.map(([px, py]): Point => [
          (px - 0.5) * width,
          (0.5 - py) * height,
        ]);
        const back = pieceGeometry(outline, width, height);
        const front = pieceGeometry(
          printedFace(outline, width, height),
          width,
          height,
        );
        const group = new Group();
        for (const [geometry, material, z] of [
          [back, core, 0],
          [front, print, 0.008],
        ] as const) {
          geometry.translate(-x, -y, z);
          cleanups.push(() => geometry.dispose());
          const mesh = new Mesh(geometry, material);
          mesh.castShadow = !mobile && material === core;
          mesh.receiveShadow = !mobile;
          group.add(mesh);
        }
        group.visible = false;
        scene.add(group);
        return {
          group,
          x,
          y,
          distance: Math.hypot(x - focusX, y - focusY),
          angle: Math.atan2(y - focusY, x - focusX) || index,
          spin: (index % 2 ? 1 : -1) * (0.35 + (index % 3) * 0.16),
          tilt: Math.sin(index * 2.3) * 0.75,
        };
      })
      // The headline lands first; the rest follow as the camera reveals them.
      .sort((a, b) => a.distance - b.distance);
    // Neutral light, balanced so flat paper shows the page's own #e6d5b6.
    const lamp = mobile ? 0.95 : 0.8;
    const slant = 6 / Math.hypot(3, 4, 6);
    const keyFor = (ambient: number) => (3.19 - ambient) / slant;
    const ambient = new AmbientLight(0xffffff, lamp);
    scene.add(ambient);
    const light = new DirectionalLight(0xffffff, keyFor(lamp));
    light.position.set(-3, 4, 6);
    // One small shadow map on desktop only; mobile relies on the pale torn edges.
    if (!mobile) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = PCFShadowMap;
      light.castShadow = true;
      light.shadow.mapSize.set(1024, 1024);
      Object.assign(light.shadow.camera, {
        left: -width / 2 - 1,
        right: width / 2 + 1,
        top: 5,
        bottom: -5,
        near: 0.5,
        far: 20,
      });
      light.shadow.normalBias = 0.035;
      light.shadow.bias = -0.0004;
      cleanups.push(() => light.shadow.dispose());
    }
    scene.add(light);
    const rim = new DirectionalLight(0xd4dcea, 0.85);
    rim.position.set(4, -1, -2);
    scene.add(rim);
    const lost = (event: Event) => {
      event.preventDefault();
      onError();
    };
    canvas.addEventListener("webglcontextlost", lost);
    cleanups.push(() => canvas.removeEventListener("webglcontextlost", lost));
    const render = (elapsed: number) => {
      if (disposed) return;
      const heal = ease((elapsed - 2350) / 700);
      let impact = 0;
      pieces.forEach((piece, order) => {
        const local = elapsed - landingDelay(order);
        const t = clamp(local / FLIGHT_MS);
        const { group } = piece;
        group.visible = local >= 0;
        // Drift slows while the drop accelerates, so each piece hits the page.
        const drift = (1 - t) ** 3;
        const drop = 1 - t ** 2.4;
        const reach = (order ? 1.5 : 0.5) * drift;
        group.position.set(
          piece.x + Math.cos(piece.angle) * reach,
          piece.y + Math.sin(piece.angle) * reach,
          base * 0.42 * drop,
        );
        group.rotation.set(
          piece.tilt * drop,
          -piece.tilt * 0.8 * drop,
          piece.spin * drift,
        );
        // Landed pieces keep a hairline tear between them until the page heals.
        group.scale.setScalar(0.988 + 0.012 * heal);
        if (t === 1) impact += Math.exp(-(local - FLIGHT_MS) / 70);
      });
      sheet.visible = heal > 0;
      healed.opacity = heal;
      // Zoom out around the headline. At zoom 1 the print covers the live page
      // exactly, so the last frame can dissolve without a jump.
      const back = pull((elapsed - 120) / 2680);
      const zoom =
        focus.zoom ** (1 - back) *
        (1 + 0.012 * Math.min(1, impact) * (1 - heal));
      const shift = 1 - 1 / zoom;
      camera.position.set(aimX * shift, aimY * shift, base / zoom);
      camera.rotation.z = -0.07 * (1 - back);
      backing.color.lerpColors(wallStart, wallEnd, ease(elapsed / 600));
      // Softer shadows as the page heals, at the same overall brightness.
      ambient.intensity = lamp + heal * (1.6 - lamp);
      light.intensity = keyFor(ambient.intensity);
      print.bumpScale = healed.bumpScale = 1.6 * (1 - heal);
      renderer.render(scene, camera);
    };
    render(0); // Compile shaders before swapping the visible fallback.
    host.appendChild(canvas);
    return { render, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
