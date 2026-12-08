/**
 * The players' turn banner (Atlas 0.22 `turnBanner.ts`, `fightWatch.ts`, `PlayerTurnBanner.ts`): what it says and when, worked
 * out from the list players receive, and the GM's Turn banner switch on the wire (`bannerOff`, as Atlas Online sends it).
 */
import { describe, expect, it } from 'vitest';
import type { Character } from '@atlas-vtt/api-types';
import { PageBannerWatch, turnBannerScaleFor, type BannerStep, type PageTurnBanner } from '../../../src/app/online/view/turnBanner';
import { pickPlayerViewRules, samePlayerViewRules, type PlayerViewRules } from '../../../src/app/online/scene/playerViewRules';
import { projectInitiative } from '../../../src/app/online/scene/projectPanels';
import type { PlayerInitiative, PlayerInitiativeEntry, PlayerScene } from '../../../src/app/online/scene/sceneTypes';
import { isPlayerSceneBody } from '../../../src/app/online/scene/sceneValidation';
import { createDefaultInitiativeState, playerScene, playerToken } from './sceneFixtures';

const entry = (tokenId: string, name: string | null, isActive = false, patch: Partial<PlayerInitiativeEntry> = {}): PlayerInitiativeEntry =>
  ({ id: `e-${tokenId}`, tokenId, initiative: 0, name, hp: null, isActive, ...patch });
const tokens = { ana: playerToken({ image: 'art-ana', ring: '#3366ff' }), orc: playerToken({ image: 'art-orc', ring: null, side: 'opponents' }) };
const sceneOf = (initiative: PlayerInitiative | null, sceneId = 's1'): PlayerScene => ({ ...playerScene({ tokens }), sceneId, initiative });
const fight = (turn: string, round = 1, extra: Partial<PlayerInitiative> = {}): PlayerInitiative => ({
  round, active: true, entries: [entry('ana', 'Ana', turn === 'ana'), entry('orc', 'Orc', turn === 'orc')], ...extra,
});
const shown = (step: BannerStep | null): PageTurnBanner[] => (step && 'show' in step ? [...step.show] : []);
const titles = (step: BannerStep | null): Array<string | null> => shown(step).map((banner) => banner.title);

/** A watch that has looked at `first` already, so what comes next is a change. */
function watching(first: PlayerInitiative): PageBannerWatch {
  const watch = new PageBannerWatch();
  watch.next(sceneOf(first));
  return watch;
}

describe('the turn banner says when the turn moves on', () => {
  it('names the combatant, with its art and ring colour, and the round where one begins', () => {
    const watch = watching(fight('ana'));
    const [banner] = shown(watch.next(sceneOf(fight('orc'))));
    // Nothing was seen before the first look's turn... it was: the same round, so only the name
    expect(banner).toMatchObject({ title: 'Orc', round: null, portrait: { image: 'art-orc', showRing: false } });
    const [round] = shown(watch.next(sceneOf(fight('ana', 2))));
    expect(round).toMatchObject({ title: 'Ana', round: 2, portrait: { image: 'art-ana', showRing: true, ringColor: '#3366ff' }, color: '#3366ff' });
  });

  it('says nothing on the first look at a scene, on the same turn again, or when no fight runs', () => {
    const watch = new PageBannerWatch();
    expect(watch.next(sceneOf(fight('ana')))).toBeNull();
    expect(watch.next(sceneOf(fight('ana')))).toBeNull();
    expect(watch.next(sceneOf(fight('ana', 1, { entries: [entry('ana', 'Ana', true)] })))).toBeNull();
  });

  it('starts afresh in another scene: its fight was running before anyone watched', () => {
    const watch = watching(fight('ana'));
    expect(watch.next(sceneOf(fight('orc'), 's2'))).toBeNull();
    expect(titles(watch.next(sceneOf(fight('ana'), 's2')))).toEqual(['Ana']);
  });

  it('starts afresh when the list was gone: a tracker shown again names no old turn', () => {
    const watch = watching(fight('ana'));
    expect(watch.next(sceneOf(null))).toEqual({ hide: 'turn' });
    expect(watch.next(sceneOf(fight('orc')))).toBeNull();
  });

  it('does not announce a hidden turn holder (no entry holds the turn) and names the round once the list is back', () => {
    const watch = watching(fight('ana'));
    expect(watch.next(sceneOf(fight('nobody')))).toBeNull();
    // The seen turn was none, so the next one names the round, as Atlas's does
    expect(shown(watch.next(sceneOf(fight('ana'))))[0]).toMatchObject({ title: 'Ana', round: 1 });
  });

  it('names no one the list shows no name for, and a combatant without a token by its own art', () => {
    const watch = watching(fight('ana'));
    const nameless = fight('orc', 1, { entries: [entry('ana', null), entry('orc', null, true)] });
    expect(shown(watch.next(sceneOf(nameless)))[0]).toMatchObject({ title: null, round: null });
    const imp = entry('', 'Imp', true, { id: 'e-imp', side: 'opponents', image: 'art-imp' });
    const withImp = fight('x', 1, { entries: [entry('ana', 'Ana'), imp] });
    expect(shown(watch.next(sceneOf(withImp)))[0]).toMatchObject({ title: 'Imp', portrait: { image: 'art-imp', showRing: true } });
  });

  it('a token waiting beside the map has the turn too: it is listed, its art is not at hand', () => {
    const watch = watching(fight('ana'));
    const beside = fight('wolf', 1, { entries: [entry('ana', 'Ana'), entry('wolf', 'Wolf', true)] });
    expect(shown(watch.next(sceneOf(beside)))[0]).toMatchObject({ title: 'Wolf', portrait: null });
  });

  it('by sides names the sides acting, as the list does', () => {
    const sides = (active: string[]): PlayerInitiative => ({
      round: 1, active: true, entries: [entry('ana', 'Ana'), entry('orc', 'Orc')], sides: { first: 'players' },
      sideList: [{ id: 'players', name: 'Players', ...(active.includes('players') && { turn: true as const }) }, { id: 'opponents', name: 'Opponents', ...(active.includes('opponents') && { turn: true as const }) }],
    });
    const watch = watching(sides(['players']));
    expect(shown(watch.next(sceneOf(sides(['opponents']))))[0]).toMatchObject({ title: 'Opponents', portrait: null, round: null });
    expect(titles(watch.next(sceneOf(sides(['players', 'opponents']))))).toEqual(['Players and Opponents']);
  });
});

