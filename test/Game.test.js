/**
 * Game unit tests: cover state transitions, movement and pause, items, hazard rolls, full inventory, dialogs, restart, and teardown.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Game from '../src/Game.js';
import World from '../src/World.js';
import Player, { INITIAL_ACTION_POINTS } from '../src/Player.js';
import Item, { ITEM_KINDS } from '../src/Item.js';
import { TILE_TYPES, TILE_DESCRIPTIONS } from '../src/Location.js';
import {
  mountGameDom,
  createDialogMock,
  createTestWorld,
  placeHazard,
  placeItemTile,
  flushAsyncWork,
} from './helpers/domFixture.js';

let games;
let cleanups;

beforeEach(() => {
  mountGameDom();
  games = [];
  cleanups = [];
});

afterEach(() => {
  games.forEach((game) => game.destroy());
  while (cleanups.length > 0) {
    cleanups.pop()();
  }
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

/** Create a Game, optionally with injectable collaborators, and track it for teardown. */
function newGame(options = {}) {
  const game = new Game({
    document,
    dialog: createDialogMock(),
    ...options,
  });
  games.push(game);
  return game;
}

/** Build the fixture world, create a started game and return all interesting handles. */
function createStartedGame({
  start = { x: 0, y: 0 },
  goal = { x: 5, y: 5 },
  random = () => 0.9,
  dialog = createDialogMock(),
  configureWorld,
} = {}) {
  const world = createTestWorld({ start, goal });
  if (configureWorld) {
    configureWorld(world);
  }
  const game = newGame({ random, dialog, worldFactory: () => world });
  game.startGame();
  return { game, world, dialog };
}

/** Add real Item instances to the inventory and refresh the view. */
function addItems(game, kinds) {
  const items = kinds.map((kind) => (kind instanceof Item ? kind : new Item(kind)));
  game.player.inventory.push(...items);
  game.updateView();
  return items;
}

function pressKey(key, options = {}) {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...options,
  });
  document.dispatchEvent(event);
  return event;
}

async function pressKeyAndSettle(key, options = {}) {
  const event = pressKey(key, options);
  await flushAsyncWork();
  return event;
}

function getTile(game, x, y) {
  return game.domReferences.boardTiles.querySelector(
    `.tile[data-tile-x="${x}"][data-tile-y="${y}"]`,
  );
}

function clickTile(game, x, y) {
  const tile = getTile(game, x, y);
  if (!tile) {
    throw new Error(`Tile (${x}, ${y}) is not rendered.`);
  }
  tile.click();
}

function clickInventory(game, index) {
  const slot = game.domReferences.inventory.querySelector(
    `[data-inventory-index="${index}"]`,
  );
  if (!slot) {
    throw new Error(`Inventory slot ${index} is not rendered.`);
  }
  slot.click();
}

describe('Game setup and rendering', () => {
  it('starts in the ready state with no world or player and every DOM reference cached', () => {
    const game = newGame();

    expect(game.gameState).toBe('ready');
    expect(game.world).toBeNull();
    expect(game.player).toBeNull();
    expect(game.selection).toBeNull();
    expect(game.isPaused).toBe(false);
    expect(game.domReferences.app.id).toBe('app');
    Object.values(game.domReferences).forEach((element) => {
      expect(element).toBeTruthy();
    });
    expect(game.domReferences.screenWelcome.hidden).toBe(false);
    expect(game.domReferences.screenGame.hidden).toBe(true);
    expect(game.domReferences.screenEnd.hidden).toBe(true);
    expect(game.domReferences.app.dataset.gameState).toBe('ready');
  });

  it('throws a clear error when a required DOM element is missing', () => {
    document.getElementById('board').remove();

    expect(() => new Game({ document, dialog: createDialogMock() })).toThrow(
      'Missing required DOM element: #board',
    );
  });

  it('enters playing via the start button, resets state, builds the player and renders the board', () => {
    const world = createTestWorld();
    const game = newGame({ worldFactory: () => world });

    game.domReferences.startButton.click();

    expect(game.gameState).toBe('playing');
    expect(game.world).toBe(world);
    expect(game.player).toBeInstanceOf(Player);
    expect(game.player.x).toBe(0);
    expect(game.player.y).toBe(0);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS);
    expect(game.isPaused).toBe(false);
    expect(game.stats.moves).toBe(0);
    expect(game.domReferences.screenWelcome.hidden).toBe(true);
    expect(game.domReferences.screenGame.hidden).toBe(false);
    expect(game.domReferences.screenEnd.hidden).toBe(true);
    expect(game.domReferences.app.dataset.gameState).toBe('playing');
    expect(game.domReferences.boardTiles.querySelectorAll('.tile')).toHaveLength(100);
    expect(game.domReferences.actionPoints.textContent).toBe(String(INITIAL_ACTION_POINTS));
    expect(game.domReferences.inventory.children).toHaveLength(8);
    expect(game.domReferences.playerToken.dataset.x).toBe('0');
    expect(game.domReferences.playerToken.dataset.y).toBe('0');
    expect(game.domReferences.pauseOverlay.hidden).toBe(true);
  });

  it('refuses to start without a world that provides a start and a goal', () => {
    const bareWorld = new World({ autoGenerate: false });
    const game = newGame({ worldFactory: () => bareWorld });

    expect(() => game.startGame()).toThrow(
      'Game.startGame requires a world with a start and a goal.',
    );
    expect(game.gameState).toBe('ready');
    expect(game.player).toBeNull();
  });

  it('renders every tile type through its CSS class and data attributes', () => {
    const { game } = createStartedGame({
      configureWorld: (world) => {
        world.setTileType(world.getLocation(1, 0), TILE_TYPES.WALL);
        placeItemTile(world, 2, 0);
        placeHazard(world, 3, 0);
      },
    });

    expect(getTile(game, 0, 0).classList.contains('tile--start')).toBe(true);
    expect(getTile(game, 1, 0).classList.contains('tile--wall')).toBe(true);
    expect(getTile(game, 2, 0).classList.contains('tile--itemTile')).toBe(true);
    expect(getTile(game, 3, 0).classList.contains('tile--hazard')).toBe(true);
    expect(getTile(game, 4, 0).classList.contains('tile--normal')).toBe(true);
    expect(getTile(game, 5, 5).classList.contains('tile--goal')).toBe(true);
    expect(getTile(game, 1, 0).dataset.tileType).toBe('wall');
    expect(getTile(game, 2, 0).dataset.tileX).toBe('2');
    expect(getTile(game, 1, 0).getAttribute('aria-label')).toContain('Wall');
    expect(getTile(game, 0, 0).classList.contains('tile--occupied')).toBe(true);
    expect(game.domReferences.boardTiles.querySelectorAll('.tile')).toHaveLength(100);
  });

  it('shows inventory items and keeps the persistent player token in place across moves', async () => {
    const { game } = createStartedGame();

    addItems(game, [ITEM_KINDS.MEDKIT, ITEM_KINDS.STRIDE]);

    expect(game.domReferences.inventoryCount.textContent).toBe('2 / 8');
    expect(game.domReferences.inventory.querySelectorAll('.inventory-slot')).toHaveLength(8);
    expect(
      game.domReferences.inventory
        .querySelector('[data-inventory-index="0"]')
        .classList.contains('inventory-slot--medkit'),
    ).toBe(true);
    expect(
      game.domReferences.inventory
        .querySelector('[data-inventory-index="1"]')
        .classList.contains('inventory-slot--stride'),
    ).toBe(true);
    expect(game.domReferences.inventory.querySelector('[data-inventory-index="2"]').disabled).toBe(true);
    expect(game.domReferences.inventory.querySelector('[data-inventory-index="0"]').textContent)
      .toContain('Medkit');

    const token = game.domReferences.playerToken;
    await pressKeyAndSettle('d');

    expect(game.player.x).toBe(1);
    expect(game.domReferences.playerToken).toBe(token);
    expect(token.dataset.x).toBe('1');
    expect(token.dataset.y).toBe('0');
    expect(getTile(game, 0, 0).classList.contains('tile--occupied')).toBe(false);
    expect(getTile(game, 1, 0).classList.contains('tile--occupied')).toBe(true);
  });
});

