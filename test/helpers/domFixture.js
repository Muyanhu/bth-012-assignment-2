/**
 * Test helper module: provides real-page DOM mounting, dialog mocks, test worlds, tile replacement, and random-number utilities.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { vi } from 'vitest';
import World from '../../src/World.js';
import Hazard from '../../src/Hazard.js';
import { TILE_TYPES } from '../../src/Location.js';

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(here, '..', '..');
const sourceHtml = readFileSync(resolve(projectRoot, 'index.html'), 'utf8');
const bodyMatch = sourceHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);

if (!bodyMatch) {
  throw new Error('index.html must contain a body element.');
}

// Keep the real markup but never execute the module script while parsing the fixture.
export const GAME_BODY_MARKUP = bodyMatch[1].replace(/<script[\s\S]*?<\/script>/gi, '');

/**
 * Mount the real index.html body into the jsdom document used by Vitest.
 * @returns {Document}
 */
export function mountGameDom() {
  document.body.innerHTML = GAME_BODY_MARKUP;
  return document;
}

/**
 * Dialog adapter used to replace browser dialogs in unit tests.
 * @param {{ confirmResult?: boolean, chooseResult?: number | null, confirm?: Function, choose?: Function }} [options]
 * @returns {{ confirm: Function, choose: Function }}
 */
export function createDialogMock({
  confirmResult = false,
  chooseResult = null,
  confirm,
  choose,
} = {}) {
  return {
    confirm: confirm ?? vi.fn().mockResolvedValue(confirmResult),
    choose: choose ?? vi.fn().mockResolvedValue(chooseResult),
  };
}

/**
 * Build an all-normal 10x10 world without map generation. Tests add only the tiles they need.
 * @param {{ start?: { x: number, y: number }, goal?: { x: number, y: number } }} [options]
 * @returns {World}
 */
export function createTestWorld({ start = { x: 0, y: 0 }, goal = { x: 5, y: 5 } } = {}) {
  const world = new World({ autoGenerate: false });
  world.setTileType(world.getLocation(start.x, start.y), TILE_TYPES.START);
  world.setTileType(world.getLocation(goal.x, goal.y), TILE_TYPES.GOAL);
  return world;
}

/**
 * Replace a cell with a hazard using an injectable die roll.
 * @param {World} world
 * @param {number} x
 * @param {number} y
 * @param {() => number} [random]
 * @returns {import('../../src/Location.js').default}
 */
export function placeHazard(world, x, y, random = () => 0.9) {
  const location = world.getLocation(x, y);
  world.setTileType(location, TILE_TYPES.HAZARD);
  location.hazards = [new Hazard('Test Hazard', 'Hazard used for tests', random)];
  return location;
}

/**
 * Replace a cell with an item tile. Items are normally produced lazily by Game when stepped on.
 * @param {World} world
 * @param {number} x
 * @param {number} y
 * @param {Array} [items]
 * @returns {import('../../src/Location.js').default}
 */
export function placeItemTile(world, x, y, items = []) {
  const location = world.getLocation(x, y);
  world.setTileType(location, TILE_TYPES.ITEM_TILE);
  location.items = [...items];
  return location;
}

/**
 * Let queued promises and zero-delay timers settle after event handlers fire.
 * @returns {Promise<void>}
 */
export async function flushAsyncWork() {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Deterministic LCG for World integration tests.
 * @param {number} [seed]
 * @returns {() => number}
 */
export function seededRandom(seed = 123456789) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
