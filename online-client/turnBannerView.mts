// online-client/turnBannerView.mts
/**
 * The players' turn banner on the join page, as Atlas's online player page draws it (`TurnBannerStage`, `TurnBannerDisplay`
 * and `renderTurnBanner` of Atlas 0.22, in the one place: the middle of the table): the table dims, a pill springs out of
 * a blur with the combatant's art, "Round N" (or "Turn") above the name, its border flashing in the token's ring colour,
 * and it swells away after four seconds; a fight's start or end is its sentence between two rules. One stands at a time;
 * several given together follow each other (a fight's start, then its first turn). The markup and class names are Atlas's,
 * so its stylesheet's copy (`atlas-turn-banner.css`) draws it. Text only, never markup: everything comes from the GM.
 * What to say and when is `view/turnBanner.ts`; the page hosts both the 2D map and the 3D board under the same banner.
 */
import { PageBannerWatch, turnBannerScaleFor, type BannerStep, type PageTurnBanner } from '../src/app/online/view/turnBanner';
import type { PlayerScene } from '../src/app/online/scene/sceneTypes';

/** How long a turn's or a fight's banner stands for the players: long enough to read from across a table (Atlas's `PLAYER_TURN_BANNER_MS`). */
export const BANNER_STAND_MS = 4000;
/** How long a fight's banner takes to dissolve (`atlas-fight-banner-out` in the stylesheet). */
const FIGHT_LEAVE_MS = 700;

/** The address of a banner portrait's art by its asset id, or null where it has not arrived. */
export type BannerPortraitSource = (assetId: string) => string | null;

export interface TurnBannerViewOptions {
  /** The banner's host: Atlas's `atlas-player-turn-banner` overlay, over the whole table. */
  host: HTMLElement;
  portrait: BannerPortraitSource;
}

const reducedMotion = (view: Window): boolean => typeof view.matchMedia === 'function' && view.matchMedia('(prefers-reduced-motion: reduce)').matches;

export class TurnBannerView {
  private current: HTMLElement | null = null;
  private standing: PageTurnBanner | null = null;
  private waiting: PageTurnBanner[] = [];
  private timer: number | null = null;
  private readonly watch = new PageBannerWatch();

  constructor(private readonly options: TurnBannerViewOptions) {
    options.host.classList.add('atlas-player-turn-banner');
    options.host.setAttribute('aria-live', 'polite');
    const view = this.window();
    this.scale();
    view.addEventListener('resize', () => this.scale());
  }

  /** The scene the table shows now (null: none, or a cutscene runs): names the turn where it moved on, as the watch says (`PageBannerWatch`). */
  update(scene: PlayerScene | null): void {
    this.apply(this.watch.next(scene));
  }

  /** Does what the watch says: shows banners, or ends the standing one (a fight's end outlives the fight on purpose). */
  apply(step: BannerStep | null): void {
    if (!step) return;
    if ('show' in step) this.show(step.show);
    else if (step.hide === 'all' || (this.current && this.standing?.kind !== 'fight-end')) this.hide();
  }

  /** Whether a banner stands now. */
  get showing(): boolean {
    return this.current !== null;
  }

  /** Whether the standing banner says the fight ended. */
  get showsFightEnd(): boolean {
    return this.standing?.kind === 'fight-end';
  }

  /** The banners given replace what stands at once and follow each other. */
  show(banners: readonly PageTurnBanner[]): void {
    this.removeNow();
    this.waiting = [...banners];
    this.showNext();
  }

  /** The standing banner leaves, and those waiting after it with it. */
  hide(): void {
    this.clearTimer();
    this.waiting = [];
    this.standing = null;
    const element = this.current;
    this.current = null;
    if (element) this.leave(element);
  }

  destroy(): void {
    this.removeNow();
  }

  private showNext(): void {
    const banner = this.waiting.shift();
    if (!banner) {
      this.hide();
      return;
    }
    this.clearTimer();
    this.current?.remove();
    const element = this.render(banner);
    this.current = element;
    this.standing = banner;
    this.enter(element);
    this.timer = this.window().setTimeout(() => this.showNext(), BANNER_STAND_MS);
  }

