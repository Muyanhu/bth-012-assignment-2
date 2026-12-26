/**
 * Hazard module: resolves the outcome of a 1-6 die roll after the player steps on a hazard tile.
 */
export const DICE_SIDES = 6;
export const SAFE_ROLL_THRESHOLD = 3;
export const DANGER_DAMAGE = 3;

/**
 * A hazard attached to a location. The random source is injectable so dice rolls are testable.
 */
export default class Hazard {
  /**
   * @param {string} [name]
   * @param {string} [description]
   * @param {() => number} [random]
   */
  constructor(
    name = 'Hazard Zone',
    description = 'Stepping here triggers a 1-6 die roll: 3 or higher is safe; otherwise you lose 3 action points.',
    random = Math.random,
  ) {
    this.name = name;
    this.description = description;
    this.random = typeof random === 'function' ? random : Math.random;
  }

  /**
   * Roll one six-sided die and apply the result to the player.
   * A failed roll removes 3 action points, but action points never drop below zero.
   *
   * @param {{ actionPoints: number }} player
   * @returns {{ roll: number, safe: boolean, damage: number, actionPoints: number }}
   */
  applyDanger(player) {
    if (!player || typeof player.actionPoints !== 'number' || Number.isNaN(player.actionPoints)) {
      throw new TypeError('Hazard.applyDanger requires a player with a numeric actionPoints value.');
    }

    const roll = this.rollDice();
    if (roll >= SAFE_ROLL_THRESHOLD) {
      return { roll, safe: true, damage: 0, actionPoints: player.actionPoints };
    }

    const before = player.actionPoints;
    player.actionPoints = Math.max(0, before - DANGER_DAMAGE);
    return {
      roll,
      safe: false,
      damage: before - player.actionPoints,
      actionPoints: player.actionPoints,
    };
  }

  /**
   * Roll a value in the inclusive range 1..6.
   * @returns {number}
   */
  rollDice() {
    const rawValue = Number(this.random());
    const value = Number.isFinite(rawValue) ? rawValue : 0;
    const clamped = Math.min(1, Math.max(0, value));
    return Math.min(DICE_SIDES, Math.floor(clamped * DICE_SIDES) + 1);
  }
}
