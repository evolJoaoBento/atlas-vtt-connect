/**
 * The join page's initiative row with a token waiting beside the map (Atlas 0.21.2), for a browser test (initiative.mjs): the real
 * `InitiativeView` with the page's stylesheets, and the turn notice from `view/turns`. The test plays the session's part: which tokens
 * the player controls and whose turn it is.
 */
import { InitiativeView } from '../../online-client/initiativeView.mts';
import { nextTurnOf, turnNotice, turnOf } from '../../src/app/online/view/turns';
import type { PlayerScene, PlayerToken } from '../../src/app/online/scene/sceneTypes';

const panel = document.getElementById('initiative-panel') as HTMLElement;
const notice = document.getElementById('turn-notice') as HTMLElement;
let controlled = new Set<string>();
const view = new InitiativeView({ panel, images: () => null, controlled: () => controlled });
const token = (side: 'players' | 'opponents'): PlayerToken => ({ x: 100, y: 100, size: 1, rotation: 0, layer: 0, image: null, ring: null, conditions: [], name: null, hp: null, stress: null, side } as unknown as PlayerToken);
const entry = (tokenId: string, name: string, isActive: boolean) => ({ id: `e-${tokenId}`, tokenId, initiative: 0, name, hp: null, isActive });

/** `turn` is the token that has the turn; `wolf` is no token of the scene: it waits beside the map. */
function show(mine: string[], turn: string): void {
  controlled = new Set(mine);
  const scene = {
    sceneId: 's1', map: { asset: null, width: 1400, height: 1000, cellSize: 70 }, tokens: { ana: token('players'), orc: token('opponents') }, fog: {},
    initiative: { round: 2, active: true, entries: ['ana', 'orc', 'wolf'].map((id) => entry(id, id, id === turn)) },
  } as unknown as PlayerScene;
  view.update(scene);
  notice.textContent = turnNotice(turnOf(scene, controlled), nextTurnOf(scene, controlled)) ?? '';
}

(window as unknown as { initiativeTest: unknown }).initiativeTest = { show, ready: true };