describe('Game movement and game state', () => {
  it('supports WASD and arrow keys, updating position, AP, HUD and move count', async () => {
    const { game } = createStartedGame({ start: { x: 4, y: 4 }, goal: { x: 9, y: 9 } });

    await pressKeyAndSettle('w');
    await pressKeyAndSettle('D');
    await pressKeyAndSettle('s');
    await pressKeyAndSettle('ArrowLeft');

    expect(game.player.x).toBe(4);
    expect(game.player.y).toBe(4);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS - 4);
    expect(game.stats.moves).toBe(4);
    expect(game.domReferences.actionPoints.textContent).toBe(String(INITIAL_ACTION_POINTS - 4));
    expect(game.domReferences.playerToken.dataset.x).toBe('4');
    expect(game.domReferences.playerToken.dataset.y).toBe('4');
  });

  it('blocks walls and map edges without spending action points', async () => {
    const { game } = createStartedGame({
      configureWorld: (world) => {
        world.setTileType(world.getLocation(1, 0), TILE_TYPES.WALL);
      },
    });

    const wallEvent = await pressKeyAndSettle('d');

    expect(game.player.x).toBe(0);
    expect(game.player.y).toBe(0);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS);
    expect(game.stats.moves).toBe(0);
    expect(wallEvent.defaultPrevented).toBe(true);
    expect(game.domReferences.toast.hidden).toBe(false);
    expect(game.domReferences.toast.textContent).toContain('wall');
    expect(game.domReferences.actionPoints.textContent).toBe(String(INITIAL_ACTION_POINTS));

    await pressKeyAndSettle('ArrowLeft');

    expect(game.player.x).toBe(0);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS);
    expect(game.stats.moves).toBe(0);
    expect(game.domReferences.toast.textContent).toContain('edge of the map');
  });

  it('ignores gameplay input while ready, paused, waiting for a modal or finished', async () => {
    const world = createTestWorld();
    const game = newGame({ worldFactory: () => world, dialog: createDialogMock() });

    // Ready state: keyboard, ESC and board clicks must not create or move a player.
    await pressKeyAndSettle('d');
    await pressKeyAndSettle('Escape');
    expect(game.player).toBeNull();
    expect(game.gameState).toBe('ready');
    expect(game.isPaused).toBe(false);

    game.startGame();
    addItems(game, [ITEM_KINDS.MEDKIT]);
    game.player.actionPoints = 5;
    game.updateView();
    clickTile(game, 1, 1);
    await flushAsyncWork();
    expect(game.player.x).toBe(0);

    // Paused state: keyboard and inventory clicks are blocked, the overlay is visible.
    pressKey('Escape');
    expect(game.isPaused).toBe(true);
    expect(game.domReferences.pauseOverlay.hidden).toBe(false);
    expect(game.domReferences.screenGame.classList.contains('is-paused')).toBe(true);
    await pressKeyAndSettle('d');
    clickInventory(game, 0);
    expect(game.player.x).toBe(0);
    expect(game.player.actionPoints).toBe(5);
    expect(game.player.inventory).toHaveLength(1);

    // Resume button works and restores movement.
    game.domReferences.resumeButton.click();
    expect(game.isPaused).toBe(false);
    await pressKeyAndSettle('d');
    expect(game.player.x).toBe(1);

    // While a modal is open, gameplay keys are ignored even though gameState is playing.
    const modalPromise = game.openConfirmDialog({ title: 'Pause Test' });
    await pressKeyAndSettle('d');
    expect(game.player.x).toBe(1);
    expect(game.domReferences.dialogLayer.hidden).toBe(false);
    game.handleDialogConfirm();
    await expect(modalPromise).resolves.toBe(true);

    // Finished state: keys and inventory clicks are ignored.
    game.endGame('win');
    clickInventory(game, 0);
    await pressKeyAndSettle('d');
    expect(game.player.actionPoints).toBe(4);
    expect(game.player.inventory).toHaveLength(1);
    expect(game.player.x).toBe(1);
    expect(game.gameState).toBe('win');
  });

  it('toggles pause with Escape and the resume button, but not outside playing', () => {
    const { game } = createStartedGame();

    const openEvent = pressKey('Escape');
    expect(game.isPaused).toBe(true);
    expect(openEvent.defaultPrevented).toBe(true);
    expect(game.gameState).toBe('playing');
    expect(game.domReferences.pauseOverlay.hidden).toBe(false);

    pressKey('Escape');
    expect(game.isPaused).toBe(false);
    expect(game.domReferences.pauseOverlay.hidden).toBe(true);

    pressKey('Escape');
    expect(game.isPaused).toBe(true);
    game.domReferences.resumeButton.click();
    expect(game.isPaused).toBe(false);

    game.endGame('win');
    pressKey('Escape');
    expect(game.isPaused).toBe(false);
    expect(game.domReferences.pauseOverlay.hidden).toBe(true);
  });

  it('wins by reaching the goal with at least 1 AP left', async () => {
    const { game } = createStartedGame({ goal: { x: 1, y: 0 } });

    expect(game.checkWinCondition()).toBeNull();
    await pressKeyAndSettle('d');

    expect(game.player.x).toBe(1);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS - 1);
    expect(game.gameState).toBe('win');
    expect(game.domReferences.screenGame.hidden).toBe(true);
    expect(game.domReferences.screenEnd.hidden).toBe(false);
    expect(game.domReferences.screenEnd.dataset.outcome).toBe('win');
    expect(game.domReferences.endKicker.textContent).toBe('Adventure Won');
    expect(game.domReferences.endTitle.textContent).toContain('goal');
    expect(game.domReferences.endStats.textContent).toContain('Action Points Left');
    expect(game.domReferences.endStats.textContent).toContain(String(INITIAL_ACTION_POINTS - 1));
  });

  it('loses when action points reach zero, even when the player reaches the goal', async () => {
    const { game } = createStartedGame({ goal: { x: 1, y: 0 } });
    game.player.actionPoints = 1;

    await pressKeyAndSettle('d');

    expect(game.player.x).toBe(1);
    expect(game.player.actionPoints).toBe(0);
    expect(game.gameState).toBe('lose');
    expect(game.domReferences.screenEnd.hidden).toBe(false);
    expect(game.domReferences.screenEnd.dataset.outcome).toBe('lose');
    expect(game.domReferences.endTitle.textContent).toBe('Out of Action Points');
    expect(game.domReferences.endKicker.textContent).toBe('Adventure Failed');
  });

  it('loses from AP depletion on a normal tile and updates the HUD to zero', async () => {
    const { game } = createStartedGame();
    game.player.actionPoints = 1;

    await pressKeyAndSettle('d');

    expect(game.player.x).toBe(1);
    expect(game.player.actionPoints).toBe(0);
    expect(game.gameState).toBe('lose');
    expect(game.domReferences.actionPoints.textContent).toBe('0');
  });

  it('restarts from the end screen with a fresh player and run statistics', async () => {
    let worldBuilds = 0;
    const world = createTestWorld({ start: { x: 0, y: 0 }, goal: { x: 1, y: 0 } });
    const game = newGame({
      worldFactory: () => {
        worldBuilds += 1;
        return world;
      },
    });

    game.domReferences.restartButton.click();
    expect(game.gameState).toBe('ready');
    expect(worldBuilds).toBe(0);

    game.domReferences.startButton.click();
    expect(game.gameState).toBe('playing');
    expect(worldBuilds).toBe(1);
    game.domReferences.startButton.click();
    expect(worldBuilds).toBe(1);

    await pressKeyAndSettle('d');
    expect(game.gameState).toBe('win');

    game.domReferences.restartButton.click();

    expect(game.gameState).toBe('playing');
    expect(worldBuilds).toBe(2);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS);
    expect(game.player.x).toBe(0);
    expect(game.player.y).toBe(0);
    expect(game.stats.moves).toBe(0);
    expect(game.stats.itemsCollected).toBe(0);
    expect(game.domReferences.screenEnd.hidden).toBe(true);
    expect(game.domReferences.screenGame.hidden).toBe(false);
  });

  it('restarts during play from the top bar and hides that button outside playing', async () => {
    let worldBuilds = 0;
    const game = newGame({
      dialog: createDialogMock(),
      worldFactory: () => {
        worldBuilds += 1;
        return createTestWorld({ start: { x: 0, y: 0 }, goal: { x: 5, y: 5 } });
      },
    });

    expect(game.domReferences.restartRunButton.hidden).toBe(true);
    game.domReferences.restartRunButton.click();
    expect(worldBuilds).toBe(0);
    expect(game.gameState).toBe('ready');

    game.domReferences.startButton.click();
    const firstWorld = game.world;
    expect(game.domReferences.restartRunButton.hidden).toBe(false);
    addItems(game, [ITEM_KINDS.MEDKIT]);
    await pressKeyAndSettle('d');

    game.domReferences.restartRunButton.click();

    expect(worldBuilds).toBe(2);
    expect(game.world).not.toBe(firstWorld);
    expect(game.gameState).toBe('playing');
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS);
    expect(game.player.x).toBe(0);
    expect(game.player.y).toBe(0);
    expect(game.player.inventory).toHaveLength(0);
    expect(game.stats.moves).toBe(0);
    expect(game.domReferences.screenGame.hidden).toBe(false);
    expect(game.domReferences.restartRunButton.hidden).toBe(false);
    expect(game.domReferences.toast.textContent).toBe('The run has restarted.');

    game.endGame('win');
    expect(game.domReferences.restartRunButton.hidden).toBe(true);
    game.domReferences.restartRunButton.click();
    expect(worldBuilds).toBe(2);
    expect(game.gameState).toBe('win');
  });

  it('restarts from the pause overlay with a clean run and clears the pause state', () => {
    let worldBuilds = 0;
    const game = newGame({
      worldFactory: () => {
        worldBuilds += 1;
        return createTestWorld();
      },
    });
    game.startGame();
    const firstWorld = game.world;
    addItems(game, [ITEM_KINDS.JUMP]);
    game.player.actionPoints = 9;
    game.stats.moves = 3;
    game.updateView();
    pressKey('Escape');
    expect(game.isPaused).toBe(true);
    expect(game.domReferences.pauseOverlay.hidden).toBe(false);

    game.domReferences.restartPauseButton.click();

    expect(worldBuilds).toBe(2);
    expect(game.world).not.toBe(firstWorld);
    expect(game.gameState).toBe('playing');
    expect(game.isPaused).toBe(false);
    expect(game.domReferences.pauseOverlay.hidden).toBe(true);
    expect(game.domReferences.screenGame.classList.contains('is-paused')).toBe(false);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS);
    expect(game.player.inventory).toHaveLength(0);
    expect(game.stats.moves).toBe(0);
    expect(game.domReferences.restartRunButton.hidden).toBe(false);
  });

  it('blocks restartGame while resolving a move or while a dialog is open', async () => {
    let worldBuilds = 0;
    const game = newGame({
      worldFactory: () => {
        worldBuilds += 1;
        return createTestWorld();
      },
    });
    game.startGame();
    const world = game.world;

    game.isResolving = true;
    expect(game.restartGame()).toBe(false);
    expect(game.world).toBe(world);
    expect(worldBuilds).toBe(1);
    game.isResolving = false;

    const pendingDialog = game.openConfirmDialog({ title: 'Confirm Before Restart' });
    expect(game.restartGame()).toBe(false);
    expect(game.world).toBe(world);
    expect(worldBuilds).toBe(1);
    expect(game.domReferences.dialogLayer.hidden).toBe(false);
    game.handleDialogCancel();
    await expect(pendingDialog).resolves.toBe(false);
  });

  it('checkWinCondition and endGame guard their preconditions', () => {
    const game = newGame();
    expect(game.checkWinCondition()).toBeNull();
    game.endGame('win');
    expect(game.gameState).toBe('ready');

    const { game: playingGame } = createStartedGame();
    expect(playingGame.checkWinCondition()).toBeNull();
    playingGame.endGame('bogus');
    expect(playingGame.gameState).toBe('playing');

    playingGame.endGame('lose');
    expect(playingGame.gameState).toBe('lose');
    expect(playingGame.domReferences.screenEnd.dataset.outcome).toBe('lose');

    playingGame.endGame('win');
    expect(playingGame.gameState).toBe('lose');
  });
});

