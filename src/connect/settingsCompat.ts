// Atlas's settings service speaks two dialects. Up to 0.21 each setting has its own getter and setter (`getDiceVolume`,
// `setDragDistance`, `isToolbarAutoHide`...); from 0.22 on there are `get(name)` and `set(name, change)` over one list of
// preferences (services/preferences). Connect asks in the old words (Tabletop has the same file), so a service is wrapped
// once: whatever dialect it lacks is answered from the one it has. Pure over the service it is given; a member the service
// has itself is always the service's own.

type Service = Record<string, unknown>;
type Member = (...args: unknown[]) => unknown;

/** The old getter and setter of a preference, by its 0.22 name. `get` of a preference with no old reader is absent. */
interface Row { get: string; set?: string }
const ROWS: Record<string, Row> = {
  toolbar: { get: 'getToolbarLayout', set: 'setToolbarLayout' },
  laserPointer: { get: 'getLaserPointerSettings', set: 'setLaserPointerSettings' },
  dragDistance: { get: 'getDragDistance', set: 'setDragDistance' },
  toolbarAutoHide: { get: 'isToolbarAutoHide', set: 'setToolbarAutoHide' },
  diceVolume: { get: 'getDiceVolume', set: 'setDiceVolume' },
  diceDisplay: { get: 'getDiceDisplay', set: 'setDiceDisplay' },
  diceLook: { get: 'getDiceLook', set: 'setDiceLook' },
  initiativeTurnOptions: { get: 'initiativeTurnOptions', set: 'setInitiativeTurnOptions' },
  initiativeLayout: { get: 'initiativeLayout', set: 'setInitiativeLayout' },
  initiativeCompact: { get: 'showsCompactInitiative', set: 'setCompactInitiative' },
  gmFogOpacity: { get: 'getGmFogOpacity', set: 'setGmFogOpacity' },
  localPlayerView: { get: 'getLocalPlayerViewSettings', set: 'setLocalPlayerViewSettings' },
  detectGridOnNewScenes: { get: 'detectsGridOnNewScenes', set: 'setDetectGridOnNewScenes' },
  fogEdge: { get: 'getFogEdge', set: 'setFogEdge' },
  gmScreenKeys: { get: 'getGmScreenKeys', set: 'setGmScreenKeys' },
  dungeonGenerator: { get: 'getDungeonGenerator', set: 'setDungeonGenerator' },
  sound: { get: 'getSoundSettings', set: 'setSoundSettings' },
  soundRoots: { get: 'getSoundRoots', set: 'setSoundRoots' },
  tableTv: { get: 'getTableTvSettings', set: 'setTableTvSettings' },
  tableTvDevice: { get: 'getTableTvDevice', set: 'setTableTvDevice' },
  animateMaps: { get: 'getAnimateMaps', set: 'setAnimateMaps' },
  selectionBar: { get: 'isSelectionBarShown', set: 'setSelectionBarShown' },
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** What the service of Atlas 0.22 and later answers to the old names: each from `get` and `set` of its preference. */
function oldOverNew(raw: Service): Record<string, Member> {
  const out: Record<string, Member> = {};
  const get = (raw.get as Member).bind(raw);
  const set = (raw.set as Member).bind(raw);
  for (const [name, row] of Object.entries(ROWS)) {
    out[row.get] = () => get(name);
    if (row.set) out[row.set] = (change: unknown) => set(name, change);
  }
  out.isExperimentalOn = (id) => (get('experimental') as Record<string, unknown> | undefined)?.[String(id)] === true;
  out.setExperimental = (id, on) => set('experimental', { [String(id)]: on === true });
  return out;
}

/** What the service of Atlas 0.21 and before answers to `get` and `set`: each preference from its own getter and setter. */
function newOverOld(raw: Service): Record<string, Member> {
  const call = (member: string | undefined, ...args: unknown[]): unknown => (member && typeof raw[member] === 'function' ? (raw[member] as Member).apply(raw, args) : undefined);
  const get = (name: string): unknown => {
    if (name === 'experimental') {
      const all = call('getAllSettings');
      const switches = isRecord(all) && isRecord(all.experimental) ? all.experimental : {};
      return Object.fromEntries(Object.entries(switches).filter(([, on]) => on === true));
    }
    if (name === 'onboarding') {
      const all = call('getAllSettings');
      // No tours on a service that cannot say: as if the GM were done with them.
      return isRecord(all) && isRecord(all.onboarding) ? all.onboarding : { enabled: false, completed: {}, tokenImported: true };
    }
    if (name === 'hotkeys') return {};
    return call(ROWS[name]?.get);
  };
  const set = (name: string, change: unknown): void => {
    if (name === 'experimental') {
      if (isRecord(change)) for (const [id, on] of Object.entries(change)) call('setExperimental', id, on === true);
      return;
    }
    call(ROWS[name]?.set, change);
  };
  return { get: (name) => get(String(name)), set: (name, change) => set(String(name), change) };
}

/** The service with both dialects: its own members as they are, the other dialect's names answered from them. */
export function withSettingsCompat<T extends object>(service: T): T {
  const raw = service as Service;
  const hasNew = typeof raw.get === 'function' && typeof raw.set === 'function';
  const extra = hasNew ? oldOverNew(raw) : newOverOld(raw);
  return new Proxy(service, {
    get(target, key) {
      if (typeof key === 'string' && !(key in target) && Object.prototype.hasOwnProperty.call(extra, key)) return extra[key];
      const member = Reflect.get(target, key) as unknown;
      return typeof member === 'function' ? (member as Member).bind(target) : member;
    },
    has(target, key) {
      return key in target || (typeof key === 'string' && Object.prototype.hasOwnProperty.call(extra, key));
    },
  });
}
