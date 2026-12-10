/**
 * The effects of kept areas (fire, frost, lightning, mist, radiance, shadow) drawn by Atlas's own shaders (the GLSL of every look is copied
 * from Atlas, `packages/atlas-shared`) into one WebGL canvas, which the areas layer then lays on the 2D canvas under the fog. One program draws
 * every look (the shader picks it by `uEffect`, as Atlas's does); each piece of an area (what its walls leave of it) is a quad over its
 * distance field, and the fragment shader fades and discards by that field, so nothing lies past the area's outline. Browser only: tests
 * fake the painter (`EffectsPainter`). Shared with the web page.
 */
import {
  EFFECT_GLSL, FIRE_GLSL, FROST_GLSL, LIGHTNING_GLSL, MIST_EFFECT_GLSL, NOISE_GLSL, RADIANCE_GLSL, SHADOW_GLSL, type LiquidField,
} from '../../../../packages/atlas-shared/src/index';

/** How much of its look an effect draws (Atlas's `EffectDetail`): 2 at high, 1 at balanced, 0 at saver. */
export type EffectDetail = 0 | 1 | 2;

/** The number the shader knows each look by (`uEffect`), as Atlas's `EFFECT_CODE`. */
export const EFFECT_CODE = { fire: 0, frost: 1, lightning: 2, mist: 3, radiance: 4, shadow: 5 } as const;

/** One piece of an area: its distance field (in the area's own frame, `EffectDraw.anchor` from the world) and how deep it is. */
export interface EffectPieceDraw {
  field: LiquidField;
  /** The piece's deepest point, cells from its outline. */
  depth: number;
}

/** One area's look: what every piece of it shares (Atlas's `EffectLookUniforms`). */
export interface EffectDraw {
  code: number;
  tint: readonly [number, number, number];
  cell: number;
  /** World pixels: where the area's own frame (its pieces' fields) lies. */
  anchor: { x: number; y: number };
  /** From a piece's own place to the area's origin, world pixels (`uShift`). */
  shift: readonly [number, number];
  /** The area's middle (xy, cells from its origin) and the way it is long (zw). */
  frame: readonly [number, number, number, number];
  spread: number;
  reach: number;
  /** The four drifts, eight numbers. */
  drifts: Float32Array;
  time: number;
  seed: readonly [number, number];
  detail: EffectDetail;
  still: boolean;
  /** The measure's opacity, 0 to 1 (Atlas's `uColor.a`: its fade with its measurement); 1 when it has none. */
  alpha?: number;
  pieces: readonly EffectPieceDraw[];
}

/** One picture of the effects: the world area it covers, the size it is drawn at, and every area in it. */
export interface EffectsPaint {
  area: { x: number; y: number; width: number; height: number };
  width: number;
  height: number;
  effects: readonly EffectDraw[];
}

export interface EffectsPainter {
  /** Draws `paint`; the canvas it was drawn on, or null when nothing can be drawn (no WebGL, a lost context, a shader that did not build). */
  paint(paint: EffectsPaint): HTMLCanvasElement | null;
  dispose(): void;
}

/** The longest side the canvas is made at: the most a canvas may be on many a phone. */
export const EFFECTS_MAX_SIDE = 4096;

// The vertex shader lays one quad over a piece's field: `vPlace` is the place in the piece's own frame, which `uAnchor` puts on the map.
const VERTEX = `#version 300 es
in vec2 aCorner;
out vec2 vPlace;
uniform vec4 uArea;
uniform vec4 uFieldRect;
uniform vec2 uAnchor;
void main() {
  vPlace = uFieldRect.xy + aCorner * uFieldRect.zw;
  vec2 world = vPlace + uAnchor;
  vec2 unit = (world - uArea.xy) / uArea.zw;
  gl_Position = vec4(unit.x * 2.0 - 1.0, 1.0 - unit.y * 2.0, 0.0, 1.0);
}`;

/** Atlas's fragment shader of an area's effect (its `effectShader.ts`), the same body; only PIXI's own `uColor` (the mesh's tint and alpha) is left out, its alpha being 1 here. */
const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vPlace;
out vec4 finalColor;

