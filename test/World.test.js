/**
 * World unit tests: cover map generation, start and goal rules, minimum counts, connectivity, and generator retries.
 */
import { describe, expect, it, vi } from 'vitest';
import World, {
  WORLD_HEIGHT,
  WORLD_WIDTH,
  WALL_COUNT,
  MIN_ITEM_COUNT,
  MIN_HAZARD_COUNT,
  REQUIRED_START_ITEM_COUNT,
  START_ZONE_SIZE,
  GOAL_MIN_AXIS_DISTANCE,
  MAX_GENERATION_ATTEMPTS,
} from '../src/World.js';
import Location, { TILE_TYPES, TILE_DESCRIPTIONS } from '../src/Location.js';
import Hazard from '../src/Hazard.js';
import { seededRandom } from './helpers/domFixture.js';

/** Count a tile type without depending on the helper under test. */
function countByType(world, tileType, map = world.map) {
  return map.flat().filter((location) => location.tileType === tileType).length;
}

/** Start at (0,0), goal at (2,2), with a full wall column separating them. */
function makeDisconnectedMap(world) {
  const map = world.createEmptyMap();
  for (let y = 0; y < WORLD_HEIGHT; y += 1) {
    world.setTileType(map[y][1], TILE_TYPES.WALL);
  }
  world.setTileType(map[0][0], TILE_TYPES.START);
  world.setTileType(map[2][2], TILE_TYPES.GOAL);
  return map;
}

/** Start at (0,0), goal at (2,2), with no walls at all. */
function makeConnectedMap(world) {
  const map = world.createEmptyMap();
  world.setTileType(map[0][0], TILE_TYPES.START);
  world.setTileType(map[2][2], TILE_TYPES.GOAL);
  return map;
}

function assertMapInvariants(world) {
  const tiles = world.map.flat();
  expect(world.map).toHaveLength(WORLD_HEIGHT);
  world.map.forEach((row) => expect(row).toHaveLength(WORLD_WIDTH));
  expect(tiles).toHaveLength(WORLD_WIDTH * WORLD_HEIGHT);
  tiles.forEach((location) => expect(location).toBeInstanceOf(Location));

  expect(countByType(world, TILE_TYPES.WALL)).toBe(WALL_COUNT);
  expect(countByType(world, TILE_TYPES.ITEM_TILE)).toBeGreaterThanOrEqual(MIN_ITEM_COUNT);
  expect(countByType(world, TILE_TYPES.HAZARD)).toBeGreaterThanOrEqual(MIN_HAZARD_COUNT);
  expect(countByType(world, TILE_TYPES.START)).toBe(1);
  expect(countByType(world, TILE_TYPES.GOAL)).toBe(1);

  const start = world.startLocation;
  const goal = world.goalLocation;
  expect(start).not.toBeNull();
  expect(goal).not.toBeNull();
  expect(`${start.x},${start.y}`).not.toBe(`${goal.x},${goal.y}`);
  expect(start.x).toBeGreaterThanOrEqual(0);
  expect(start.x).toBeLessThan(START_ZONE_SIZE);
  expect(start.y).toBeGreaterThanOrEqual(WORLD_HEIGHT - START_ZONE_SIZE);
  expect(start.y).toBeLessThan(WORLD_HEIGHT);
  expect(world.isGoalFarEnough(start, goal)).toBe(true);
  expect(world.validatePath()).toBe(true);

  // At least the two required item tiles are non-wall cardinal neighbours of the start.
  // Random item rolls may add more item neighbours, so this is a lower bound, not an exact count.
  const itemNeighbours = world
    .getNeighbors(start.x, start.y, world.map, false)
    .filter((location) => location.tileType === TILE_TYPES.ITEM_TILE);
  expect(itemNeighbours.length).toBeGreaterThanOrEqual(REQUIRED_START_ITEM_COUNT);

  // Every hazard tile owns a Hazard instance.
  tiles
    .filter((location) => location.tileType === TILE_TYPES.HAZARD)
    .forEach((location) => {
      expect(location.hazards).toHaveLength(1);
      expect(location.hazards[0]).toBeInstanceOf(Hazard);
    });
}

