// Draws the ink leaving one newspaper page and gathering into the next. One
// flat shader, drawn only when the reader scrolls. The live page stays
// underneath and shows wherever the ink is at rest.

export type Print = {
  key: string;
  ink: HTMLCanvasElement;
  blank: HTMLCanvasElement;
};
export type PaperInk = {
  has: (key: string) => boolean;
  add: (print: Print) => void;
  /** Frees every print whose key is not listed. */
  keep: (keys: string[]) => void;
  resize: (width: number, height: number, scale: number) => void;
  draw: (from: string, to: string, progress: number, seed: number) => boolean;
  dispose: () => void;
};

const VERTEX = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D fromInk, fromBlank, toInk, toBlank, noise;
uniform vec2 size;
uniform float scale, progress, seed;
out vec4 color;

const float BAND = 0.7;
const float SHARE = 0.68;
const int TAPS = 5;

// 0 where the ink rests on the page, 1 where it has left it.
float spread(float time, float order) {
  return clamp((time * (1.0 + BAND) - order) / BAND, 0.0, 1.0);
}

// What is written on the page, as a difference from its bare paper, so the
// same sum works for dark ink on light paper and light ink on dark paper.
// The bare paper is marked see-through where a photo hangs (see PaperSheets).
vec4 written(sampler2D ink, sampler2D blank, vec2 uv) {
  vec4 paper = texture(blank, uv);
  return vec4(texture(ink, uv).rgb - paper.rgb, step(paper.a, 0.8));
}

vec3 inkAt(sampler2D ink, sampler2D blank, vec2 uv, vec2 drift, float gone,
  float speck, float jitter) {
  if (gone >= 1.0) return vec3(0.0);
  vec4 here = written(ink, blank, uv);
  // Photos never bend: they lose their print in place, speck by speck.
  vec3 photo = here.rgb * here.a *
    (1.0 - smoothstep(speck * 0.5 - 0.1, speck * 0.5 + 0.5, gone));
  if (gone <= 0.0) return here.rgb;
  vec3 smoke = vec3(0.0);
  for (int i = 0; i < TAPS; i++) {
    vec4 there = written(ink, blank,
      uv + drift * (0.3 + 0.7 * (float(i) + jitter) / float(TAPS)));
    smoke += there.rgb * (1.0 - there.a);
  }
  vec3 text = mix(smoke / float(TAPS), here.rgb * (1.0 - here.a),
    1.0 - smoothstep(0.0, 0.28, gone));
  return photo + text * (1.0 - gone) * (1.0 + 0.5 * gone);
}