describe('Game item usage', () => {
  it('uses a medkit from the inventory immediately: +3 AP and the item is consumed', () => {
    const { game } = createStartedGame();
    addItems(game, [ITEM_KINDS.MEDKIT]);
    game.player.actionPoints = 5;
    game.updateView();

    clickInventory(game, 0);

    expect(game.player.actionPoints).toBe(8);
    expect(game.player.inventory).toHaveLength(0);
    expect(game.stats.medkitsUsed).toBe(1);
    expect(game.domReferences.actionPoints.textContent).toBe('8');
    expect(game.domReferences.inventoryCount.textContent).toBe('0 / 8');
    expect(game.domReferences.inventory.querySelector('[data-inventory-index="0"]').disabled).toBe(true);
    expect(game.domReferences.toast.textContent).toContain('action points +3');
  });

  it('activates stride, highlights only walkable neighbours and moves only after a target click', async () => {
    const { game } = createStartedGame({
      start: { x: 4, y: 4 },
      goal: { x: 9, y: 9 },
      configureWorld: (world) => {
        world.setTileType(world.getLocation(3, 3), TILE_TYPES.WALL);
        world.setTileType(world.getLocation(5, 3), TILE_TYPES.WALL);
      },
    });
    addItems(game, [ITEM_KINDS.STRIDE]);

    clickInventory(game, 0);

    expect(game.selection).not.toBeNull();
    expect(game.selection.mode).toBe('stride');
    expect(game.selection.locked).toBe(false);
    expect(game.selection.actionCost).toBe(1);
    expect(game.selection.item.kind).toBe('stride');
    expect(game.selection.targets).toHaveLength(6);
    expect(game.player.inventory).toHaveLength(1);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS);
    expect(getTile(game, 4, 3).classList.contains('tile--highlighted')).toBe(true);
    expect(getTile(game, 3, 3).classList.contains('tile--highlighted')).toBe(false);
    expect(game.domReferences.boardTiles.querySelectorAll('.tile--highlighted')).toHaveLength(6);
    expect(
      game.domReferences.inventory
        .querySelector('[data-inventory-index="0"]')
        .classList.contains('inventory-slot--active'),
    ).toBe(true);

    // A non-highlighted tile click does nothing.
    clickTile(game, 4, 2);
    await flushAsyncWork();
    expect(game.player.x).toBe(4);
    expect(game.player.y).toBe(4);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS);
    expect(game.player.inventory).toHaveLength(1);

    // Keyboard movement is suspended while a target is selected.
    await pressKeyAndSettle('d');
    expect(game.player.x).toBe(4);
    expect(game.player.y).toBe(4);
    expect(game.selection).not.toBeNull();

    // Clicking a highlighted target consumes the item and 1 AP.
    clickTile(game, 5, 4);
    await flushAsyncWork();

    expect(game.player.x).toBe(5);
    expect(game.player.y).toBe(4);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS - 1);
    expect(game.player.inventory).toHaveLength(0);
    expect(game.selection).toBeNull();
    expect(game.stats.moves).toBe(1);
    expect(game.domReferences.boardTiles.querySelectorAll('.tile--highlighted')).toHaveLength(0);
  });

  it('activates jump with 12 candidate offsets, excluding walls, and relocates on target click', async () => {
    const { game } = createStartedGame({
      start: { x: 4, y: 4 },
      goal: { x: 9, y: 9 },
      configureWorld: (world) => {
        world.setTileType(world.getLocation(4, 2), TILE_TYPES.WALL);
        world.setTileType(world.getLocation(6, 4), TILE_TYPES.WALL);
      },
    });
    addItems(game, [ITEM_KINDS.JUMP]);

    clickInventory(game, 0);

    expect(game.selection.mode).toBe('jump');
    expect(game.selection.targets).toHaveLength(10);
    expect(game.selection.targets.some((location) => location.x === 2 && location.y === 4)).toBe(true);
    expect(game.selection.targets.some((location) => location.x === 3 && location.y === 4)).toBe(true);
    expect(getTile(game, 2, 4).classList.contains('tile--highlighted')).toBe(true);
    expect(getTile(game, 4, 2).classList.contains('tile--highlighted')).toBe(false);
    expect(getTile(game, 6, 4).classList.contains('tile--highlighted')).toBe(false);

    clickTile(game, 2, 4);
    await flushAsyncWork();

    expect(game.player.x).toBe(2);
    expect(game.player.y).toBe(4);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS - 1);
    expect(game.player.inventory).toHaveLength(0);
    expect(game.selection).toBeNull();
  });

  it('does not activate stride or consume it when every surrounding cell is blocked', () => {
    const { game } = createStartedGame({
      configureWorld: (world) => {
        world.setTileType(world.getLocation(1, 0), TILE_TYPES.WALL);
        world.setTileType(world.getLocation(0, 1), TILE_TYPES.WALL);
        world.setTileType(world.getLocation(1, 1), TILE_TYPES.WALL);
      },
    });
    addItems(game, [ITEM_KINDS.STRIDE]);

    clickInventory(game, 0);

    expect(game.selection).toBeNull();
    expect(game.player.inventory).toHaveLength(1);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS);
    expect(game.domReferences.toast.textContent).toContain('There are no walkable tiles in range');
  });

  it('toggles target selection off when the active item is clicked again', () => {
    const { game } = createStartedGame({ start: { x: 4, y: 4 }, goal: { x: 9, y: 9 } });
    addItems(game, [ITEM_KINDS.STRIDE]);

    clickInventory(game, 0);
    expect(game.selection).not.toBeNull();

    clickInventory(game, 0);
    expect(game.selection).toBeNull();
    expect(game.player.inventory).toHaveLength(1);
    expect(game.domReferences.boardTiles.querySelectorAll('.tile--highlighted')).toHaveLength(0);
  });

  it('explains the clover trigger on inventory click without activating or consuming it', () => {
    const { game } = createStartedGame();
    addItems(game, [ITEM_KINDS.CLOVER]);

    clickInventory(game, 0);

    expect(game.selection).toBeNull();
    expect(game.player.inventory).toHaveLength(1);
    expect(game.player.inventory[0].kind).toBe('clover');
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS);
    expect(game.domReferences.toast.textContent).toContain('Lucky Clover is offered when you step on a hazard');
  });
});