describe('a fight starting and ending', () => {
  it('a start says so and then names the first turn; the end says so alone and the turn banner leaves', () => {
    const idle: PlayerInitiative = { round: 0, active: false, entries: [entry('ana', 'Ana'), entry('orc', 'Orc')] };
    const watch = watching(idle);
    const started = shown(watch.next(sceneOf(fight('ana'))));
    expect(started.map((banner) => [banner.kind ?? 'turn', banner.title])).toEqual([['fight-start', 'Combat has started'], ['turn', 'Ana']]);
    expect(started[1]?.round).toBe(1);
    const ended = shown(watch.next(sceneOf(idle)));
    expect(ended.map((banner) => [banner.kind, banner.title])).toEqual([['fight-end', 'Combat has ended']]);
    expect(watch.next(sceneOf(idle))).toEqual({ hide: 'turn' });
  });

  it('a fight already running at the first look is not announced as started', () => {
    expect(new PageBannerWatch().next(sceneOf(fight('ana')))).toBeNull();
  });
});

describe('the GM switched the Turn banner off', () => {
  it('names no turn, starts or ends no fight, but still follows them', () => {
    const idle: PlayerInitiative = { round: 0, active: false, entries: [entry('ana', 'Ana')], bannerOff: true };
    const watch = watching({ ...fight('ana'), bannerOff: true });
    expect(watch.next(sceneOf({ ...fight('orc'), bannerOff: true }))).toBeNull();
    expect(watch.next(sceneOf(idle))).toEqual({ hide: 'turn' });
    expect(watch.next(sceneOf({ ...fight('ana'), bannerOff: true }))).toBeNull();
    // Switched on in the middle of a fight: the turn after names itself, an old one is not told late
    expect(watch.next(sceneOf(fight('ana')))).toBeNull();
    expect(titles(watch.next(sceneOf(fight('orc'))))).toEqual(['Orc']);
  });
});

describe('the Turn banner switch on the wire', () => {
  const token = (id: string) => ({ id, kind: 'character', x: 0, y: 0, imagePath: `art/${id}.png` }) as unknown as Character;
  const state = (extra: object = {}) => ({
    initiative: { ...createDefaultInitiativeState(), isActive: true, round: 1, entries: [{ id: 'e-a', tokenId: 'a', name: 'a', initiative: 1, initiativeModifier: 0, imagePath: '', isActive: true, isNPC: false, order: 0 }], ...extra },
    initiativeTrackerOpen: true, objects: { tokens: { a: token('a') } },
  }) as never;
  const base: PlayerViewRules = { showGrid: true, showTokenNameplates: true, showWidgets: true, showInitiative: true };

  it('is sent only when the switch is off', () => {
    expect(projectInitiative(state(), new Set(['a']), pickPlayerViewRules({ ...base, turnBanner: false }))?.bannerOff).toBe(true);
    expect(projectInitiative(state(), new Set(['a']), pickPlayerViewRules({ ...base, turnBanner: true }))).not.toHaveProperty('bannerOff');
    expect(projectInitiative(state(), new Set(['a']), pickPlayerViewRules(base))).not.toHaveProperty('bannerOff');
  });

  it('is a rule the GM\'s changes of it reach players by', () => {
    expect(samePlayerViewRules(pickPlayerViewRules({ ...base, turnBanner: false }), pickPlayerViewRules({ ...base, turnBanner: true }))).toBe(false);
    expect(samePlayerViewRules(pickPlayerViewRules({ ...base, turnBanner: true }), pickPlayerViewRules(base))).toBe(true);
    expect(pickPlayerViewRules({ ...base, turnBanner: false }).turnBanner).toBe(false);
  });

  it('is accepted by the page only as `true`', () => {
    const body = (bannerOff: unknown) => ({
      sceneId: 's', map: { asset: null, width: 10, height: 10, cellSize: 70 }, grid: null, widgets: [], tokens: {}, texts: {},
      initiative: { round: 1, active: true, entries: [], bannerOff },
      measurement: { mode: 'metric', unitType: 'feet', unitDistance: 5, diagonalRule: 'equidistant', rangeBands: [], snapToGrid: true },
    });
    expect(isPlayerSceneBody(body(true))).toBe(true);
    expect(isPlayerSceneBody(body(undefined))).toBe(true);
    expect(isPlayerSceneBody(body(false))).toBe(false);
    expect(isPlayerSceneBody(body('yes'))).toBe(false);
  });
});

describe('the banner\'s size', () => {
  it('is its own on a phone and grows with a larger window, as Atlas draws it on a table TV', () => {
    expect(turnBannerScaleFor(390, 844)).toBe(1);
    expect(turnBannerScaleFor(1920, 1080)).toBe(2);
    expect(turnBannerScaleFor(1080, 1920)).toBe(2);
    expect(turnBannerScaleFor(Number.NaN, 100)).toBe(1);
  });
});