describe('World', () => {
  it('generates a fixed 10x10 map that satisfies every placement invariant', () => {
    const world = new World({ random: seededRandom(20240521) });

    expect(world.width).toBe(10);
    expect(world.height).toBe(10);
    expect(WORLD_WIDTH).toBe(10);
    expect(WORLD_HEIGHT).toBe(10);
    expect(world.maxGenerationAttempts).toBe(MAX_GENERATION_ATTEMPTS);
    assertMapInvariants(world);

    const total = countByType(world, TILE_TYPES.WALL)
      + countByType(world, TILE_TYPES.ITEM_TILE)
      + countByType(world, TILE_TYPES.HAZARD)
      + countByType(world, TILE_TYPES.START)
      + countByType(world, TILE_TYPES.GOAL)
      + countByType(world, TILE_TYPES.NORMAL);
    expect(total).toBe(WORLD_WIDTH * WORLD_HEIGHT);
  });

  it('satisfies the minimum counts and connectivity across many deterministic seeds', () => {
    const seeds = Array.from({ length: 20 }, (_, index) => index + 1);

    seeds.forEach((seed) => {
      const world = new World({ random: seededRandom(seed) });
      assertMapInvariants(world);
    });
  });

  it('picks the start uniformly from the bottom-left 3x3 zone and keeps goals six cells away', () => {
    const world = new World({ autoGenerate: false, random: () => 0 });
    const zone = world.getStartZone();

    expect(zone).toHaveLength(START_ZONE_SIZE * START_ZONE_SIZE);
    expect(zone.map((location) => `${location.x},${location.y}`)).toEqual([
      '0,7', '1,7', '2,7',
      '0,8', '1,8', '2,8',
      '0,9', '1,9', '2,9',
    ]);
    zone.forEach((location) => expect(location).toBeInstanceOf(Location));

    // Equal one-ninth intervals of [0, 1) map to distinct zone cells: uniform random picks each equally.
    zone.forEach((expected, index) => {
      world.random = () => (index + 0.5) / zone.length;
      expect(world.pickStartLocation()).toBe(expected);
    });
    world.random = () => 0.999;
    expect(world.pickStartLocation()).toBe(zone[zone.length - 1]);

    const start = { x: 0, y: 7 };
    expect(world.isGoalFarEnough(start, { x: 5, y: 7 })).toBe(false);
    expect(world.isGoalFarEnough(start, { x: 0, y: 2 })).toBe(false);
    expect(world.isGoalFarEnough(start, { x: 6, y: 7 })).toBe(true);
    expect(world.isGoalFarEnough(start, { x: 0, y: 1 })).toBe(true);
    expect(GOAL_MIN_AXIS_DISTANCE).toBe(6);
  });

  it('keeps every generated goal outside the 6x6 range of each possible start cell', () => {
    for (let zoneIndex = 0; zoneIndex < START_ZONE_SIZE * START_ZONE_SIZE; zoneIndex += 1) {
      const fallback = seededRandom(zoneIndex + 101);
      let firstRoll = true;
      const world = new World({
        autoGenerate: false,
        random: () => {
          if (firstRoll) {
            firstRoll = false;
            return (zoneIndex + 0.5) / (START_ZONE_SIZE * START_ZONE_SIZE);
          }
          return fallback();
        },
      });
      const map = world.buildCandidateMap();
      const tiles = map.flat();
      const start = tiles.find((location) => location.tileType === TILE_TYPES.START);
      const goal = tiles.find((location) => location.tileType === TILE_TYPES.GOAL);

      expect({ x: start.x, y: start.y }).toEqual({
        x: zoneIndex % START_ZONE_SIZE,
        y: WORLD_HEIGHT - START_ZONE_SIZE + Math.floor(zoneIndex / START_ZONE_SIZE),
      });
      expect(world.isGoalFarEnough(start, goal)).toBe(true);
    }
  });

  it('classifies item/hazard candidates by roll and promotes cells to reach the minimums', () => {
    // These extreme random sources produce a fixed, possibly disconnected candidate.
    // Build one candidate directly so the classification rules can be tested in isolation.
    const itemHeavy = new World({ autoGenerate: false, random: () => 0 });
    const itemHeavyMap = itemHeavy.buildCandidateMap();
    expect(countByType(itemHeavy, TILE_TYPES.ITEM_TILE, itemHeavyMap)).toBe(63);
    expect(countByType(itemHeavy, TILE_TYPES.HAZARD, itemHeavyMap)).toBe(MIN_HAZARD_COUNT);
    expect(countByType(itemHeavy, TILE_TYPES.NORMAL, itemHeavyMap)).toBe(0);
    expect(countByType(itemHeavy, TILE_TYPES.WALL, itemHeavyMap)).toBe(WALL_COUNT);
    expect(countByType(itemHeavy, TILE_TYPES.START, itemHeavyMap)).toBe(1);
    expect(countByType(itemHeavy, TILE_TYPES.GOAL, itemHeavyMap)).toBe(1);
    itemHeavyMap.flat()
      .filter((location) => location.tileType === TILE_TYPES.HAZARD)
      .forEach((location) => {
        expect(location.hazards).toHaveLength(1);
        expect(location.hazards[0]).toBeInstanceOf(Hazard);
      });

    // random() = 0.999: no random item or hazard succeeds, so both minimums are promoted.
    const promoted = new World({ autoGenerate: false, random: () => 0.999 });
    const promotedMap = promoted.buildCandidateMap();
    expect(countByType(promoted, TILE_TYPES.ITEM_TILE, promotedMap)).toBe(MIN_ITEM_COUNT);
    expect(countByType(promoted, TILE_TYPES.HAZARD, promotedMap)).toBe(MIN_HAZARD_COUNT);
    expect(countByType(promoted, TILE_TYPES.NORMAL, promotedMap)).toBe(55);
  });

  it('creates an empty 10x10 grid and rejects unsafe constructor options gracefully', () => {
    const world = new World({ autoGenerate: false, random: null });
    expect(world.map).toHaveLength(10);
    expect(world.map.flat()).toHaveLength(100);
    expect(world.map.flat().every((location) => location.tileType === TILE_TYPES.NORMAL)).toBe(true);
    expect(typeof world.random).toBe('function');
    expect(typeof world.generateMap().next).toBe('function');
  });

  it('generateMap() is an infinite generator that yields fresh, complete candidates', () => {
    const world = new World({ autoGenerate: false, random: seededRandom(99) });
    const iterator = world.generateMap();

    const first = iterator.next();
    const second = iterator.next();

    expect(first.done).toBe(false);
    expect(second.done).toBe(false);
    expect(first.value.attempt).toBe(1);
    expect(second.value.attempt).toBe(2);
    expect(first.value.map).not.toBe(second.value.map);
    expect(first.value.map[0][0]).not.toBe(second.value.map[0][0]);
    expect(countByType(world, TILE_TYPES.WALL, first.value.map)).toBe(WALL_COUNT);
    expect(countByType(world, TILE_TYPES.WALL, second.value.map)).toBe(WALL_COUNT);
    expect(countByType(world, TILE_TYPES.ITEM_TILE, second.value.map)).toBeGreaterThanOrEqual(MIN_ITEM_COUNT);
    expect(world.getLocation(0, 0)).toBe(world.map[0][0]);
  });

  it('generateValidMap() regenerates whole candidates until one is connected', () => {
    const world = new World({ autoGenerate: false, random: seededRandom(5), maxGenerationAttempts: 5 });
    const disconnected = makeDisconnectedMap(world);
    const connected = makeConnectedMap(world);
    const buildSpy = vi
      .spyOn(world, 'buildCandidateMap')
      .mockReturnValueOnce(disconnected)
      .mockReturnValueOnce(connected);

    const result = world.generateValidMap();

    expect(result).toEqual({ map: connected, attempts: 2 });
    expect(world.map).toBe(connected);
    expect(world.validatePath(world.map)).toBe(true);
    expect(buildSpy).toHaveBeenCalledTimes(2);
  });

  it('generateValidMap() throws after the attempt budget is exhausted', () => {
    const world = new World({ autoGenerate: false, random: () => 0.5 });
    const disconnected = makeDisconnectedMap(world);
    const buildSpy = vi.spyOn(world, 'buildCandidateMap').mockReturnValue(disconnected);

    expect(() => world.generateValidMap(3)).toThrow(
      'Unable to generate a connected map after 3 attempts.',
    );
    expect(buildSpy).toHaveBeenCalledTimes(3);
  });

  it('validatePath() handles a wall column, a detour and a missing endpoint', () => {
    const world = new World({ autoGenerate: false });
    const map = world.createEmptyMap();
    world.setTileType(map[0][0], TILE_TYPES.START);
    world.setTileType(map[0][9], TILE_TYPES.GOAL);

    for (let y = 0; y <= 8; y += 1) {
      world.setTileType(map[y][5], TILE_TYPES.WALL);
    }
    // The wall stops at row 9, so the only route is the detour along the bottom row.
    expect(world.validatePath(map)).toBe(true);

    world.setTileType(map[9][5], TILE_TYPES.WALL);
    expect(world.validatePath(map)).toBe(false);

    // Removing the goal makes the map invalid even though the start still exists.
    world.setTileType(map[0][9], TILE_TYPES.NORMAL);
    expect(world.validatePath(map)).toBe(false);
  });

  it('validatePath() rejects empty maps and does not count diagonal moves', () => {
    const world = new World({ autoGenerate: false });
    expect(world.validatePath(null)).toBe(false);
    expect(world.validatePath([])).toBe(false);

    const empty = world.createEmptyMap();
    expect(world.validatePath(empty)).toBe(false);

    const onlyStart = world.createEmptyMap();
    world.setTileType(onlyStart[0][0], TILE_TYPES.START);
    expect(world.validatePath(onlyStart)).toBe(false);

    // Start (0,0) and goal (1,1) touch diagonally, but both cardinal links are blocked.
    const diagonal = world.createEmptyMap();
    world.setTileType(diagonal[0][0], TILE_TYPES.START);
    world.setTileType(diagonal[1][1], TILE_TYPES.GOAL);
    world.setTileType(diagonal[0][1], TILE_TYPES.WALL);
    world.setTileType(diagonal[1][0], TILE_TYPES.WALL);
    expect(world.validatePath(diagonal)).toBe(false);

    world.setTileType(diagonal[1][0], TILE_TYPES.NORMAL);
    expect(world.validatePath(diagonal)).toBe(true);
  });

  it('setTileType() resets contents, descriptions and creates a hazard only for hazard tiles', () => {
    const world = new World({ autoGenerate: false, random: () => 0.5 });
    const location = world.getLocation(3, 4);
    location.items.push({ name: 'old' });
    location.hazards.push({ name: 'old hazard' });

    world.setTileType(location, TILE_TYPES.ITEM_TILE);
    expect(location.tileType).toBe(TILE_TYPES.ITEM_TILE);
    expect(location.description).toBe(TILE_DESCRIPTIONS[TILE_TYPES.ITEM_TILE]);
    expect(location.items).toEqual([]);
    expect(location.hazards).toEqual([]);

    world.setTileType(location, TILE_TYPES.HAZARD);
    expect(location.hazards).toHaveLength(1);
    expect(location.hazards[0]).toBeInstanceOf(Hazard);
    expect(location.description).toBe(TILE_DESCRIPTIONS[TILE_TYPES.HAZARD]);

    world.setTileType(location, TILE_TYPES.NORMAL);
    expect(location.hazards).toEqual([]);
    expect(location.items).toEqual([]);
  });

  it('getLocation() and getNeighbors() enforce bounds and integer coordinates', () => {
    const world = new World({ autoGenerate: false });
    const map = world.map;

    expect(world.getLocation(0, 0)).toBe(map[0][0]);
    expect(world.getLocation(9, 9)).toBe(map[9][9]);
    expect(world.getLocation(-1, 0)).toBeNull();
    expect(world.getLocation(10, 0)).toBeNull();
    expect(world.getLocation(0, 10)).toBeNull();
    expect(world.getLocation(1.5, 2)).toBeNull();
    expect(world.getLocation('1', 2)).toBeNull();
    expect(world.getLocationFrom(null, 1, 2)).toBeNull();

    expect(world.getNeighbors(0, 0, map, false)).toHaveLength(2);
    expect(world.getNeighbors(9, 9, map, false)).toHaveLength(2);
    expect(world.getNeighbors(4, 4, map, false)).toHaveLength(4);
    expect(world.getNeighbors(0, 0, map, true)).toHaveLength(3);
    expect(world.getNeighbors(4, 4, map, true)).toHaveLength(8);
  });

  it('countTileType() counts across rows and supports an explicit map', () => {
    const world = new World({ autoGenerate: false });
    world.setTileType(world.getLocation(0, 0), TILE_TYPES.START);
    world.setTileType(world.getLocation(9, 9), TILE_TYPES.GOAL);
    world.setTileType(world.getLocation(4, 4), TILE_TYPES.WALL);
    world.setTileType(world.getLocation(4, 6), TILE_TYPES.WALL);

    expect(world.countTileType(TILE_TYPES.WALL)).toBe(2);
    expect(world.countTileType(TILE_TYPES.START)).toBe(1);
    expect(world.countTileType(TILE_TYPES.GOAL)).toBe(1);
    expect(world.countTileType(TILE_TYPES.NORMAL)).toBe(96);
    expect(world.countTileType(TILE_TYPES.ITEM_TILE, world.createEmptyMap())).toBe(0);
  });

  it('shuffle(), randomIndex() and pickRandom() are deterministic, clamped and defensive', () => {
    const world = new World({ autoGenerate: false, random: () => 0 });

    const values = [1, 2, 3, 4];
    const shuffled = world.shuffle(values);
    expect(shuffled).toBe(values);
    expect(values).toEqual([2, 3, 4, 1]);

    expect(world.randomIndex(0)).toBe(0);
    expect(world.randomIndex(-3)).toBe(0);
    expect(world.randomIndex(1)).toBe(0);
    expect(world.randomIndex(2)).toBe(0);

    world.random = () => 0.5;
    expect(world.randomIndex(4)).toBe(2);
    world.random = () => 1;
    expect(world.randomIndex(4)).toBe(3);
    world.random = () => Number.NaN;
    expect(world.randomIndex(4)).toBe(0);
    world.random = () => Number.POSITIVE_INFINITY;
    expect(world.randomIndex(4)).toBe(0);

    world.random = () => 0.5;
    expect(world.pickRandom(['a', 'b', 'c', 'd'])).toBe('c');
    expect(() => world.pickRandom([])).toThrow('Cannot pick a random element from an empty list.');
    expect(() => world.pickRandom(null)).toThrow('Cannot pick a random element from an empty list.');
  });

  it('ensureHazardMinimum() throws when there are not enough normal cells to promote', () => {
    const world = new World({ autoGenerate: false });
    const cells = Array.from({ length: 4 }, () => ({ tileType: TILE_TYPES.HAZARD }));

    expect(() => world.ensureHazardMinimum(cells)).toThrow(
      'Unable to satisfy the minimum hazard count.',
    );
  });
});
