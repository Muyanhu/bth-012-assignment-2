/**
 * World module: generates the 10×10 map, places the start, goal, walls, items, and hazards, and validates start-to-goal connectivity.
 */
import Location, { TILE_TYPES, TILE_DESCRIPTIONS } from './Location.js';
import Hazard from './Hazard.js';

export const WORLD_WIDTH = 10;
export const WORLD_HEIGHT = 10;
export const WALL_COUNT = 30;
export const ITEM_CHANCE = 0.3;
export const HAZARD_CHANCE = 0.25;
export const MIN_ITEM_COUNT = 8;
export const MIN_HAZARD_COUNT = 5;
export const REQUIRED_START_ITEM_COUNT = 2;
export const START_ZONE_SIZE = 3;
export const GOAL_MIN_AXIS_DISTANCE = 6;
export const MAX_GENERATION_ATTEMPTS = 1000;

const CARDINAL_OFFSETS = Object.freeze([
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
]);

const ALL_NEIGHBOR_OFFSETS = Object.freeze([
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
]);

/**
 * Generates and owns the fixed 10x10 world map.
 *
 * Map generation runs through the `generateMap()` generator. Each yielded value is one complete
 * candidate map. `generateValidMap()` consumes that iterator and keeps only candidates whose
 * start and goal are connected by a wall-free path, which means every rejected candidate is
 * regenerated as a whole.
 */
export default class World {
  /**
   * @param {{ random?: () => number, autoGenerate?: boolean, maxGenerationAttempts?: number }} [options]
   */
  constructor({
    random = Math.random,
    autoGenerate = true,
    maxGenerationAttempts = MAX_GENERATION_ATTEMPTS,
  } = {}) {
    this.width = WORLD_WIDTH;
    this.height = WORLD_HEIGHT;
    this.random = typeof random === 'function' ? random : Math.random;
    this.maxGenerationAttempts = maxGenerationAttempts;
    this.map = this.createEmptyMap();

    if (autoGenerate) {
      this.generateValidMap();
    }
  }

  /**
   * @returns {Location[][]} A fresh 10x10 grid of normal tiles.
   */
  createEmptyMap() {
    return Array.from({ length: this.height }, (_, y) => (
      Array.from({ length: this.width }, (_, x) => new Location(x, y, TILE_TYPES.NORMAL))
    ));
  }

  /**
   * Build an empty grid, then let the generator yield one complete candidate per iteration.
   * @returns {Generator<{ map: Location[][], attempt: number }, void, void>}
   */
  *generateMap() {
    let attempt = 0;
    for (;;) {
      attempt += 1;
      // Every iteration builds a completely new map, never mutating the previous candidate.
      yield { map: this.buildCandidateMap(), attempt };
    }
  }

  /**
   * Consume `generateMap()` until a candidate passes `validatePath()`.
   * @param {number} [maxAttempts]
   * @returns {{ map: Location[][], attempts: number }}
   */
  generateValidMap(maxAttempts = this.maxGenerationAttempts) {
    let attempts = 0;

    for (const candidate of this.generateMap()) {
      attempts = candidate.attempt;
      this.map = candidate.map;

      if (this.validatePath(candidate.map)) {
        return { map: this.map, attempts };
      }

      if (attempts >= maxAttempts) {
        break;
      }
    }

    throw new Error(`Unable to generate a connected map after ${maxAttempts} attempts.`);
  }

  /**
   * Build one complete candidate map that satisfies wall, item and hazard count rules.
   * Connectivity is intentionally not checked here; `generateValidMap()` handles that.
   *
   * @returns {Location[][]}
   */
  buildCandidateMap() {
    const map = this.createEmptyMap();
    const allLocations = map.flat();

    // 1. Pick the start first, uniformly from the bottom-left 3x3 zone.
    const start = this.pickStartLocation(map);
    this.setTileType(start, TILE_TYPES.START);

    // 2. Reserve exactly two cardinal neighbours of the start as item tiles.
    const requiredItemLocations = this.shuffle(this.getNeighbors(start.x, start.y, map, false))
      .slice(0, REQUIRED_START_ITEM_COUNT);
    if (requiredItemLocations.length < REQUIRED_START_ITEM_COUNT) {
      throw new Error('Unable to place two item tiles next to the start.');
    }
    requiredItemLocations.forEach((location) => this.setTileType(location, TILE_TYPES.ITEM_TILE));

    // 3. Pick a goal outside the start's 6x6 range, then exclude it from wall placement.
    const reserved = new Set([start, ...requiredItemLocations]);
    const goalCandidates = allLocations.filter((location) => (
      !reserved.has(location) && this.isGoalFarEnough(start, location)
    ));
    if (goalCandidates.length === 0) {
      throw new Error('Unable to find a goal location outside the start range.');
    }
    const goal = this.pickRandom(goalCandidates);
    this.setTileType(goal, TILE_TYPES.GOAL);

    // 4. Exactly 30 walls, selected only from the remaining ordinary cells.
    const wallLocations = this.shuffle(
      allLocations.filter((location) => !reserved.has(location) && location !== goal),
    ).slice(0, WALL_COUNT);
    wallLocations.forEach((location) => this.setTileType(location, TILE_TYPES.WALL));

    // 5. Roll the 66 remaining cells: item first, then hazard, otherwise normal.
    const remaining = allLocations.filter((location) => location.tileType === TILE_TYPES.NORMAL);
    this.classifyRemainingTiles(remaining);

    // 6. Guarantee the minimum counts. A candidate is still rebuilt as a whole when its path fails.
    this.ensureItemMinimum(remaining);
    this.ensureHazardMinimum(remaining);

    return map;
  }

