/**
 * The scene's weather in the board extras, as Atlas's own reader (`readSceneWeather`) reads it: sent with the board where players are shown
 * the scene, its numbers in range, none for anything that is no weather, absent for a scene without, checked on the wire, and on the first part only.
 */
import { describe, expect, it } from 'vitest';
import { boardParts } from '../../../src/app/online/scene/BoardSender';
import { BOARD_PART_LIMITS, type BoardExtras } from '../../../src/app/online/scene/boardTypes';
import { isBoardExtras } from '../../../src/app/online/scene/boardValidation';
import { mergeBoardExtras } from '../../../src/app/online/scene/cutsceneExtrasInbox';
import { projectBoard, weatherOf } from '../../../src/app/online/scene/projectBoard';

const all = { shows: () => true };
const assets = { idFor: (path: string | null | undefined) => (path ? `id:${path}` : null) };
const scene = (weather?: unknown) => ({ objects: { walls: {}, lights: {}, tokens: {} }, lighting: { enabled: false, ambient: 1 }, ...(weather === undefined ? {} : { weather }) }) as never;
const send = (weather?: unknown, shows: typeof all | null = all): BoardExtras => projectBoard(scene(weather), 's1', shows, {}, null, assets);

describe('the weather of a scene on the board', () => {
  it('is sent as Atlas reads it: the kind, the wind and how much, nothing else of the saved value', () => {
    const sent = send({ kind: 'rain', direction: 270, speed: 0.8, density: 0.25, secret: 'x', extra: { a: 1 } });
    expect(sent.weather).toEqual({ kind: 'rain', direction: 270, speed: 0.8, density: 0.25 });
    expect(isBoardExtras(sent)).toBe(true);
  });

  it('brings numbers into range and gives a missing one the start\'s, as Atlas does', () => {
    expect(weatherOf({ kind: 'snow', direction: -90, speed: 4, density: -2 })).toEqual({ kind: 'snow', direction: 270, speed: 1, density: 0 });
    expect(weatherOf({ kind: 'sand', direction: 725 })).toEqual({ kind: 'sand', direction: 5, speed: 0.3, density: 0.5 });
    expect(weatherOf({ kind: 'mist', direction: 'north', speed: NaN, density: Infinity })).toEqual({ kind: 'mist', direction: 135, speed: 0.3, density: 0.5 });
  });

  it.each(['snow', 'rain', 'embers', 'sand', 'clouds', 'mist'])('%s is a kind Atlas knows', (kind) => {
    expect(send({ kind, direction: 0, speed: 0, density: 1 }).weather?.kind).toBe(kind);
  });

  it('is none for anything that is no weather: missing, null, not an object, a kind Atlas does not know', () => {
    for (const saved of [undefined, null, 'rain', 7, [], { direction: 1 }, { kind: 'hail' }, { kind: 3 }, { kind: 'Rain' }]) {
      const sent = send(saved);
      expect(sent).not.toHaveProperty('weather');
      expect(isBoardExtras(sent)).toBe(true);
    }
  });

  it('is not sent to players who are shown nothing (the curtain: no lighting to read)', () => {
    const sent = send({ kind: 'snow', direction: 0, speed: 0.1, density: 0.5 }, null);
    expect(sent).not.toHaveProperty('weather');
  });

  it('is checked on the wire: four fields, a short kind, numbers; absent is fine, a kind of a newer Connect passes (the page reads it as none)', () => {
    const base = send();
    const ok = { kind: 'rain', direction: 10, speed: 0.5, density: 0.5 };
    expect(isBoardExtras({ ...base, weather: ok })).toBe(true);
    expect(isBoardExtras({ ...base, weather: { ...ok, kind: 'hail' } })).toBe(true);
    for (const bad of [null, 'rain', [], {}, { ...ok, extra: 1 }, { ...ok, kind: '' }, { ...ok, kind: 'x'.repeat(21) }, { ...ok, kind: 4 }, { ...ok, direction: '1' }, { ...ok, speed: NaN }, { ...ok, density: Infinity }, { kind: 'rain', direction: 1, speed: 1 }]) {
      expect(isBoardExtras({ ...base, weather: bad })).toBe(false);
    }
  });

  it('rides the first part only, and the parts put together keep it', () => {
    const wall = (id: number) => ({ id: `w${id}`, type: 'solid' as const, p1: { x: id, y: 0 }, p2: { x: id + 1, y: 0 }, height: null, material: null });
    const extras: BoardExtras = { ...send({ kind: 'embers', direction: 0, speed: 0.2, density: 0.9 }), walls: Array.from({ length: BOARD_PART_LIMITS.walls + 10 }, (_, index) => wall(index)) };
    const parts = boardParts(extras);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts[0]!.weather).toEqual(extras.weather);
    expect(parts.slice(1).every((part) => !('weather' in part))).toBe(true);
    expect(parts.every((part) => isBoardExtras(part))).toBe(true);
    expect(mergeBoardExtras(parts[0]!, parts.slice(1)).weather).toEqual(extras.weather);
  });

  it('is bounded: a part with weather weighs a few dozen bytes more than one without', () => {
    expect(JSON.stringify(send({ kind: 'clouds', direction: 359.999999, speed: 0.123456789, density: 0.987654321 }).weather).length).toBeLessThan(120);
  });
});