void main() {
  vec2 point = vec2(gl_FragCoord.x, size.y * scale - gl_FragCoord.y) / scale;
  vec2 uv = point / size;
  vec4 broad = texture(noise, point / 1100.0 + seed);
  vec4 fine = texture(noise, point / 310.0 - seed);
  vec4 grain = texture(noise, point / 97.0 + seed * 2.0);
  vec4 dust = texture(noise, point / 512.0 + seed * 3.0);
  float jitter = fract(52.9829189 *
    fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

  // The page empties and fills from the top, in uneven blots.
  float blots = broad.r * 0.68 + fine.r * 0.24 + grain.r * 0.08;
  float order = clamp(mix(blots, uv.y, 0.42), 0.0, 1.0);
  float leaving = spread(progress / SHARE, order);
  float arriving = 1.0 - spread((progress - 1.0 + SHARE) / SHARE, order);

  // Smoke curls while it rises. The whole sheet breathes with it.
  float swell = sin(3.14159265 * progress);
  float wave = sin(uv.x * 5.0 + uv.y * 3.4 - progress * 8.0 + broad.g * 3.0);
  vec2 curl = (broad.gb - 0.5) * 2.0 + (fine.gb - 0.5) * 0.9;
  vec2 rise = (curl * 130.0 + vec2(wave * 9.0, 70.0)) * leaving * leaving;
  vec2 fall =
    (curl.yx * 120.0 + vec2(wave * 9.0, -60.0)) * arriving * arriving;

  float speck = mix(fine.g, grain.g, 0.55);
  vec3 fromPaper = texture(fromBlank, uv).rgb;
  vec3 toPaper = texture(toBlank, uv).rgb;
  float tide = (progress - 0.3) / 0.4 * 1.12 - 0.06 - order;
  float flood = smoothstep(-0.02, 0.022, tide);
  vec3 paper = mix(fromPaper, toPaper, flood);

  vec3 ink = vec3(0.0);
  if (leaving < 1.0)
    ink += (1.0 - flood * step(0.2, distance(fromPaper, toPaper))) *
      inkAt(fromInk, fromBlank, uv, rise / size, leaving, speck, jitter);
  if (arriving < 1.0)
    ink += (1.0 - (1.0 - flood) * step(0.2, distance(fromPaper, toPaper))) *
      inkAt(toInk, toBlank, uv, fall / size, arriving, speck, jitter);

  float moving = progress < 0.5 ? leaving : arriving;
  float cover = smoothstep(0.0, 0.05, moving);
  vec3 result = paper * (1.0 + wave * swell * cover * 0.035) + ink;

  // Gold catches the light along the edge of the spell.
  float light = dot(paper, vec3(0.3, 0.6, 0.1));
  vec3 gold = light > 0.5 ? vec3(0.72, 0.5, 0.17) : vec3(0.95, 0.8, 0.5);
  float edge = smoothstep(0.02, 0.14, moving) *
    (1.0 - smoothstep(0.25, 0.75, moving));
  float glint = smoothstep(0.25, 0.7, dust.a) *
    (0.6 + 0.4 * sin(progress * 40.0 + dust.r * 50.0));
  float photo = progress < 0.5 ? texture(fromBlank, uv).a : texture(toBlank, uv).a;
  result = mix(result, gold, edge * glint * 0.85 * step(0.8, photo));
  float rim = smoothstep(-0.035, 0.0, tide) * (1.0 - smoothstep(0.0, 0.03, tide));
  result = mix(result, vec3(0.78, 0.57, 0.24),
    rim * 0.6 * step(0.2, distance(fromPaper, toPaper)));

  color = vec4(clamp(result, 0.0, 1.0) * cover, cover);
}`;

const NOISE = 256;
/** Tiling noise: blots in red, two smoke directions, and loose specks. */
function noisePixels() {
  let state = 20261226;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const clouds = (first: number) => {
    const values = new Float32Array(NOISE * NOISE);
    for (let octave = 0, weight = 0.56; octave < 4; octave++, weight *= 0.48) {
      const cells = first << octave;
      const grid = Array.from({ length: cells * cells }, random);
      for (let y = 0; y < NOISE; y++)
        for (let x = 0; x < NOISE; x++) {
          const u = (x / NOISE) * cells,
            v = (y / NOISE) * cells;
          const i = Math.floor(u),
            j = Math.floor(v);
          const a = u - i,
            b = v - j;
          const s = a * a * (3 - 2 * a),
            t = b * b * (3 - 2 * b);
          const right = (i + 1) % cells,
            below = ((j + 1) % cells) * cells;
          const top =
            grid[j * cells + i] * (1 - s) + grid[j * cells + right] * s;
          const bottom = grid[below + i] * (1 - s) + grid[below + right] * s;
          values[y * NOISE + x] += (top * (1 - t) + bottom * t) * weight;
        }
    }
    // Use the whole range, so blots reach both the first and last moment.
    let low = 1,
      high = 0;
    for (const value of values) {
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    return values.map((value) => (value - low) / (high - low));
  };
  const layers = [clouds(4), clouds(3), clouds(3)];
  const pixels = new Uint8Array(NOISE * NOISE * 4);
  for (let i = 0; i < NOISE * NOISE; i++) {
    layers.forEach((layer, channel) => {
      pixels[i * 4 + channel] = Math.round(layer[i] * 255);
    });
    pixels[i * 4 + 3] = random() > 0.988 ? 255 : 0;
  }
  return pixels;
}

/** Returns null on computers that would draw this without a graphics card. */
export function createPaperInk(
  host: HTMLElement,
  onLost: () => void,
): PaperInk | null {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl) return null;
  const release = () => gl.getExtension("WEBGL_lose_context")?.loseContext();
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    release();
    return null;
  }
  gl.useProgram(program);
  gl.bindVertexArray(gl.createVertexArray());
  const at = (name: string) => gl.getUniformLocation(program, name);
  const uniforms = {
    size: at("size"),
    scale: at("scale"),
    progress: at("progress"),
    seed: at("seed"),
  };
  ["fromInk", "fromBlank", "toInk", "toBlank", "noise"].forEach((name, unit) =>
    gl.uniform1i(at(name), unit),
  );
  const texture = (wrap: number) => {
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return made;
  };
  gl.activeTexture(gl.TEXTURE4);
  texture(gl.REPEAT);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    NOISE,
    NOISE,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    noisePixels(),
  );
  gl.activeTexture(gl.TEXTURE0);

  const prints = new Map<string, { ink: WebGLTexture; blank: WebGLTexture }>();
  const upload = (source: HTMLCanvasElement) => {
    const made = texture(gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    return made;
  };
  const drop = (key: string) => {
    const print = prints.get(key);
    if (!print) return;
    gl.deleteTexture(print.ink);
    gl.deleteTexture(print.blank);
    prints.delete(key);
  };
  let disposed = false;
  const lost = (event: Event) => {
    event.preventDefault();
    if (!disposed) onLost();
  };
  canvas.addEventListener("webglcontextlost", lost);
  host.append(canvas);

  return {
    has: (key) => prints.has(key),
    add({ key, ink, blank }) {
      drop(key);
      gl.activeTexture(gl.TEXTURE0);
      prints.set(key, { ink: upload(ink), blank: upload(blank) });
    },
    keep(keys) {
      for (const key of [...prints.keys()]) if (!keys.includes(key)) drop(key);
    },
    resize(width, height, scale) {
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uniforms.size, width, height);
      gl.uniform1f(uniforms.scale, canvas.width / width);
    },
    draw(from, to, progress, seed) {
      const first = prints.get(from),
        second = prints.get(to);
      if (!first || !second) return false;
      [first.ink, first.blank, second.ink, second.blank].forEach(
        (source, unit) => {
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, source);
        },
      );
      gl.uniform1f(uniforms.progress, progress);
      gl.uniform1f(uniforms.seed, seed);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return true;
    },
    dispose() {
      disposed = true;
      canvas.removeEventListener("webglcontextlost", lost);
      [...prints.keys()].forEach(drop);
      release();
      canvas.remove();
    },
  };
}
