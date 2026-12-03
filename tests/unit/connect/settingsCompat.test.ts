import { describe, expect, it } from 'vitest';
import { withSettingsCompat } from '../../../src/connect/settingsCompat';

/** Atlas 0.22's service: one `get` and `set` over named preferences. */
function service022() {
  const stored: Record<string, unknown> = { localPlayerView: { showGrid: true }, dragDistance: 'combat', diceLook: { colour: 'red', font: 'plain' }, experimental: { dynamicLighting: true } };
  return {
    stored,
    get: (name: string) => stored[name],
    set(name: string, change: unknown) {
      stored[name] = name === 'experimental' ? { ...(stored[name] as object), ...(change as object) } : change;
    },
    onChange: () => () => undefined,
  };
}

describe('withSettingsCompat', () => {
  it('answers the old names of a 0.22 service from get and set', () => {
    const atlas = service022();
    const settings = withSettingsCompat(atlas) as unknown as Record<string, (...args: unknown[]) => unknown>;
    expect(settings.getLocalPlayerViewSettings!()).toEqual({ showGrid: true });
    expect(settings.getDragDistance!()).toBe('combat');
    expect(settings.getDiceLook!()).toEqual({ colour: 'red', font: 'plain' });
    expect(settings.isExperimentalOn!('dynamicLighting')).toBe(true);
    expect(settings.isExperimentalOn!('other')).toBe(false);
    settings.setDragDistance!('never');
    settings.setExperimental!('other', true);
    expect(atlas.stored.dragDistance).toBe('never');
    expect(settings.isExperimentalOn!('other')).toBe(true);
  });

  it('answers get and set of a 0.21 service from its own getters and setters', () => {
    const calls: string[] = [];
    const old = {
      getDragDistance: () => 'always',
      setDragDistance: (choice: string) => calls.push(`drag:${choice}`),
      getAllSettings: () => ({ experimental: { statblocks: true, off: false }, onboarding: { enabled: true } }),
      setExperimental: (id: string, on: boolean) => calls.push(`exp:${id}:${on}`),
    };
    const settings = withSettingsCompat(old) as unknown as { get(name: string): unknown; set(name: string, change: unknown): void };
    expect(settings.get('dragDistance')).toBe('always');
    expect(settings.get('experimental')).toEqual({ statblocks: true });
    expect(settings.get('onboarding')).toEqual({ enabled: true });
    expect(settings.get('nothingAtlasKnows')).toBeUndefined();
    settings.set('dragDistance', 'combat');
    settings.set('experimental', { statblocks: false });
    expect(calls).toEqual(['drag:combat', 'exp:statblocks:false']);
  });

  it('keeps the service own members, bound to the service', () => {
    class Own { n = 4; getDragDistance() { return this.n; } get() { return 'own'; } set() { return undefined; } }
    const settings = withSettingsCompat(new Own()) as unknown as { getDragDistance(): number; get(): string };
    expect(settings.getDragDistance()).toBe(4);
    expect(settings.get()).toBe('own');
  });
});