  /**
   * The bottom-left 3x3 zone. With y growing downward this is x in [0, 2], y in [7, 9].
   * @param {Location[][]} [map]
   * @returns {Location[]}
   */
  getStartZone(map = this.map) {
    const zone = [];
    for (let y = this.height - START_ZONE_SIZE; y < this.height; y += 1) {
      for (let x = 0; x < START_ZONE_SIZE; x += 1) {
        zone.push(this.getLocationFrom(map, x, y));
      }
    }
    return zone;
  }

  /**
   * Pick the start uniformly from the fixed 9-cell zone.
   * @param {Location[][]} [map]
   * @returns {Location}
   */
  pickStartLocation(map = this.map) {
    return this.pickRandom(this.getStartZone(map));
  }

  /**
   * A goal is far enough when no 6x6 block can contain both it and the start.
   * That is equivalent to having an axis gap of at least six cells.
   * @param {Location} start
   * @param {Location} location
   * @returns {boolean}
   */
  isGoalFarEnough(start, location) {
    return Math.abs(location.x - start.x) >= GOAL_MIN_AXIS_DISTANCE
      || Math.abs(location.y - start.y) >= GOAL_MIN_AXIS_DISTANCE;
  }

  /**
   * Item roll first. Only cells that fail the item roll may roll for a hazard.
   * Keep at least `MIN_HAZARD_COUNT` cells out of the random item pool so the hazard
   * minimum can always be satisfied afterwards.
   *
   * @param {Location[]} cells
   */
  classifyRemainingTiles(cells) {
    const randomItemCap = Math.max(0, cells.length - MIN_HAZARD_COUNT);
    let randomItemCount = 0;

    for (const location of cells) {
      const itemRoll = this.random();
      if (randomItemCount < randomItemCap && itemRoll < ITEM_CHANCE) {
        randomItemCount += 1;
        this.setTileType(location, TILE_TYPES.ITEM_TILE);
        continue;
      }

      if (this.random() < HAZARD_CHANCE) {
        this.setTileType(location, TILE_TYPES.HAZARD);
      } else {
        this.setTileType(location, TILE_TYPES.NORMAL);
      }
    }
  }

  /**
   * Promote cells until there are at least `MIN_ITEM_COUNT` item tiles.
   * Normal cells are preferred; hazard cells are promoted only if normal cells run out.
   * @param {Location[]} cells
   */
  ensureItemMinimum(cells) {
    const currentItems = REQUIRED_START_ITEM_COUNT
      + cells.filter((location) => location.tileType === TILE_TYPES.ITEM_TILE).length;
    const shortfall = MIN_ITEM_COUNT - currentItems;
    if (shortfall <= 0) {
      return;
    }

    const normalCells = this.shuffle(cells.filter((location) => location.tileType === TILE_TYPES.NORMAL));
    const hazardCells = this.shuffle(cells.filter((location) => location.tileType === TILE_TYPES.HAZARD));
    const promotionPool = [...normalCells, ...hazardCells];

    promotionPool.slice(0, shortfall).forEach((location) => {
      this.setTileType(location, TILE_TYPES.ITEM_TILE);
    });
  }

  /**
   * Promote normal cells until there are at least `MIN_HAZARD_COUNT` hazard tiles.
   * @param {Location[]} cells
   */
  ensureHazardMinimum(cells) {
    const currentHazards = cells.filter((location) => location.tileType === TILE_TYPES.HAZARD).length;
    const shortfall = MIN_HAZARD_COUNT - currentHazards;
    if (shortfall <= 0) {
      return;
    }

    const normalCells = this.shuffle(cells.filter((location) => location.tileType === TILE_TYPES.NORMAL));
    if (normalCells.length < shortfall) {
      throw new Error('Unable to satisfy the minimum hazard count.');
    }

    normalCells.slice(0, shortfall).forEach((location) => {
      this.setTileType(location, TILE_TYPES.HAZARD);
    });
  }

