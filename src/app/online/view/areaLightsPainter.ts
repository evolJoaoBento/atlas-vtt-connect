/**
 * The lights of kept areas (and their magical darknesses) drawn into one WebGL canvas, which the areas' lights layer lays on the 2D canvas
 * under the fog (`layers/areaLightsLayer.ts`). One program draws every light: a quad over the box the light reaches, and the fragment shader
 * works the light's opacity at each pixel with the arithmetic of `areaLightMath.ts` (the same fade, floor, soft beam sides, outline distance
 * and darkness rim), writing the light's colour premultiplied at that opacity, so laying it over the map lerps the map towards the colour
 * (the page has no ambient to add to) and a darkness lays black. Browser only: tests fake the painter (`AreaLightsPainter`). Shared with the web page.
 */
import { lightingConstants } from '../../../../packages/atlas-shared/src/index';
import { DARKNESS_STRENGTH, DIM_SHARE, GLOW_STRENGTH, KNEE } from './areaLightMath';
import { MAX_AREA_LIGHT_CORNERS } from '../scene/sceneAreaLights';

/** One light as it is drawn at this moment: flicker already applied. World pixels and radians. */
export interface LightDraw {
  x: number;
  y: number;
  bright: number;
  dim: number;
  /** Colour and the opacity at full level (intensity and flicker in it), or for a darkness its rim in `rim`. */
  tint: readonly [number, number, number];
  intensity: number;
  darkness: boolean;
  rim: number;
  /** A beam: where it faces (radians), its opening, and its inner width (negative: none); an opening of 0 is no beam. */
  facing: number;
  angle: number;
  inner: number;
  /** An outline: flat x, y; empty for a light from a point. */
  outline: readonly number[];
  /** Where the light reaches past walls that block it: flat x, y round the light's place; empty for none (the light is drawn whole). */
  reach?: readonly number[];
  /** Where an outline's light reaches past walls: rings of flat x, y, read even-odd; empty for none. */
  rings?: ReadonlyArray<readonly number[]>;
}

/** One picture of the lights: the world area it covers, the size it is drawn at, and every light in it, lights before darknesses. */
export interface AreaLightsPaint {
  area: { x: number; y: number; width: number; height: number };
  width: number;
  height: number;
  lights: readonly LightDraw[];
}

export interface AreaLightsPainter {
  /** Draws `paint`; the canvas it was drawn on, or null when nothing can be drawn (no WebGL, a lost context, a shader that did not build). */
  paint(paint: AreaLightsPaint): HTMLCanvasElement | null;
  dispose(): void;
}

/** The longest side the canvas is made at. */
export const LIGHTS_MAX_SIDE = 4096;

export const AREA_LIGHT_VERTEX = `#version 300 es
in vec2 aCorner;
out vec2 vWorld;
uniform vec4 uArea;
uniform vec4 uBox;
void main() {
  vWorld = uBox.xy + aCorner * uBox.zw;
  vec2 unit = (vWorld - uArea.xy) / uArea.zw;
  gl_Position = vec4(unit.x * 2.0 - 1.0, 1.0 - unit.y * 2.0, 0.0, 1.0);
}`;

const FADE_POWER = lightingConstants.FADE_POWER;
const FADE_MIN = lightingConstants.LIGHT_FADE_MIN;
const BEAM_EDGE = lightingConstants.BEAM_EDGE;
const MAX_CORNERS = MAX_AREA_LIGHT_CORNERS;