  /** Atlas's `renderTurnBanner`: the portrait, then the round or "Turn" above the name; a fight's sentence between two rules. */
  private render(banner: PageTurnBanner): HTMLElement {
    const doc = this.options.host.ownerDocument;
    const make = (tag: string, className: string, text?: string): HTMLElement => {
      const element = doc.createElement(tag);
      element.className = className;
      if (text !== undefined) element.textContent = text;
      return element;
    };
    const element = make('div', 'atlas-turn-banner');
    element.setAttribute('role', 'status');
    // Its border flashes in the combatant's colour
    if (banner.color) element.style.setProperty('--atlas-turn-banner-flash', banner.color);
    if (banner.kind) {
      element.classList.add('atlas-turn-banner--fight', `atlas-turn-banner--${banner.kind}`);
      const rule = (side: 'before' | 'after'): HTMLElement => {
        const span = make('span', `atlas-fight-banner__rule atlas-fight-banner__rule--${side}`);
        span.setAttribute('aria-hidden', 'true');
        return span;
      };
      element.append(rule('before'), make('span', 'atlas-fight-banner__title', banner.title ?? ''), rule('after'));
      this.options.host.append(element);
      return element;
    }
    const src = banner.portrait ? this.options.portrait(banner.portrait.image) : null;
    if (banner.portrait && src !== null) element.append(this.portrait(src, banner.portrait.showRing, banner.portrait.ringColor));
    else element.classList.add('atlas-turn-banner--text');
    const text = make('div', 'atlas-turn-banner__text');
    const eyebrow = make('span', 'atlas-turn-banner__eyebrow', banner.round === null ? 'Turn' : `Round ${banner.round}`);
    if (banner.round !== null) eyebrow.classList.add('atlas-turn-banner__eyebrow--round');
    text.append(eyebrow);
    if (banner.title !== null) text.append(make('span', 'atlas-turn-banner__title', banner.title));
    element.append(text);
    this.options.host.append(element);
    return element;
  }

  /** Atlas's `createTokenPortrait`: the art in a circle under the token ring, tinted in the ring's colour. */
  private portrait(src: string, showRing: boolean, ringColor: string | undefined): HTMLElement {
    const doc = this.options.host.ownerDocument;
    const portrait = doc.createElement('div');
    portrait.className = 'atlas-token-portrait atlas-turn-banner__portrait';
    if (!showRing) portrait.classList.add('atlas-token-portrait--unframed');
    const wrapper = doc.createElement('div');
    wrapper.className = 'atlas-token-image-wrapper';
    const img = doc.createElement('img');
    img.src = src;
    img.alt = '';
    img.draggable = false;
    img.decoding = 'async';
    wrapper.append(img);
    portrait.append(wrapper);
    if (showRing) {
      const ring = doc.createElement('div');
      ring.className = 'atlas-token-ring';
      if (ringColor) ring.style.setProperty('--atlas-token-ring-color', ringColor);
      portrait.append(ring);
    }
    return portrait;
  }

  /** A turn's banner springs out of a blur; a fight's moves by the stylesheet alone (its shade widens in, its words resolve). */
  private enter(element: HTMLElement): void {
    element.style.setProperty('--atlas-turn-banner-stand', `${BANNER_STAND_MS}ms`);
    if (element.classList.contains('atlas-turn-banner--fight') || typeof element.animate !== 'function') return;
    const still = reducedMotion(this.window());
    element.animate(
      still
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
          // No overshoot: a swell past its size read as the words shrinking once they had slid in
          { opacity: 0, transform: 'scale(0.5)', filter: 'blur(8px)' },
          { opacity: 1, transform: 'scale(1)', filter: 'blur(0)' },
        ],
      { duration: still ? 200 : 650, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
    );
  }

  /** A turn's banner swells as it fades away; a fight's dissolves by its stylesheet. */
  private leave(element: HTMLElement): void {
    element.classList.add('atlas-turn-banner--leaving');
    const view = this.window();
    if (element.classList.contains('atlas-turn-banner--fight') || typeof element.animate !== 'function') {
      view.setTimeout(() => element.remove(), FIGHT_LEAVE_MS);
      return;
    }
    const still = reducedMotion(view);
    const animation = element.animate(
      [{ opacity: 1 }, still ? { opacity: 0 } : { opacity: 0, transform: 'scale(1.1)', filter: 'blur(6px)' }],
      { duration: still ? 200 : 450, easing: 'ease-in', fill: 'forwards' },
    );
    const remove = (): void => element.remove();
    animation.finished.then(remove, remove);
  }

  /** The banner grows with a larger window, as Atlas's does on a table TV (`--atlas-player-turn-banner-scale`). */
  private scale(): void {
    const view = this.window();
    this.options.host.style.setProperty('--atlas-player-turn-banner-scale', String(turnBannerScaleFor(view.innerWidth, view.innerHeight)));
  }

  private removeNow(): void {
    this.clearTimer();
    this.current?.remove();
    this.current = null;
    this.standing = null;
    this.waiting = [];
  }

  private clearTimer(): void {
    if (this.timer !== null) this.window().clearTimeout(this.timer);
    this.timer = null;
  }

  private window(): Window {
    return this.options.host.ownerDocument.defaultView ?? window;
  }
}
