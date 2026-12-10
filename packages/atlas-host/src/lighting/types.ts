/**
 * What the player visibility reader hands out, as Atlas's extension API names it (`@atlas-vtt/api-types`, which
 * Tabletop does not have): the same shapes, so Connect passes them on as its API's.
 */
import type { ConeRegionAnswer } from './coneRegions';

export type Disposer = () => void;

/** How the player window shows a token: seen, outlined only (sensed), or not at all. */
export type Perception = 'seen' | 'sensed' | 'unseen';

export type PlayerVisibility =
  /** Lighting hides nothing: dynamic lighting off, or the scene unlit. */
  | { readonly status: 'unlit' }
  /** Not worked out for the scene the store holds yet: show players nothing. */
  | { readonly status: 'pending' }
  | {
    readonly status: 'ready';
    /** By lighting only: a token the GM hid can read 'seen' here, so apply `hidden` and fog yourself. */
    readonly tokens: Readonly<Record<string, Perception>>;
    /** Where the player window shows the map, cell by cell (1 = shown), from the map's top-left corner, row by row; a fresh copy. */
    readonly darkness: { readonly cellSize: number; readonly cols: number; readonly rows: number; readonly shown: Uint8Array };
    /** The window shows explored memory where no token sees. */
    readonly showsExplored: boolean;
    /**
     * Only when asked for (`withBelow`): what players are shown of the levels below through the openings of this level, as Atlas's
     * own levels below work it out. A level not listed shows nothing.
     */
    readonly below?: BelowVisibility;
    /**
     * Only when asked for (`withCones`): the areas of the view's sight that show the map, where some is cut to a vision cone (Atlas fades its
     * sides). Absent where no cone is in play; a point of view has none.
     */
    readonly cones?: ReadonlyArray<ConeRegionAnswer>;
  };

/** What players are shown of the levels below a view, through its openings. */
export interface BelowVisibility {
  /** Per level id: where its ground is shown, cell by cell as `darkness`: shown through an opening, in sight and light, and not under its fog. */
  readonly levels: Readonly<Record<string, { readonly cellSize: number; readonly cols: number; readonly rows: number; readonly shown: Uint8Array }>>;
  /** By token id: how the tokens of those levels are perceived (not listed: unseen). Fog, roofs and hidden tokens are in it. */
  readonly tokens: Readonly<Record<string, Perception>>;
}

export interface PlayerVisibilityOptions {
  /** The map's long side holds at most this many cells (16–1024, default 384). */
  maxCellsPerSide?: number;
  /** Only this token's sight (a point of view): the map is shown where it sees, and nowhere else. */
  onlyToken?: string;
  /** Also answer for the levels below the view through its openings (`below`); off unless asked, and never for `onlyToken`. */
  withBelow?: boolean;
  /** Also answer with the sight's areas where some is a vision cone (`cones`); off unless asked, and never for `onlyToken`. */
  withCones?: boolean;
}

export interface LightingApi {
  /** What the GM's player window shows of the view's lit scene. Never throws: anything not known is `pending`. */
  playerVisibility(viewId: string, options?: PlayerVisibilityOptions): PlayerVisibility;
  /** Called when what `playerVisibility` returns may have changed. */
  watch(viewId: string, listener: () => void): Disposer;
}
