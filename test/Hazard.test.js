/**
 * Hazard unit tests: cover die-roll mapping, the safe threshold, action-point loss, and invalid input.
 */
import { describe, expect, it } from 'vitest';
import Hazard, {
  DANGER_DAMAGE,
  DICE_SIDES,
  SAFE_ROLL_THRESHOLD,
} from '../src/Hazard.js';

function createHazard(random) {
  return new Hazard('Test Hazard', 'Test description', random);
}

describe('Hazard', () => {
  it('exposes the rule constants and defaults', () => {
    const hazard = new Hazard();

    expect(DICE_SIDES).toBe(6);
    expect(SAFE_ROLL_THRESHOLD).toBe(3);
    expect(DANGER_DAMAGE).toBe(3);
    expect(hazard.name).toBe('Hazard Zone');
    expect(typeof hazard.description).toBe('string');
    expect(typeof hazard.rollDice()).toBe('number');
  });

  it.each([
    [0, 1],
    [0.166, 1],
    [0.167, 2],
    [0.34, 3],
    [0.5, 4],
    [0.66, 4],
    [0.833, 5],
    [0.999999, 6],
    [1, 6],
    [-1, 1],
    [5, 6],
    [Number.NaN, 1],
  ])('rollDice clamps random %s into die face %s', (randomValue, expectedRoll) => {
    expect(createHazard(() => randomValue).rollDice()).toBe(expectedRoll);
  });

  it('rolls a safe result at the threshold (roll >= 3)', () => {
    const hazard = createHazard(() => 0.34);
    const player = { actionPoints: 10 };

    const result = hazard.applyDanger(player);

    expect(result).toEqual({ roll: 3, safe: true, damage: 0, actionPoints: 10 });
    expect(player.actionPoints).toBe(10);
  });

  it('rolls a safe result above the threshold (roll 4)', () => {
    const hazard = createHazard(() => 0.5);
    const player = { actionPoints: 8 };

    const result = hazard.applyDanger(player);

    expect(result.roll).toBe(4);
    expect(result.safe).toBe(true);
    expect(player.actionPoints).toBe(8);
  });

  it('deducts 3 action points when the roll is below 3', () => {
    const hazard = createHazard(() => 0.2);
    const player = { actionPoints: 10 };

    const result = hazard.applyDanger(player);

    expect(result).toEqual({ roll: 2, safe: false, damage: 3, actionPoints: 7 });
    expect(player.actionPoints).toBe(7);
  });

  it('never lowers action points below zero and reports the actual damage', () => {
    const hazard = createHazard(() => 0);
    const player = { actionPoints: 2 };

    const result = hazard.applyDanger(player);

    expect(result).toEqual({ roll: 1, safe: false, damage: 2, actionPoints: 0 });
    expect(player.actionPoints).toBe(0);
  });

  it('rejects missing, non-numeric and NaN action points', () => {
    const hazard = createHazard(() => 0.2);

    expect(() => hazard.applyDanger()).toThrow(TypeError);
    expect(() => hazard.applyDanger({})).toThrow(TypeError);
    expect(() => hazard.applyDanger({ actionPoints: '10' })).toThrow(TypeError);
    expect(() => hazard.applyDanger({ actionPoints: Number.NaN })).toThrow(TypeError);
  });
});