describe('Game hazard resolution', () => {
  it('rolls the die on a hazard and passes safely at 3 or higher', async () => {
    const dialog = createDialogMock();
    const { game } = createStartedGame({
      dialog,
      configureWorld: (world) => placeHazard(world, 1, 0, () => 0.5),
    });

    await pressKeyAndSettle('d');

    expect(game.player.x).toBe(1);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS - 1);
    expect(game.stats.diceRolls).toBe(1);
    expect(game.stats.hazardsFailed).toBe(0);
    expect(dialog.confirm).not.toHaveBeenCalled();
    expect(game.domReferences.toast.textContent).toContain('Rolled 4');
    expect(game.domReferences.toast.textContent).toContain('safe');
    expect(game.domReferences.app.classList.contains('app--shake')).toBe(false);
    expect(game.gameState).toBe('playing');
  });

  it('loses 3 AP and plays the failure shake animation when the roll is below 3', async () => {
    const { game } = createStartedGame({
      configureWorld: (world) => placeHazard(world, 1, 0, () => 0),
    });

    await pressKeyAndSettle('d');

    expect(game.player.x).toBe(1);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS - 4);
    expect(game.stats.diceRolls).toBe(1);
    expect(game.stats.hazardsFailed).toBe(1);
    expect(game.domReferences.toast.textContent).toContain('Rolled 1');
    expect(game.domReferences.toast.textContent).toContain('action points -3');
    expect(game.domReferences.app.classList.contains('app--shake')).toBe(true);
    expect(game.gameState).toBe('playing');
    expect(game.domReferences.screenEnd.hidden).toBe(true);
  });

  it('ends the game when hazard damage reduces AP to zero', async () => {
    const { game } = createStartedGame({
      configureWorld: (world) => placeHazard(world, 1, 0, () => 0),
    });
    game.player.actionPoints = 3;

    await pressKeyAndSettle('d');

    expect(game.player.actionPoints).toBe(0);
    expect(game.gameState).toBe('lose');
    expect(game.domReferences.screenEnd.hidden).toBe(false);
    expect(game.domReferences.screenEnd.dataset.outcome).toBe('lose');
    expect(game.domReferences.endTitle.textContent).toBe('Out of Action Points');
  });

  it('asks about the clover, consumes it on acceptance and offers a free relocation', async () => {
    const dialog = createDialogMock({ confirmResult: true });
    const { game, world } = createStartedGame({
      dialog,
      configureWorld: (targetWorld) => placeHazard(targetWorld, 1, 0, () => 0),
    });
    addItems(game, [ITEM_KINDS.CLOVER]);

    await pressKeyAndSettle('d');

    expect(dialog.confirm).toHaveBeenCalledTimes(1);
    const prompt = dialog.confirm.mock.calls[0][0];
    expect(prompt.title).toBe('Hazard Tile');
    expect(prompt.message).toContain('Lucky Clover');
    expect(prompt.confirmLabel).toBe('Use Lucky Clover');
    expect(game.player.x).toBe(1);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS - 1);
    expect(game.player.inventory).toHaveLength(0);
    expect(game.stats.cloversUsed).toBe(1);
    expect(game.stats.diceRolls).toBe(0);
    expect(game.stats.hazardsFailed).toBe(0);
    expect(game.selection).not.toBeNull();
    expect(game.selection.mode).toBe('clover');
    expect(game.selection.locked).toBe(true);
    expect(game.selection.actionCost).toBe(0);
    expect(game.selection.item).toBeNull();
    expect(game.selection.targets).toHaveLength(3);
    expect(game.selection.targets.map((location) => `${location.x},${location.y}`).sort())
      .toEqual(['0,0', '1,1', '2,0']);
    expect(game.domReferences.boardTiles.querySelectorAll('.tile--highlighted')).toHaveLength(3);
    expect(world.getLocation(1, 0).tileType).toBe(TILE_TYPES.HAZARD);

    // The relocation is free: AP stays at INITIAL_ACTION_POINTS - 1, while the move counter still increases.
    clickTile(game, 1, 1);
    await flushAsyncWork();

    expect(game.player.x).toBe(1);
    expect(game.player.y).toBe(1);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS - 1);
    expect(game.selection).toBeNull();
    expect(game.stats.moves).toBe(2);
    expect(game.stats.diceRolls).toBe(0);
    expect(game.stats.cloversUsed).toBe(1);
  });

  it('keeps the clover and rolls the die when the player declines to use it', async () => {
    const dialog = createDialogMock({ confirmResult: false });
    const { game } = createStartedGame({
      dialog,
      configureWorld: (world) => placeHazard(world, 1, 0, () => 0.9),
    });
    addItems(game, [ITEM_KINDS.CLOVER]);

    await pressKeyAndSettle('d');

    expect(dialog.confirm).toHaveBeenCalledTimes(1);
    expect(game.player.inventory).toHaveLength(1);
    expect(game.player.inventory[0].kind).toBe('clover');
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS - 1);
    expect(game.stats.cloversUsed).toBe(0);
    expect(game.stats.diceRolls).toBe(1);
    expect(game.stats.hazardsFailed).toBe(0);
    expect(game.selection).toBeNull();
    expect(game.domReferences.toast.textContent).toContain('Rolled 6');
    expect(game.domReferences.toast.textContent).toContain('safe');
  });

  it('lets clover immunity end safely in place when no relocation target exists', async () => {
    const dialog = createDialogMock({ confirmResult: true });
    const { game, world } = createStartedGame({
      dialog,
      configureWorld: (targetWorld) => {
        targetWorld.setTileType(targetWorld.getLocation(1, 0), TILE_TYPES.WALL);
        targetWorld.setTileType(targetWorld.getLocation(0, 1), TILE_TYPES.WALL);
        placeHazard(targetWorld, 1, 1, () => 0);
      },
    });
    addItems(game, [ITEM_KINDS.CLOVER]);

    await game.resolveHazardTile(world.getLocation(1, 1));

    expect(dialog.confirm).toHaveBeenCalledTimes(1);
    expect(game.player.inventory).toHaveLength(0);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS);
    expect(game.player.x).toBe(0);
    expect(game.player.y).toBe(0);
    expect(game.stats.cloversUsed).toBe(1);
    expect(game.stats.diceRolls).toBe(0);
    expect(game.selection).toBeNull();
    expect(game.isResolving).toBe(false);
    expect(game.domReferences.toast.textContent).toContain('stay here safely');
  });
});

