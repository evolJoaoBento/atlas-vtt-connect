/**
 * Atlas's weather drawn by its own shaders (the GLSL of every kind is copied from Atlas, `packages/atlas-shared`) into a WebGL canvas of
 * its own, which the weather layer then lays on the 2D canvas under the fog. One quad covers the canvas; its fragment shader works out
 * the particles and banks of the kind from the uniforms alone, at the place in the map's cells, as Atlas's mesh over the map does.
 * Browser only: tests fake the painter (`WeatherPainter`). Shared with the web page.
 */
import {
  CLOUDS_GLSL, EMBERS_GLSL, MIST_GLSL, NOISE_GLSL, RAIN_GLSL, SAND_GLSL, SNOW_GLSL, WEATHER_GLSL, type WeatherKind,
} from '../../../../packages/atlas-shared/src/index';

/** Each kind's look: a GLSL function `vec4 weather(vec2 p, float px)` of the place in cells and the cells a screen pixel covers. */
const LOOKS: Readonly<Record<WeatherKind, string>> = {
  snow: SNOW_GLSL, rain: RAIN_GLSL, embers: EMBERS_GLSL, sand: SAND_GLSL, clouds: CLOUDS_GLSL, mist: MIST_GLSL,
};

/** How much of its look the weather draws, by quality (Atlas's `WeatherDetail`): 2 at high, 1 at balanced, 0 at saver. */
export type WeatherDetail = 0 | 1 | 2;

/** One picture of the weather: the world area it covers, the size it is drawn at, and what the shader reads (Atlas's `WeatherUniforms`). */
export interface WeatherPaint {
  kind: WeatherKind;
  /** The world area the canvas covers, in world pixels. */
  area: { x: number; y: number; width: number; height: number };
  /** The canvas's size in pixels. */
  width: number;
  height: number;
  /** World pixels to a cell. */
  cell: number;
  wind: readonly [number, number];
  speed: number;
  density: number;
  detail: WeatherDetail;
  /** The four drifts (`uDriftA`, `uDriftB`) and what each moves at (`uFlowA`, `uFlowB`), eight numbers each. */
  drifts: Float32Array;
  flows: readonly number[];
  /** Seconds of motion, wrapped. */
  time: number;
}

export interface WeatherPainter {
  /** Draws `paint`; the canvas it was drawn on, or null when nothing can be drawn (no WebGL, a lost context, a shader that did not build). */
  paint(paint: WeatherPaint): HTMLCanvasElement | null;
  dispose(): void;
}

// The vertex shader places the quad's corners over the area: `vPlace` is the place in world pixels, interpolated across it.
const VERTEX = `#version 300 es
in vec2 aClip;
out vec2 vPlace;
uniform vec4 uArea;
void main() {
  gl_Position = vec4(aClip, 0.0, 1.0);
  vPlace = uArea.xy + vec2(aClip.x * 0.5 + 0.5, 0.5 - aClip.y * 0.5) * uArea.zw;
}`;

/** Atlas's fragment shader of a kind (its `weatherShader.ts`), the same body: every pattern is laid out in cells of the map (`vPlace / uCell`). */
function fragment(kind: WeatherKind): string {
  return `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vPlace;
out vec4 finalColor;

uniform float uCell;
uniform vec4 uDriftA;
uniform vec4 uDriftB;
uniform vec4 uFlowA;
uniform vec4 uFlowB;
uniform float uTime;
uniform vec2 uWind;
uniform float uSpeed;
uniform float uDensity;
uniform float uDetail;
uniform vec2 uSeed;
${NOISE_GLSL}
${WEATHER_GLSL}
${LOOKS[kind]}
void main() {
  vec2 p = vPlace / uCell;
  float px = max(length(fwidth(p)) * 0.7071, 1e-6);
  finalColor = weather(p, px);
}`;
}

/** The uniforms of a program, by name. */
const UNIFORMS = ['uArea', 'uCell', 'uDriftA', 'uDriftB', 'uFlowA', 'uFlowB', 'uTime', 'uWind', 'uSpeed', 'uDensity', 'uDetail', 'uSeed'] as const;

interface Built {
  kind: WeatherKind;
  program: WebGLProgram;
  where: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
}

/** The longest side the weather canvas is made at: the most a canvas may be on many a phone. */
export const WEATHER_MAX_SIDE = 4096;

/**
 * A painter on a canvas made by `makeCanvas`, or null where WebGL 2 is not there (Atlas draws no weather without WebGL either).
 * `onRestore` is told when a lost context came back, so the view can draw again.
 */