export const AREA_LIGHT_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vWorld;
out vec4 finalColor;
uniform vec4 uLight;   // x, y, bright, dim
uniform vec4 uTint;    // rgb, intensity
uniform vec4 uBeam;    // facing, angle, inner (negative: none), darkness rim
uniform vec2 uKind;    // darkness (1), corners
uniform float uMask;   // 1: only mark where the light reaches (no colour)
uniform vec2 uCorner[${MAX_CORNERS}];
const float PI = 3.14159265;
float fadeOf(float u) {
  u = clamp(u, 0.0, 1.0);
  return pow(u * (2.0 - u), ${(1.5 * FADE_POWER).toFixed(2)});
}
float outlineDistance(vec2 p, int n) {
  bool inside = false;
  float best = 1e9;
  for (int i = 0; i < ${MAX_CORNERS}; i++) {
    if (i >= n) break;
    vec2 a = uCorner[i == 0 ? n - 1 : i - 1];
    vec2 b = uCorner[i];
    if ((a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    vec2 ab = b - a;
    float l2 = dot(ab, ab);
    float t = l2 > 0.0 ? clamp(dot(p - a, ab) / l2, 0.0, 1.0) : 0.0;
    best = min(best, distance(p, a + t * ab));
  }
  return inside ? 0.0 : best;
}
void main() {
  if (uMask > 0.5) { finalColor = vec4(0.0); return; }
  float bright = uLight.z;
  float dim = uLight.w;
  int corners = int(uKind.y);
  float d = corners > 0 ? outlineDistance(vWorld, corners) : distance(vWorld, uLight.xy);
  if (d >= dim) discard;
  if (uKind.x > 0.5) {
    float u = clamp((dim - d) / max(uBeam.w, 1e-3), 0.0, 1.0);
    float a = ${DARKNESS_STRENGTH.toFixed(3)} * (u * u * (3.0 - 2.0 * u));
    finalColor = vec4(0.0, 0.0, 0.0, a);
    return;
  }
  float from = min(bright, dim * (1.0 - ${FADE_MIN.toFixed(3)}));
  float fade = fadeOf((dim - d) / max(dim - from, 1e-3));
  float k = clamp((d - bright) / max(${KNEE.toFixed(3)} * dim, 1e-6), 0.0, 1.0);
  float level = (1.0 + (${DIM_SHARE.toFixed(4)} - 1.0) * (k * k * (3.0 - 2.0 * k))) * fade;
  if (uBeam.y > 0.0 && corners == 0) {
    vec2 r = vWorld - uLight.xy;
    float dist = length(r);
    float off = abs(atan(r.y, r.x) - uBeam.x);
    off = min(off, 2.0 * PI - off);
    float half_ = uBeam.y * 0.5;
    if (off >= half_) discard;
    float share;
    if (uBeam.z >= 0.0) {
      float ih = uBeam.z * 0.5;
      share = off <= ih ? 1.0 : fadeOf((half_ - off) / max(half_ - ih, 1e-6));
    } else {
      float edge = min(${FADE_MIN.toFixed(3)} * dim, max(1.0, ${BEAM_EDGE.toFixed(3)} * dist * sin(min(half_, PI - half_))));
      float s = clamp(dist * sin(half_ - off) / max(edge, 1e-3), 0.0, 1.0);
      share = s * s * (3.0 - 2.0 * s);
    }
    level *= share;
  }
  float a = clamp(${GLOW_STRENGTH.toFixed(3)} * uTint.w * level, 0.0, 0.6);
  finalColor = vec4(uTint.rgb * a, a);
}`;

const UNIFORMS = ['uArea', 'uBox', 'uLight', 'uTint', 'uBeam', 'uKind', 'uCorner', 'uMask'] as const;
type Where = Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;

/**
 * A painter on a canvas made by `makeCanvas`, or null where WebGL 2 is not there (the lights are then not drawn: Atlas's darkness over
 * the map still shows what they reveal). `onRestore` is told when a lost context came back, so the view can draw again.
 */
export function createAreaLightsPainter(makeCanvas: () => HTMLCanvasElement, onRestore: () => void = () => undefined): AreaLightsPainter | null {
  let canvas: HTMLCanvasElement | null;
  let gl: WebGL2RenderingContext | null;
  try {
    canvas = makeCanvas();
    gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: true, preserveDrawingBuffer: true });
  } catch {
    return null;
  }
  if (!gl || !canvas) return null;
  const context = gl;
  const surface = canvas;
  let program: WebGLProgram | null = null;
  let where: Where | null = null;
  let buffer: WebGLBuffer | null = null;
  let broken = false;
  let lost = false;
  let disposed = false;

  const onLost = (event: Event): void => {
    event.preventDefault();
    lost = true;
    program = null;
    where = null;
    buffer = null;
  };
  const onRestored = (): void => {
    lost = false;
    onRestore();
  };
  surface.addEventListener('webglcontextlost', onLost);
  surface.addEventListener('webglcontextrestored', onRestored);

  function compile(type: number, source: string): WebGLShader | null {
    const shader = context.createShader(type);
    if (!shader) return null;
    context.shaderSource(shader, source);
    context.compileShader(shader);
    if (context.getShaderParameter(shader, context.COMPILE_STATUS)) return shader;
    console.error('[Atlas online] the area light shader did not compile', context.getShaderInfoLog(shader));
    context.deleteShader(shader);
    return null;
  }

  function build(): boolean {
    const vertex = compile(context.VERTEX_SHADER, AREA_LIGHT_VERTEX);
    const fragment = compile(context.FRAGMENT_SHADER, AREA_LIGHT_FRAGMENT);
    const made = context.createProgram();
    if (!vertex || !fragment || !made) return false;
    context.attachShader(made, vertex);
    context.attachShader(made, fragment);
    context.bindAttribLocation(made, 0, 'aCorner');
    context.linkProgram(made);
    context.deleteShader(vertex);
    context.deleteShader(fragment);
    if (!context.getProgramParameter(made, context.LINK_STATUS)) {
      console.error('[Atlas online] the area light program did not link', context.getProgramInfoLog(made));
      context.deleteProgram(made);
      return false;
    }
    program = made;
    where = Object.fromEntries(UNIFORMS.map((name) => [name, context.getUniformLocation(made, name)])) as Where;
    return true;
  }

  function quad(): void {
    if (buffer) return;
    buffer = context.createBuffer();
    context.bindBuffer(context.ARRAY_BUFFER, buffer);
    context.bufferData(context.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), context.STATIC_DRAW);
    context.enableVertexAttribArray(0);
    context.vertexAttribPointer(0, 2, context.FLOAT, false, 0, 0);
  }

  const corners = new Float32Array(MAX_CORNERS * 2);
  let fan: WebGLBuffer | null = null;

  /** Marks (in the stencil) where `light` reaches: a fan from the light's place over its reach polygon, which is star-shaped round it. */
  function markReach(light: LightDraw, reach: readonly number[], uniforms: Where): void {
    const n = Math.floor(reach.length / 2);
    const data = new Float32Array((n + 2) * 2);
    data[0] = light.x;
    data[1] = light.y;
    for (let i = 0; i < n * 2; i++) data[2 + i] = reach[i]!;
    data[2 + n * 2] = reach[0]!;
    data[3 + n * 2] = reach[1]!;
    fan ??= context.createBuffer();
    context.bindBuffer(context.ARRAY_BUFFER, fan);
    context.bufferData(context.ARRAY_BUFFER, data, context.DYNAMIC_DRAW);
    context.vertexAttribPointer(0, 2, context.FLOAT, false, 0, 0);
    context.clear(context.STENCIL_BUFFER_BIT);
    context.enable(context.STENCIL_TEST);
    context.stencilFunc(context.ALWAYS, 1, 0xff);
    context.stencilOp(context.KEEP, context.KEEP, context.REPLACE);
    context.colorMask(false, false, false, false);
    // The vertex shader places a corner at `box.xy + corner * box.zw`: the unit box leaves world positions as they are.
    context.uniform4f(uniforms.uBox, 0, 0, 1, 1);
    context.uniform1f(uniforms.uMask, 1);
    context.drawArrays(context.TRIANGLE_FAN, 0, n + 2);
    context.uniform1f(uniforms.uMask, 0);
    context.colorMask(true, true, true, true);
    context.stencilFunc(context.EQUAL, 1, 0xff);
    context.stencilOp(context.KEEP, context.KEEP, context.KEEP);
    context.bindBuffer(context.ARRAY_BUFFER, buffer);
    context.vertexAttribPointer(0, 2, context.FLOAT, false, 0, 0);
  }

  /** Marks (in the stencil's low bit) where an outline's light reaches: each ring a fan from its first corner, inverting, so overlaps read even-odd. */
  function markRings(rings: ReadonlyArray<readonly number[]>, uniforms: Where): void {
    fan ??= context.createBuffer();
    context.bindBuffer(context.ARRAY_BUFFER, fan);
    context.clear(context.STENCIL_BUFFER_BIT);
    context.enable(context.STENCIL_TEST);
    context.stencilFunc(context.ALWAYS, 1, 0xff);
    context.stencilOp(context.KEEP, context.KEEP, context.INVERT);
    context.stencilMask(0x01);
    context.colorMask(false, false, false, false);
    context.uniform4f(uniforms.uBox, 0, 0, 1, 1);
    context.uniform1f(uniforms.uMask, 1);
    for (const ring of rings) {
      const n = Math.floor(ring.length / 2);
      if (n < 3) continue;
      context.bufferData(context.ARRAY_BUFFER, new Float32Array(ring.slice(0, n * 2)), context.DYNAMIC_DRAW);
      context.vertexAttribPointer(0, 2, context.FLOAT, false, 0, 0);
      context.drawArrays(context.TRIANGLE_FAN, 0, n);
    }
    context.uniform1f(uniforms.uMask, 0);
    context.stencilMask(0xff);
    context.colorMask(true, true, true, true);
    context.stencilFunc(context.EQUAL, 1, 0x01);
    context.stencilOp(context.KEEP, context.KEEP, context.KEEP);
    context.bindBuffer(context.ARRAY_BUFFER, buffer);
    context.vertexAttribPointer(0, 2, context.FLOAT, false, 0, 0);
  }

  return {
    paint(paint: AreaLightsPaint): HTMLCanvasElement | null {
      if (disposed || lost || broken || context.isContextLost()) return null;
      if (!program && !build()) {
        broken = true;
        return null;
      }
      const uniforms = where!;
      const width = Math.max(1, Math.min(LIGHTS_MAX_SIDE, Math.round(paint.width)));
      const height = Math.max(1, Math.min(LIGHTS_MAX_SIDE, Math.round(paint.height)));
      if (surface.width !== width) surface.width = width;
      if (surface.height !== height) surface.height = height;
      context.viewport(0, 0, width, height);
      context.clearColor(0, 0, 0, 0);
      context.clear(context.COLOR_BUFFER_BIT);
      context.useProgram(program);
      context.enable(context.BLEND);
      context.blendFunc(context.ONE, context.ONE_MINUS_SRC_ALPHA);
      quad();
      context.uniform4f(uniforms.uArea, paint.area.x, paint.area.y, paint.area.width, paint.area.height);
      for (const light of paint.lights) {
        if (light.rings !== undefined && light.rings.length > 0) markRings(light.rings, uniforms);
        else if (light.reach !== undefined && light.reach.length >= 6) markReach(light, light.reach, uniforms);
        else context.disable(context.STENCIL_TEST);
        const n = Math.min(MAX_CORNERS, light.outline.length / 2);
        let x0 = light.x, y0 = light.y, x1 = light.x, y1 = light.y;
        if (n > 0) {
          x0 = Infinity; y0 = Infinity; x1 = -Infinity; y1 = -Infinity;
          for (let i = 0; i < n; i++) {
            corners[i * 2] = light.outline[i * 2]!;
            corners[i * 2 + 1] = light.outline[i * 2 + 1]!;
            x0 = Math.min(x0, corners[i * 2]!);
            x1 = Math.max(x1, corners[i * 2]!);
            y0 = Math.min(y0, corners[i * 2 + 1]!);
            y1 = Math.max(y1, corners[i * 2 + 1]!);
          }
          context.uniform2fv(uniforms.uCorner, corners);
        }
        context.uniform4f(uniforms.uBox, x0 - light.dim, y0 - light.dim, x1 - x0 + 2 * light.dim, y1 - y0 + 2 * light.dim);
        context.uniform4f(uniforms.uLight, light.x, light.y, light.bright, light.dim);
        context.uniform4f(uniforms.uTint, light.tint[0], light.tint[1], light.tint[2], light.intensity);
        context.uniform4f(uniforms.uBeam, light.facing, light.angle, light.inner, light.rim);
        context.uniform2f(uniforms.uKind, light.darkness ? 1 : 0, n);
        context.drawArrays(context.TRIANGLE_STRIP, 0, 4);
      }
      context.disable(context.STENCIL_TEST);
      return surface;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      surface.removeEventListener('webglcontextlost', onLost);
      surface.removeEventListener('webglcontextrestored', onRestored);
      context.getExtension('WEBGL_lose_context')?.loseContext();
      surface.width = 1;
      surface.height = 1;
    },
  };
}