  /**
   * Replace a location's contents with a tile type. Used only while building a candidate map.
   * @param {Location} location
   * @param {string} tileType
   */
  setTileType(location, tileType) {
    location.tileType = tileType;
    location.description = TILE_DESCRIPTIONS[tileType];
    location.items = [];
    location.hazards = [];

    if (tileType === TILE_TYPES.HAZARD) {
      location.hazards.push(new Hazard('Hazard Zone', TILE_DESCRIPTIONS[tileType], this.random));
    }
  }

  /**
   * Check whether start and goal are connected by a four-directional walkable path.
   * Walls block the search; diagonals are not allowed.
   *
   * @param {Location[][]} [map]
   * @returns {boolean}
   */
  validatePath(map = this.map) {
    if (!Array.isArray(map) || map.length === 0) {
      return false;
    }

    const locations = map.flat().filter(Boolean);
    const start = locations.find((location) => location.tileType === TILE_TYPES.START);
    const goal = locations.find((location) => location.tileType === TILE_TYPES.GOAL);
    if (!start || !goal) {
      return false;
    }

    const queue = [start];
    const visited = new Set([`${start.x},${start.y}`]);

    for (let head = 0; head < queue.length; head += 1) {
      const current = queue[head];
      if (current.x === goal.x && current.y === goal.y) {
        return true;
      }

      for (const neighbor of this.getNeighbors(current.x, current.y, map, false)) {
        if (neighbor.tileType === TILE_TYPES.WALL) {
          continue;
        }
        const key = `${neighbor.x},${neighbor.y}`;
        if (visited.has(key)) {
          continue;
        }
        visited.add(key);
        if (neighbor.x === goal.x && neighbor.y === goal.y) {
          return true;
        }
        queue.push(neighbor);
      }
    }

    return false;
  }

  /**
   * Return walkable and wall neighbours (all in-bounds neighbours; walls included).
   * @param {number} x
   * @param {number} y
   * @param {Location[][]} [map]
   * @param {boolean} [includeDiagonals]
   * @returns {Location[]}
   */
  getNeighbors(x, y, map = this.map, includeDiagonals = false) {
    const offsets = includeDiagonals ? ALL_NEIGHBOR_OFFSETS : CARDINAL_OFFSETS;
    return offsets
      .map(([dx, dy]) => this.getLocationFrom(map, x + dx, y + dy))
      .filter(Boolean);
  }

  /**
   * @param {number} x
   * @param {number} y
   * @returns {Location | null}
   */
  getLocation(x, y) {
    return this.getLocationFrom(this.map, x, y);
  }

  /**
   * Grid coordinate lookup for a supplied map.
   * @param {Location[][]} map
   * @param {number} x
   * @param {number} y
   * @returns {Location | null}
   */
  getLocationFrom(map, x, y) {
    if (!Array.isArray(map) || !Number.isInteger(x) || !Number.isInteger(y)) {
      return null;
    }
    if (y < 0 || y >= this.height || x < 0 || x >= this.width) {
      return null;
    }
    return map[y]?.[x] ?? null;
  }

  /**
   * @returns {Location | null}
   */
  get startLocation() {
    return this.map.flat().find((location) => location.tileType === TILE_TYPES.START) ?? null;
  }

  /**
   * @returns {Location | null}
   */
  get goalLocation() {
    return this.map.flat().find((location) => location.tileType === TILE_TYPES.GOAL) ?? null;
  }

  /**
   * Count tiles of one type. Uses reduce + filter on purpose (functional array helpers).
   * @param {string} tileType
   * @param {Location[][]} [map]
   * @returns {number}
   */
  countTileType(tileType, map = this.map) {
    return map.reduce((total, row) => (
      total + row.filter((location) => location.tileType === tileType).length
    ), 0);
  }

  /**
   * @param {Array} items
   * @returns {Array} The same array after an in-place Fisher-Yates shuffle.
   */
  shuffle(items) {
    for (let index = items.length - 1; index > 0; index -= 1) {
      const swapIndex = this.randomIndex(index + 1);
      [items[index], items[swapIndex]] = [items[swapIndex], items[index]];
    }
    return items;
  }

  /**
   * @param {number} length
   * @returns {number} An integer in [0, length - 1].
   */
  randomIndex(length) {
    if (length <= 1) {
      return 0;
    }
    const rawValue = Number(this.random());
    const value = Number.isFinite(rawValue) ? rawValue : 0;
    const clamped = Math.min(1, Math.max(0, value));
    return Math.min(length - 1, Math.floor(clamped * length));
  }

  /**
   * @param {Array} items
   * @returns {*} A random element.
   */
  pickRandom(items) {
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error('Cannot pick a random element from an empty list.');
    }
    return items[this.randomIndex(items.length)];
  }
}
