/**
 * Location module: defines tile types and descriptions plus a cell's coordinates, items, and hazards.
 */
/**
 * Tile type identifiers shared by the world, the game controller and the CSS classes.
 * The keys are stable English identifiers; the values double as `tile--<type>` class suffixes.
 */
export const TILE_TYPES = Object.freeze({
  WALL: 'wall',
  ITEM_TILE: 'itemTile',
  START: 'start',
  HAZARD: 'hazard',
  GOAL: 'goal',
  NORMAL: 'normal',
});

export const TILE_DESCRIPTIONS = Object.freeze({
  [TILE_TYPES.WALL]: 'Wall: impassable; blocks normal movement and paths.',
  [TILE_TYPES.ITEM_TILE]: 'Item tile: stepping here randomly yields a Medkit, Stride, Jump, or Lucky Clover.',
  [TILE_TYPES.START]: 'Start: the adventure begins here.',
  [TILE_TYPES.HAZARD]: 'Hazard tile: stepping here triggers a die roll; a result below 3 costs 3 action points.',
  [TILE_TYPES.GOAL]: 'Goal: arrive with at least 1 action point to win.',
  [TILE_TYPES.NORMAL]: 'Normal floor: free to walk on.',
});

export const TILE_TYPE_LIST = Object.freeze(Object.values(TILE_TYPES));

/**
 * One square of the 10x10 world.
 */
export default class Location {
  /**
   * @param {number} x Horizontal coordinate (0-9).
   * @param {number} y Vertical coordinate (0-9).
   * @param {string} tileType One of TILE_TYPES.
   * @param {{ items?: Array, hazards?: Array, description?: string }} [options]
   */
  constructor(x, y, tileType = TILE_TYPES.NORMAL, options = {}) {
    if (!Number.isInteger(x) || !Number.isInteger(y)) {
      throw new TypeError('Location coordinates must be integers.');
    }
    if (!TILE_TYPE_LIST.includes(tileType)) {
      throw new RangeError(`Unknown tile type: ${tileType}`);
    }

    const { items = [], hazards = [], description } = options;

    this.x = x;
    this.y = y;
    this.tileType = tileType;
    this.items = [...items];
    this.hazards = [...hazards];
    this.description = description ?? TILE_DESCRIPTIONS[tileType];
  }
}
