
import { describe, expect, it } from 'vitest';
import { DiceTray } from '../../../src/app/online/page/diceTray';
import { DICE_LIMITS } from '../../../src/app/online/tools/toolMessages';

const MAX_MODIFIER = 999;

describe('Universal dice tray', () => {
  it('writes the tray formula in ascending dice order', () => {
    const tray = new DiceTray();

    expect(tray.formula()).toBe('');

    tray.add(20);
    tray.add(6);
    tray.add(6);
    tray.step(3);

    expect(tray.formula()).toBe('2d6 + 1d20 + 3');
    expect(tray.roll()).toEqual({
      dice: { d6: 2, d20: 1 },
      modifier: 3
    });
  });

  it('preserves the maximum number of dice', () => {
    const tray = new DiceTray();

    for (let i = 0; i < 25; i++) tray.add(6);

    expect(tray.total()).toBe(DICE_LIMITS.dicePerRoll);
    expect(tray.canAdd(4)).toBe(false);
  });

  it('supports modifiers up to positive 999', () => {
    const tray = new DiceTray();

    tray.step(1000);

    expect(tray.modifier).toBe(MAX_MODIFIER);

    tray.step(1);

    expect(tray.modifier).toBe(MAX_MODIFIER);
  });

  it('supports modifiers down to negative 999', () => {
    const tray = new DiceTray();

    tray.step(-1000);

    expect(tray.modifier).toBe(-MAX_MODIFIER);

    tray.step(-1);

    expect(tray.modifier).toBe(-MAX_MODIFIER);
  });

  it('accepts direct modifier input', () => {
    const tray = new DiceTray();

    tray.setModifier(37);
    expect(tray.modifier).toBe(37);

    tray.setModifier(100);
    expect(tray.modifier).toBe(100);

    tray.setModifier(-150);
    expect(tray.modifier).toBe(-150);
  });

  it('clamps direct input to universal limits', () => {
    const tray = new DiceTray();

    tray.setModifier(5000);
    expect(tray.modifier).toBe(999);

    tray.setModifier(-5000);
    expect(tray.modifier).toBe(-999);
  });

  it('rejects non-finite modifiers', () => {
    const tray = new DiceTray();

    tray.setModifier(37);
    tray.setModifier(NaN);
    expect(tray.modifier).toBe(37);

    tray.setModifier(Infinity);
    expect(tray.modifier).toBe(37);
  });

  it('uses integer modifiers', () => {
    const tray = new DiceTray();

    tray.setModifier(37.9);
    expect(tray.modifier).toBe(37);

    tray.setModifier(-37.9);
    expect(tray.modifier).toBe(-37);
  });

  it('supports custom RPG skill rolls', () => {
    const tray = new DiceTray();

    tray.add(6);
    tray.add(6);

    // Intelligence 31 + skill 4 + bonus 2.
    tray.setModifier(31 + 4 + 2);

    expect(tray.formula()).toBe('2d6 + 37');

    expect(tray.roll()).toEqual({
      dice: { d6: 2 },
      modifier: 37
    });
  });

  it('supports high positive and negative roll formulas', () => {
    const tray = new DiceTray();

    tray.add(6);
    tray.add(6);

    tray.setModifier(999);
    expect(tray.formula()).toBe('2d6 + 999');
    expect(tray.roll()?.modifier).toBe(999);

    tray.setModifier(-999);
    expect(tray.formula()).toBe('2d6 - 999');
    expect(tray.roll()?.modifier).toBe(-999);
  });

  it('removes dice and clears dice and modifier', () => {
    const tray = new DiceTray();

    expect(tray.remove(8)).toBe(false);

    tray.add(8);
    expect(tray.remove(8)).toBe(true);

    tray.setModifier(100);

    expect(tray.roll()).toBeNull();
    expect(tray.isEmpty()).toBe(false);

    tray.clear();

    expect(tray.isEmpty()).toBe(true);
    expect(tray.modifier).toBe(0);
  });
});

describe('the side of a tray roll (advantage or disadvantage)', () => {
  it('applies to one d20 alone, and is the roll that carries it', () => {
    const tray = new DiceTray();

    expect(tray.canChooseSide()).toBe(false);

    tray.add(20);

    expect(tray.canChooseSide()).toBe(true);

    tray.chooseSide('disadvantage');

    expect(tray.side).toBe('disadvantage');

    tray.step(2);

    expect(tray.roll()).toEqual({
      dice: { d20: 1 },
      modifier: 2,
      advantage: 'disadvantage'
    });

    tray.chooseSide(null);

    expect(tray.roll()).toEqual({
      dice: { d20: 1 },
      modifier: 2
    });
  });

  it('drops advantage with other dice and restores it with a lone d20', () => {
    const tray = new DiceTray();

    tray.add(20);
    tray.chooseSide('advantage');
    tray.add(6);

    expect(tray.side).toBeNull();

    expect(tray.roll()).toEqual({
      dice: { d20: 1, d6: 1 },
      modifier: 0
    });

    tray.remove(6);

    expect(tray.side).toBe('advantage');

    tray.clear();
    tray.add(20);

    expect(tray.side).toBeNull();

    tray.add(20);
    tray.chooseSide('advantage');

    expect(tray.canChooseSide()).toBe(false);
    expect(tray.roll()?.advantage).toBeUndefined();
  });
});
