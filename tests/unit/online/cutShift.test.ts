import { describe, expect, it } from 'vitest';
import { createCutShifter, shiftHolds, shiftRings } from '../../../src/app/online/view/layers/cutShift';

const area = (x: number, y = 0) => ({ id: 'a', start: { x, y }, end: { x: x + 100, y } });
const told = () => ({ a: [[0, 0, 40, 0, 40, 40]] });

describe('a moving aura\'s told cut', () => {
  it('shifts rings by the difference, x on even places and y on odd', () => {
    expect(shiftRings([[0, 0, 10, 0, 10, 10]], 5, -2)).toEqual([[5, -2, 15, -2, 15, 8]]);
  });

  it('holds while the shift is within the area\'s radius', () => {
    expect(shiftHolds({ x: 60, y: 80 }, area(0))).toBe(true);
    expect(shiftHolds({ x: 60, y: 81 }, area(0))).toBe(false);
  });

  it('draws the cut as told while the aura stays where it was', () => {
    const shifter = createCutShifter();
    const cuts = told();
    expect(shifter.resolve([area(0)], cuts)).toBe(cuts);
    expect(shifter.resolve([area(0)], cuts)).toBe(cuts);
  });

  it('moves the cut with the aura until a new cut comes, then uses that one as it is', () => {
    const shifter = createCutShifter();
    shifter.resolve([area(0)], told());
    expect(shifter.resolve([area(30, 10)], told())?.a).toEqual([[30, 10, 70, 10, 70, 50]]);
    const next = { a: [[500, 500, 540, 500, 540, 540]] };
    expect(shifter.resolve([area(30, 10)], next)).toBe(next);
    expect(shifter.resolve([area(30, 10)], { a: [[500, 500, 540, 500, 540, 540]] })?.a).toEqual([[500, 500, 540, 500, 540, 540]]);
  });

  it('keeps the shift when the same cut is told again', () => {
    const shifter = createCutShifter();
    shifter.resolve([area(0)], told());
    shifter.resolve([area(30)], told());
    expect(shifter.resolve([area(30)], told())?.a).toEqual([[30, 0, 70, 0, 70, 40]]);
  });

  it('draws the area whole (no cut) when the shift passes its radius', () => {
    const shifter = createCutShifter();
    shifter.resolve([area(0)], told());
    expect(shifter.resolve([area(150)], told())).toEqual({});
  });

  it('leaves the cuts of areas it does not know, and forgets a gone area', () => {
    const shifter = createCutShifter();
    const cuts = { ...told(), b: [[1, 1, 2, 1, 2, 2]] };
    shifter.resolve([area(0)], cuts);
    expect(shifter.resolve([area(20)], cuts)?.b).toBe(cuts.b);
    shifter.resolve([], cuts);
    expect(shifter.resolve([area(20)], cuts)).toBe(cuts);
  });

  it('passes no cuts through', () => {
    expect(createCutShifter().resolve([area(0)], null)).toBeNull();
  });
});