describe('Game item pickups and full inventory', () => {
  it('generates and picks up a random item on an item tile, converting the tile to normal', async () => {
    const { game, world } = createStartedGame({
      random: () => 0.8,
      configureWorld: (targetWorld) => placeItemTile(targetWorld, 1, 0),
    });

    await pressKeyAndSettle('d');

    const location = world.getLocation(1, 0);
    expect(game.player.inventory).toHaveLength(1);
    expect(game.player.inventory[0].kind).toBe('clover');
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS - 1);
    expect(game.stats.itemsCollected).toBe(1);
    expect(location.tileType).toBe(TILE_TYPES.NORMAL);
    expect(location.items).toEqual([]);
    expect(location.description).toBe(TILE_DESCRIPTIONS[TILE_TYPES.NORMAL]);
    expect(game.domReferences.inventoryCount.textContent).toBe('1 / 8');
    expect(game.domReferences.inventory.querySelectorAll('.inventory-slot--filled')).toHaveLength(1);
    expect(getTile(game, 1, 0).classList.contains('tile--pickup')).toBe(true);
    expect(getTile(game, 1, 0).classList.contains('tile--normal')).toBe(true);
    expect(game.domReferences.toast.textContent).toContain('Picked up');
    expect(game.domReferences.toast.textContent).toContain('Lucky Clover');
  });

  it('picks up an item that is already stored on the tile instead of generating another', async () => {
    const waiting = new Item(ITEM_KINDS.STRIDE);
    const { game, world } = createStartedGame({
      random: () => 0.1,
      configureWorld: (targetWorld) => placeItemTile(targetWorld, 1, 0, [waiting]),
    });

    await pressKeyAndSettle('d');

    expect(game.player.inventory).toEqual([waiting]);
    expect(game.player.inventory[0].kind).toBe('stride');
    expect(world.getLocation(1, 0).items).toEqual([]);
    expect(game.stats.itemsCollected).toBe(1);
  });

  it('asks before replacing on a full inventory and leaves the item on the tile when declined', async () => {
    const dialog = createDialogMock({ confirmResult: false });
    const waiting = new Item(ITEM_KINDS.JUMP);
    const { game, world } = createStartedGame({
      dialog,
      configureWorld: (targetWorld) => placeItemTile(targetWorld, 1, 0, [waiting]),
    });
    addItems(game, Array.from({ length: 8 }, () => ITEM_KINDS.MEDKIT));

    await pressKeyAndSettle('d');

    const location = world.getLocation(1, 0);
    expect(dialog.confirm).toHaveBeenCalledTimes(1);
    expect(dialog.confirm.mock.calls[0][0].title).toBe('Inventory Full');
    expect(dialog.confirm.mock.calls[0][0].message).toContain('Jump');
    expect(dialog.choose).not.toHaveBeenCalled();
    expect(game.player.inventory).toHaveLength(8);
    expect(game.player.inventory.every((item) => item.kind === 'medkit')).toBe(true);
    expect(location.items).toEqual([waiting]);
    expect(location.tileType).toBe(TILE_TYPES.ITEM_TILE);
    expect(game.stats.itemsCollected).toBe(0);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS - 1);
    expect(game.domReferences.toast.textContent).toContain('stays on the tile');
  });

  it('replaces the chosen old item after confirmation and clears the item tile', async () => {
    const dialog = createDialogMock({ confirmResult: true, chooseResult: 2 });
    const waiting = new Item(ITEM_KINDS.JUMP);
    const { game, world } = createStartedGame({
      dialog,
      configureWorld: (targetWorld) => placeItemTile(targetWorld, 1, 0, [waiting]),
    });
    addItems(game, Array.from({ length: 8 }, () => ITEM_KINDS.MEDKIT));

    await pressKeyAndSettle('d');

    const location = world.getLocation(1, 0);
    expect(dialog.confirm).toHaveBeenCalledTimes(1);
    expect(dialog.choose).toHaveBeenCalledTimes(1);
    const chooseOptions = dialog.choose.mock.calls[0][0];
    expect(chooseOptions.title).toBe('Choose an Item to Discard');
    expect(chooseOptions.choices).toHaveLength(8);
    expect(chooseOptions.choices[2].label).toContain('Medkit');
    expect(game.player.inventory).toHaveLength(8);
    expect(game.player.inventory[2]).toBe(waiting);
    expect(game.player.inventory.filter((item) => item.kind === 'medkit')).toHaveLength(7);
    expect(game.player.inventory.filter((item) => item.kind === 'jump')).toHaveLength(1);
    expect(location.items).toEqual([]);
    expect(location.tileType).toBe(TILE_TYPES.NORMAL);
    expect(game.stats.itemsCollected).toBe(1);
    expect(game.player.actionPoints).toBe(INITIAL_ACTION_POINTS - 1);
    expect(game.domReferences.inventoryCount.textContent).toBe('8 / 8');
    expect(game.domReferences.toast.textContent).toContain('Picked up');
    expect(game.domReferences.toast.textContent).toContain('Jump');
  });

  it('keeps the item on the tile when replacement is confirmed but no slot is chosen', async () => {
    const dialog = createDialogMock({ confirmResult: true, chooseResult: null });
    const waiting = new Item(ITEM_KINDS.STRIDE);
    const { game, world } = createStartedGame({
      dialog,
      configureWorld: (targetWorld) => placeItemTile(targetWorld, 1, 0, [waiting]),
    });
    addItems(game, Array.from({ length: 8 }, () => ITEM_KINDS.MEDKIT));

    await pressKeyAndSettle('d');

    expect(dialog.confirm).toHaveBeenCalledTimes(1);
    expect(dialog.choose).toHaveBeenCalledTimes(1);
    expect(game.player.inventory).toHaveLength(8);
    expect(game.player.inventory.every((item) => item.kind === 'medkit')).toBe(true);
    expect(world.getLocation(1, 0).items).toEqual([waiting]);
    expect(world.getLocation(1, 0).tileType).toBe(TILE_TYPES.ITEM_TILE);
    expect(game.stats.itemsCollected).toBe(0);
    expect(game.domReferences.toast.textContent).toContain('stays on the tile');
  });
});