uniform sampler2D uField;
uniform vec4 uFieldRect;
uniform vec4 uFieldCode;
uniform float uDepth;
uniform float uCell;
uniform float uEffect;
uniform vec3 uTint;
uniform vec2 uShift;
uniform vec4 uFrame;
uniform float uSpread;
uniform float uReach;
uniform vec4 uDriftA;
uniform vec4 uDriftB;
uniform float uTime;
uniform vec2 uSeed;
uniform float uDetail;
uniform float uStill;
// Atlas's PIXI uColor.a: the measure's alpha, which fades the area with its measurement.
uniform float uAlpha;
${NOISE_GLSL}
${EFFECT_GLSL}
${FIRE_GLSL}
${FROST_GLSL}
${LIGHTNING_GLSL}
${MIST_EFFECT_GLSL}
${RADIANCE_GLSL}
${SHADOW_GLSL}
/** The outline's distance in cells at this pixel, positive inside. */
float edgeDistance() {
  vec2 uv = (vPlace - uFieldRect.xy) / uFieldRect.zw;
  vec4 code = textureLod(uField, uv, 0.0);
  float near = code.r * (uFieldCode.x + uFieldCode.y) - uFieldCode.x;
  float far = code.g * uFieldCode.z;
  return mix(near, max(near, far), smoothstep(0.9, 0.99, code.r));
}

