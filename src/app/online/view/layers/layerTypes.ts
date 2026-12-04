/** What every layer of the player view gets for one frame. Shared with the web page. */
import type { DecodedImage } from '../../assets/AssetLoader';
import type { PlayerScene, ScenePoint } from '../../scene/sceneTypes';
import type { WorldRect } from '../camera';
import type { ViewSurface } from '../ViewSurface';

/**
 * The loaded image for an asset id, or null while it is missing. Looked up at draw time,
 * never kept: images are released when they leave the scene.
 */
export type ImageLookup = (id: string | null) => DecodedImage | null;

/** The bytes of a model (a mini's GLB) for an asset id, or null while they are missing. Looked up at draw time, never kept. */
export type ModelLookup = (id: string | null) => ArrayBuffer | null;

/** What this player's own token moves change in the tokens layer; only their view has it. */
export interface TokenOverlay {
  /** The tokens this player controls: drawn with a highlight ring. */
  controlled: ReadonlySet<string>;
  /** Where tokens being dragged, or waiting for the GM's answer, are drawn instead of their scene position. */
  positions: ReadonlyMap<string, ScenePoint>;
  /** The token being dragged: it follows the pointer, where every other move glides. */
  held?: string | null;
  /** The token the player selected with a click: its UI grows to a constant size on screen and shows its numbers. */
  selected?: string | null;
  /** The token under the pointer: its bar numbers show. */
  hovered?: string | null;
}

export const NO_TOKEN_OVERLAY: TokenOverlay = { controlled: new Set(), positions: new Map() };

export interface LayerFrame {
  scene: PlayerScene;
  images: ImageLookup;
  /** The minis' models; without it no mini is drawn. */
  models?: ModelLookup;
  /** The world area on screen, with a margin; layers skip what lies outside it. */
  visible: WorldRect;
  /** Screen (CSS) pixels per world unit. */
  zoom: number;
  /** World units per device pixel: the thinnest line that shows. */
  pixel: number;
  /** The map's area, or without a map size the scene's content; null for an empty scene. */
  bounds: WorldRect | null;
  overlay: TokenOverlay;
  /** Whether the page is in a dark theme, as Atlas reads Obsidian's (`theme-dark`); dark when unset. */
  dark?: boolean;
}

export interface PlayerLayer {
  draw(surface: ViewSurface, frame: LayerFrame): void;
  /** Frees what the layer caches (the fog image). */
  dispose?(): void;
  /** Whether the layer moves on its own (a token gliding): the view keeps drawing. */
  animating?(): boolean;
  /**
   * Milliseconds between the frames the layer needs while it moves: when it is the only thing that does (no camera glide, no token gliding,
   * no tool), the view draws no faster than this. Unset: every frame.
   */
  frameInterval?(): number;
}

/** Drawn over the scene (the player's tools); while one animates (a fading laser) the view keeps drawing. */
export interface OverlayLayer extends PlayerLayer {
  animating(): boolean;
}