describe('Game dialogs, fullscreen and teardown', () => {
  it('uses the in-page dialog by default for confirm, choice, cancel and Escape', async () => {
    const world = createTestWorld();
    const game = newGame({ worldFactory: () => world });
    game.startGame();

    const confirmPromise = game.openConfirmDialog({
      title: 'Test Confirm',
      message: 'Continue the adventure?',
      confirmLabel: 'Continue',
      cancelLabel: 'Back',
    });
    expect(game.domReferences.dialogLayer.hidden).toBe(false);
    expect(game.domReferences.dialogTitle.textContent).toBe('Test Confirm');
    expect(game.domReferences.dialogMessage.textContent).toBe('Continue the adventure?');
    expect(game.domReferences.dialogConfirm.textContent).toBe('Continue');
    expect(game.domReferences.dialogCancel.textContent).toBe('Back');
    expect(game.domReferences.dialogChoices.hidden).toBe(true);
    expect(game.activeModal).not.toBeNull();

    game.domReferences.dialogConfirm.click();
    await expect(confirmPromise).resolves.toBe(true);
    expect(game.domReferences.dialogLayer.hidden).toBe(true);
    expect(game.activeModal).toBeNull();

    const choicePromise = game.openChoiceDialog({
      title: 'Choose an Item',
      choices: [
        { label: 'A', description: 'First item', value: 0 },
        { label: 'B', description: 'Second item', value: 1 },
      ],
      cancelLabel: 'Cancel selection',
    });
    const choices = game.domReferences.dialogChoices.querySelectorAll('[data-dialog-choice]');
    expect(choices).toHaveLength(2);
    expect(game.domReferences.dialogConfirm.hidden).toBe(true);
    expect(game.domReferences.dialogChoices.hidden).toBe(false);
    choices[1].click();
    await expect(choicePromise).resolves.toBe(1);

    const cancelPromise = game.openConfirmDialog();
    game.domReferences.dialogCancel.click();
    await expect(cancelPromise).resolves.toBe(false);

    const escapePromise = game.openConfirmDialog();
    await pressKeyAndSettle('Escape');
    await expect(escapePromise).resolves.toBe(false);
    expect(game.activeModal).toBeNull();
    expect(game.isPaused).toBe(false);
    expect(game.domReferences.dialogLayer.hidden).toBe(true);
  });

  it('toggles fullscreen through the buttons and the browser Fullscreen API', async () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(document, 'fullscreenElement');
    let fullscreenElement = null;
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    });
    cleanups.push(() => {
      if (originalDescriptor) {
        Object.defineProperty(document, 'fullscreenElement', originalDescriptor);
      } else {
        delete document.fullscreenElement;
      }
    });

    const game = newGame();
    const requestFullscreen = vi.fn().mockImplementation(async () => {
      fullscreenElement = game.domReferences.app;
    });
    const exitFullscreen = vi.fn().mockImplementation(async () => {
      fullscreenElement = null;
    });
    game.domReferences.app.requestFullscreen = requestFullscreen;
    document.exitFullscreen = exitFullscreen;
    game.updateFullscreenButtons();

    expect(game.domReferences.fullscreenEnter.hidden).toBe(false);
    expect(game.domReferences.fullscreenExit.hidden).toBe(true);

    game.domReferences.fullscreenEnter.click();
    await flushAsyncWork();

    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    game.updateFullscreenButtons();
    expect(game.domReferences.fullscreenEnter.hidden).toBe(true);
    expect(game.domReferences.fullscreenExit.hidden).toBe(false);

    game.domReferences.fullscreenExit.click();
    await flushAsyncWork();

    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    game.updateFullscreenButtons();
    expect(game.domReferences.fullscreenEnter.hidden).toBe(false);
    expect(game.domReferences.fullscreenExit.hidden).toBe(true);
  });

  it('shows a toast instead of throwing when Fullscreen API calls are unavailable', async () => {
    const game = newGame();
    game.domReferences.app.requestFullscreen = undefined;

    await game.enterFullscreen();
    expect(game.domReferences.toast.hidden).toBe(false);
    expect(game.domReferences.toast.textContent).toContain('does not allow entering fullscreen');

    await game.exitFullscreen();
    expect(game.domReferences.toast.textContent).toContain('does not allow entering fullscreen');
    expect(game.gameState).toBe('ready');
  });

  it('destroy() removes listeners, clears timers and resolves open dialogs', async () => {
    const { game } = createStartedGame();
    const modalPromise = game.openConfirmDialog({ title: 'Destroy Test' });
    const beforeDestroy = game.player.actionPoints;
    const requestFullscreen = vi.fn().mockResolvedValue();
    game.domReferences.app.requestFullscreen = requestFullscreen;

    game.destroy();
    await expect(modalPromise).resolves.toBe(false);

    game.domReferences.fullscreenEnter.click();
    await pressKeyAndSettle('d');
    await flushAsyncWork();

    expect(requestFullscreen).not.toHaveBeenCalled();
    expect(game.player.x).toBe(0);
    expect(game.player.actionPoints).toBe(beforeDestroy);
    expect(game.gameState).toBe('playing');
    expect(game.domReferences.toast.hidden).toBe(true);
    expect(game.domReferences.dialogLayer.hidden).toBe(true);
    expect(game.isPaused).toBe(false);
    expect(game.activeModal).toBeNull();
  });
});