void main() {
  // Cells from the area's origin: its patterns hold on to it, so they go where it goes.
  vec2 p = (vPlace + uShift) / uCell;
  float px = max(length(fwidth(p)) * 0.7071, 1e-5);
  float d = edgeDistance();
  float feather = smoothstep(0.0, max(0.06, px * 1.5), d);
  if (feather <= 0.0) discard;
  vec4 colour = uEffect < 0.5 ? fire(p, d, px)
    : uEffect < 1.5 ? frost(p, d, px)
    : uEffect < 2.5 ? lightning(p, d, px)
    : uEffect < 3.5 ? mist(p, d, px)
    : uEffect < 4.5 ? radiance(p, d, px)
    : shadow(p, d, px);
  finalColor = colour * (feather * uAlpha);
}`;

const UNIFORMS = [
  'uArea', 'uAnchor', 'uField', 'uFieldRect', 'uFieldCode', 'uDepth', 'uCell', 'uEffect', 'uTint', 'uShift', 'uFrame', 'uSpread', 'uReach',
  'uDriftA', 'uDriftB', 'uTime', 'uSeed', 'uDetail', 'uStill', 'uAlpha',
] as const;
type Where = Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;

/**
 * A painter on a canvas made by `makeCanvas`, or null where WebGL 2 is not there (Atlas draws no effect without WebGL either: the area keeps
 * its colour). `onRestore` is told when a lost context came back, so the view can draw again.
 */
export function createEffectsPainter(makeCanvas: () => HTMLCanvasElement, onRestore: () => void = () => undefined): EffectsPainter | null {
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
  let program: WebGLProgram | null = null;
  let where: Where | null = null;
  let buffer: WebGLBuffer | null = null;
  let broken = false;
  let lost = false;
  let disposed = false;
  /** A piece's field as a texture, kept while it is drawn. */
  let textures = new Map<LiquidField, WebGLTexture>();

  const onLost = (event: Event): void => {
    event.preventDefault();
    lost = true;
    program = null;
    where = null;
    buffer = null;
    textures = new Map();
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
    console.error('[Atlas online] an effect shader did not compile', context.getShaderInfoLog(shader));
    context.deleteShader(shader);
    return null;
  }

  function build(): boolean {
    const vertex = compile(context.VERTEX_SHADER, VERTEX);
    const fragment = compile(context.FRAGMENT_SHADER, FRAGMENT);
    const made = context.createProgram();
    if (!vertex || !fragment || !made) return false;
    context.attachShader(made, vertex);
    context.attachShader(made, fragment);
    context.bindAttribLocation(made, 0, 'aCorner');
    context.linkProgram(made);
    context.deleteShader(vertex);
    context.deleteShader(fragment);
    if (!context.getProgramParameter(made, context.LINK_STATUS)) {
      console.error('[Atlas online] the effect program did not link', context.getProgramInfoLog(made));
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

  function textureOf(field: LiquidField): WebGLTexture | null {
    const known = textures.get(field);
    if (known) return known;
    const texture = context.createTexture();
    if (!texture) return null;
    context.bindTexture(context.TEXTURE_2D, texture);
    context.pixelStorei(context.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    context.texImage2D(context.TEXTURE_2D, 0, context.RGBA8, field.width, field.height, 0, context.RGBA, context.UNSIGNED_BYTE, field.texels);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.LINEAR);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE);
    textures.set(field, texture);
    return texture;
  }

  return {
    paint(paint: EffectsPaint): HTMLCanvasElement | null {
      if (disposed || lost || broken || context.isContextLost()) return null;
      if (!program && !build()) {
        // A program that does not build is not tried again every frame.
        broken = true;
        return null;
      }
      const uniforms = where!;
      const width = Math.max(1, Math.min(EFFECTS_MAX_SIDE, Math.round(paint.width)));
      const height = Math.max(1, Math.min(EFFECTS_MAX_SIDE, Math.round(paint.height)));
      // Setting a canvas's size clears it and drops its buffer, so only a change of size does.
      if (surface.width !== width) surface.width = width;
      if (surface.height !== height) surface.height = height;
      context.viewport(0, 0, width, height);
      context.clearColor(0, 0, 0, 0);
      context.clear(context.COLOR_BUFFER_BIT);
      context.useProgram(program);
      // Premultiplied colour that may exceed its alpha (a glow), laid over the map with normal blending, as Atlas does.
      context.enable(context.BLEND);
      context.blendFunc(context.ONE, context.ONE_MINUS_SRC_ALPHA);
      quad();
      context.uniform1i(uniforms.uField, 0);
      context.activeTexture(context.TEXTURE0);
      context.uniform4f(uniforms.uArea, paint.area.x, paint.area.y, paint.area.width, paint.area.height);
      const used = new Set<LiquidField>();
      for (const effect of paint.effects) {
        context.uniform2f(uniforms.uAnchor, effect.anchor.x, effect.anchor.y);
        context.uniform1f(uniforms.uCell, effect.cell);
        context.uniform1f(uniforms.uEffect, effect.code);
        context.uniform3f(uniforms.uTint, effect.tint[0], effect.tint[1], effect.tint[2]);
        context.uniform2f(uniforms.uShift, effect.shift[0], effect.shift[1]);
        context.uniform4f(uniforms.uFrame, effect.frame[0], effect.frame[1], effect.frame[2], effect.frame[3]);
        context.uniform1f(uniforms.uSpread, effect.spread);
        context.uniform1f(uniforms.uReach, effect.reach);
        context.uniform4fv(uniforms.uDriftA, effect.drifts.subarray(0, 4));
        context.uniform4fv(uniforms.uDriftB, effect.drifts.subarray(4, 8));
        context.uniform1f(uniforms.uTime, effect.time);
        context.uniform2f(uniforms.uSeed, effect.seed[0], effect.seed[1]);
        context.uniform1f(uniforms.uDetail, effect.detail);
        context.uniform1f(uniforms.uStill, effect.still ? 1 : 0);
        context.uniform1f(uniforms.uAlpha, effect.alpha ?? 1);
        for (const { field, depth } of effect.pieces) {
          const texture = textureOf(field);
          if (!texture) continue;
          used.add(field);
          context.bindTexture(context.TEXTURE_2D, texture);
          // Atlas's `Point` is untyped in the shared copy.
          const origin = field.origin as { x: number; y: number };
          context.uniform4f(uniforms.uFieldRect, origin.x, origin.y, field.width * field.texel, field.height * field.texel);
          context.uniform4f(uniforms.uFieldCode, field.outside, field.near, field.far, 0);
          context.uniform1f(uniforms.uDepth, depth);
          context.drawArrays(context.TRIANGLE_STRIP, 0, 4);
        }
      }
      // A field that was not drawn (its area is gone, or built again) frees its texture now.
      for (const [field, texture] of textures) {
        if (used.has(field)) continue;
        context.deleteTexture(texture);
        textures.delete(field);
      }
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