export function createWeatherPainter(makeCanvas: () => HTMLCanvasElement, onRestore: () => void = () => undefined): WeatherPainter | null {
  let canvas: HTMLCanvasElement | null;
  let gl: WebGL2RenderingContext | null;
  try {
    canvas = makeCanvas();
    // Kept after it is shown: the layer lays the picture on again while nothing moves.
    gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true });
  } catch {
    return null;
  }
  if (!gl || !canvas) return null;
  const context = gl;
  const surface = canvas;
  let built: Built | null = null;
  let broken = false;
  let lost = false;
  let buffer: WebGLBuffer | null = null;
  let disposed = false;

  const onLost = (event: Event): void => {
    event.preventDefault();
    lost = true;
    built = null;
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
    console.error('[Atlas online] a weather shader did not compile', context.getShaderInfoLog(shader));
    context.deleteShader(shader);
    return null;
  }

  function build(kind: WeatherKind): Built | null {
    const vertex = compile(context.VERTEX_SHADER, VERTEX);
    const fragmentShader = compile(context.FRAGMENT_SHADER, fragment(kind));
    const program = context.createProgram();
    if (!vertex || !fragmentShader || !program) return null;
    context.attachShader(program, vertex);
    context.attachShader(program, fragmentShader);
    context.bindAttribLocation(program, 0, 'aClip');
    context.linkProgram(program);
    context.deleteShader(vertex);
    context.deleteShader(fragmentShader);
    if (!context.getProgramParameter(program, context.LINK_STATUS)) {
      console.error('[Atlas online] a weather program did not link', context.getProgramInfoLog(program));
      context.deleteProgram(program);
      return null;
    }
    const where = Object.fromEntries(UNIFORMS.map((name) => [name, context.getUniformLocation(program, name)])) as Built['where'];
    return { kind, program, where };
  }

  function quad(): void {
    if (buffer) return;
    buffer = context.createBuffer();
    context.bindBuffer(context.ARRAY_BUFFER, buffer);
    context.bufferData(context.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), context.STATIC_DRAW);
    context.enableVertexAttribArray(0);
    context.vertexAttribPointer(0, 2, context.FLOAT, false, 0, 0);
  }

  return {
    paint(paint: WeatherPaint): HTMLCanvasElement | null {
      if (disposed || lost || broken || context.isContextLost()) return null;
      if (built?.kind !== paint.kind) {
        if (built) context.deleteProgram(built.program);
        built = build(paint.kind);
        if (!built) {
          // A kind that does not build is not tried again every frame.
          broken = true;
          return null;
        }
      }
      const width = Math.max(1, Math.min(WEATHER_MAX_SIDE, Math.round(paint.width)));
      const height = Math.max(1, Math.min(WEATHER_MAX_SIDE, Math.round(paint.height)));
      // Setting a canvas's size clears it and drops its buffer, so only a change of size does.
      if (surface.width !== width) surface.width = width;
      if (surface.height !== height) surface.height = height;
      const { where } = built;
      context.viewport(0, 0, width, height);
      context.disable(context.BLEND);
      context.clearColor(0, 0, 0, 0);
      context.clear(context.COLOR_BUFFER_BIT);
      context.useProgram(built.program);
      quad();
      const { area, drifts, flows } = paint;
      context.uniform4f(where.uArea, area.x, area.y, area.width, area.height);
      context.uniform1f(where.uCell, paint.cell);
      context.uniform4fv(where.uDriftA, drifts.subarray(0, 4));
      context.uniform4fv(where.uDriftB, drifts.subarray(4, 8));
      context.uniform4f(where.uFlowA, flows[0] ?? 0, flows[1] ?? 0, flows[2] ?? 0, flows[3] ?? 0);
      context.uniform4f(where.uFlowB, flows[4] ?? 0, flows[5] ?? 0, flows[6] ?? 0, flows[7] ?? 0);
      context.uniform1f(where.uTime, paint.time);
      context.uniform2f(where.uWind, paint.wind[0], paint.wind[1]);
      context.uniform1f(where.uSpeed, paint.speed);
      context.uniform1f(where.uDensity, paint.density);
      context.uniform1f(where.uDetail, paint.detail);
      context.uniform2f(where.uSeed, 17, 43);
      context.drawArrays(context.TRIANGLE_STRIP, 0, 4);
      return surface;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      surface.removeEventListener('webglcontextlost', onLost);
      surface.removeEventListener('webglcontextrestored', onRestored);
      // Frees the GPU's memory now, not when the canvas is collected.
      context.getExtension('WEBGL_lose_context')?.loseContext();
      surface.width = 1;
      surface.height = 1;
    },
  };
}
