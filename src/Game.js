/**
 * Game controller module: owns state transitions, input handling, movement and item resolution, view updates, and in-run restarts.
 */
import World from './World.js';
import Player from './Player.js';
import Item, { ITEM_KINDS } from './Item.js';
import { TILE_TYPES, TILE_DESCRIPTIONS } from './Location.js';

const KEY_DIRECTIONS = new Map([
  ['w', { dx: 0, dy: -1 }],
  ['arrowup', { dx: 0, dy: -1 }],
  ['s', { dx: 0, dy: 1 }],
  ['arrowdown', { dx: 0, dy: 1 }],
  ['a', { dx: -1, dy: 0 }],
  ['arrowleft', { dx: -1, dy: 0 }],
  ['d', { dx: 1, dy: 0 }],
  ['arrowright', { dx: 1, dy: 0 }],
]);

// Stride: all eight surrounding cells.
const STRIDE_OFFSETS = Object.freeze([
  [-1, -1], [0, -1], [1, -1],
  [-1, 0], [1, 0],
  [-1, 1], [0, 1], [1, 1],
]);

// Jump: the eight surrounding cells plus four cells two steps away on the cardinal axes (12 total).
const JUMP_OFFSETS = Object.freeze([
  ...STRIDE_OFFSETS,
  [-2, 0], [2, 0], [0, -2], [0, 2],
]);

// Lucky clover: the four orthogonally adjacent cells.
const CLOVER_OFFSETS = Object.freeze([
  [0, -1], [1, 0], [0, 1], [-1, 0],
]);

const TARGET_OFFSETS = Object.freeze({
  [ITEM_KINDS.STRIDE]: STRIDE_OFFSETS,
  [ITEM_KINDS.JUMP]: JUMP_OFFSETS,
  [ITEM_KINDS.CLOVER]: CLOVER_OFFSETS,
});

const TILE_CLASS_NAMES = Object.freeze({
  [TILE_TYPES.WALL]: 'tile--wall',
  [TILE_TYPES.ITEM_TILE]: 'tile--itemTile',
  [TILE_TYPES.START]: 'tile--start',
  [TILE_TYPES.HAZARD]: 'tile--hazard',
  [TILE_TYPES.GOAL]: 'tile--goal',
  [TILE_TYPES.NORMAL]: 'tile--normal',
});

const TILE_LABELS = Object.freeze({
  [TILE_TYPES.WALL]: 'Wall',
  [TILE_TYPES.ITEM_TILE]: 'Item Tile',
  [TILE_TYPES.START]: 'Start',
  [TILE_TYPES.HAZARD]: 'Hazard Tile',
  [TILE_TYPES.GOAL]: 'Goal',
  [TILE_TYPES.NORMAL]: 'Normal Floor',
});

const TOAST_DURATION_MS = 3000;
const SHAKE_DURATION_MS = 520;

/**
 * Game controller: owns game state, input gating, view updates, dialogs, animations and end screens.
 *
 * Tile graphics are CSS classes (not images). AI art prompts for every tile asset live in index.html
 * above the board and in style.css next to each `.tile--*` rule.
 */
export default class Game {
  /**
   * @param {{
   *   document?: Document,
   *   random?: () => number,
   *   dialog?: { confirm?: Function, choose?: Function },
   *   worldFactory?: () => World
   * }} [options]
   */
  constructor({
    document: documentRef = globalThis.document,
    random = Math.random,
    dialog = null,
    worldFactory = null,
  } = {}) {
    if (!documentRef) {
      throw new Error('Game requires a DOM document.');
    }

    this.document = documentRef;
    this.random = typeof random === 'function' ? random : Math.random;
    this.worldFactory = typeof worldFactory === 'function'
      ? worldFactory
      : () => new World({ random: this.random });

    // Required public state. gameState is always one of: ready / playing / win / lose.
    this.gameState = 'ready';
    this.world = null;
    this.player = null;
    this.domReferences = this.collectDomReferences();

    // Optional dialog adapter; defaults to the custom in-page modal.
    this.dialog = dialog ?? this.createDomDialog();

    this.selection = null;
    this.isPaused = false;
    this.isResolving = false;
    this.activeModal = null;
    this.stats = this.createStats();
    this.toastTimer = null;
    this.shakeTimer = null;

    this.boundHandlers = {};
    this.bindEvents();
    this.updateView();
  }

  /**
   * Cache every DOM node used by the view layer.
   * @returns {object}
   */
  collectDomReferences() {
    const byId = (id) => {
      const element = this.document.getElementById(id);
      if (!element) {
        throw new Error(`Missing required DOM element: #${id}`);
      }
      return element;
    };

    return {
      app: byId('app'),
      screenWelcome: byId('screen-welcome'),
      screenGame: byId('screen-game'),
      screenEnd: byId('screen-end'),
      startButton: byId('start-button'),
      restartButton: byId('restart-button'),
      restartRunButton: byId('restart-run-button'),
      restartPauseButton: byId('restart-pause-button'),
      fullscreenEnter: byId('fullscreen-enter'),
      fullscreenExit: byId('fullscreen-exit'),
      board: byId('board'),
      boardTiles: byId('board-tiles'),
      playerToken: byId('player-token'),
      inventory: byId('inventory'),
      inventoryCount: byId('inventory-count'),
      turnHint: byId('turn-hint'),
      apPanel: byId('ap-panel'),
      actionPoints: byId('action-points'),
      pauseOverlay: byId('pause-overlay'),
      resumeButton: byId('resume-button'),
      toast: byId('toast'),
      dialogLayer: byId('dialog-layer'),
      dialogTitle: byId('dialog-title'),
      dialogMessage: byId('dialog-message'),
      dialogChoices: byId('dialog-choices'),
      dialogConfirm: byId('dialog-confirm'),
      dialogCancel: byId('dialog-cancel'),
      endKicker: byId('end-kicker'),
      endTitle: byId('end-title'),
      endMessage: byId('end-message'),
      endStats: byId('end-stats'),
    };
  }

  /**
   * Attach DOM listeners once. Handlers are arrow functions so `this` stays bound.
   */
  bindEvents() {
    const refs = this.domReferences;

    this.boundHandlers = {
      startClick: () => {
        if (this.gameState === 'ready') {
          this.startGame();
        }
      },
      restartClick: () => {
        if (this.gameState === 'win' || this.gameState === 'lose') {
          this.startGame();
        }
      },
      restartDuringRun: () => {
        this.restartGame();
      },
      resumeClick: () => {
        this.setPaused(false);
      },
      enterFullscreen: () => {
        this.enterFullscreen();
      },
      exitFullscreen: () => {
        this.exitFullscreen();
      },
      fullscreenChange: () => this.updateFullscreenButtons(),
      keydown: (event) => this.handleKeydown(event),
      boardClick: (event) => {
        this.handleBoardClick(event).catch((error) => this.reportActionError(error));
      },
      inventoryClick: (event) => this.handleInventoryClick(event),
      dialogConfirm: () => this.handleDialogConfirm(),
      dialogCancel: () => this.handleDialogCancel(),
      dialogChoice: (event) => this.handleDialogChoice(event),
      dialogBackdrop: (event) => {
        if (event.target === refs.dialogLayer) {
          this.handleDialogCancel();
        }
      },
    };

    refs.startButton.addEventListener('click', this.boundHandlers.startClick);
    refs.restartButton.addEventListener('click', this.boundHandlers.restartClick);
    refs.restartRunButton.addEventListener('click', this.boundHandlers.restartDuringRun);
    refs.restartPauseButton.addEventListener('click', this.boundHandlers.restartDuringRun);
    refs.resumeButton.addEventListener('click', this.boundHandlers.resumeClick);
    refs.fullscreenEnter.addEventListener('click', this.boundHandlers.enterFullscreen);
    refs.fullscreenExit.addEventListener('click', this.boundHandlers.exitFullscreen);
    refs.board.addEventListener('click', this.boundHandlers.boardClick);
    refs.inventory.addEventListener('click', this.boundHandlers.inventoryClick);
    refs.dialogConfirm.addEventListener('click', this.boundHandlers.dialogConfirm);
    refs.dialogCancel.addEventListener('click', this.boundHandlers.dialogCancel);
    refs.dialogChoices.addEventListener('click', this.boundHandlers.dialogChoice);
    refs.dialogLayer.addEventListener('click', this.boundHandlers.dialogBackdrop);
    this.document.addEventListener('keydown', this.boundHandlers.keydown);
    this.document.addEventListener('fullscreenchange', this.boundHandlers.fullscreenChange);
  }

  /**
   * Remove all listeners and timers. Useful for tests and for tearing the game down.
   */
  destroy() {
    const refs = this.domReferences;
    const handlers = this.boundHandlers;

    refs.startButton.removeEventListener('click', handlers.startClick);
    refs.restartButton.removeEventListener('click', handlers.restartClick);
    refs.restartRunButton.removeEventListener('click', handlers.restartDuringRun);
    refs.restartPauseButton.removeEventListener('click', handlers.restartDuringRun);
    refs.resumeButton.removeEventListener('click', handlers.resumeClick);
    refs.fullscreenEnter.removeEventListener('click', handlers.enterFullscreen);
    refs.fullscreenExit.removeEventListener('click', handlers.exitFullscreen);
    refs.board.removeEventListener('click', handlers.boardClick);
    refs.inventory.removeEventListener('click', handlers.inventoryClick);
    refs.dialogConfirm.removeEventListener('click', handlers.dialogConfirm);
    refs.dialogCancel.removeEventListener('click', handlers.dialogCancel);
    refs.dialogChoices.removeEventListener('click', handlers.dialogChoice);
    refs.dialogLayer.removeEventListener('click', handlers.dialogBackdrop);
    this.document.removeEventListener('keydown', handlers.keydown);
    this.document.removeEventListener('fullscreenchange', handlers.fullscreenChange);

    this.clearTimers();
    this.hideToast();
    this.cancelActiveModal();
  }

  /**
   * @returns {object} Fresh statistics for a run.
   */
  createStats() {
    return {
      moves: 0,
      itemsCollected: 0,
      medkitsUsed: 0,
      cloversUsed: 0,
      diceRolls: 0,
      hazardsFailed: 0,
    };
  }

  /* ======================================================================
   * Required Game API
   * ==================================================================== */

  /**
   * Reset state, create a fresh world and player, then show the game screen.
   * @returns {void}
   */
  startGame() {
    this.clearTimers();
    this.hideToast();
    this.cancelActiveModal();

    this.world = this.worldFactory();
    const start = this.world?.startLocation ?? null;
    const goal = this.world?.goalLocation ?? null;
    if (!start || !goal) {
      throw new Error('Game.startGame requires a world with a start and a goal.');
    }

    this.player = new Player({ x: start.x, y: start.y });
    this.gameState = 'playing';
    this.isPaused = false;
    this.isResolving = false;
    this.selection = null;
    this.stats = this.createStats();

    this.updateView();
    this.showToast('Goal: reach the exit with at least 1 action point.');
  }

  /**
   * Restart the current run from the game screen. Pausing is allowed; an ongoing
   * hazard resolution or an open dialog blocks it.
   * @returns {boolean} Whether a fresh run was started.
   */
  restartGame() {
    if (this.gameState !== 'playing' || this.isResolving || this.activeModal) {
      return false;
    }

    this.startGame();
    this.showToast('The run has restarted.');
    return true;
  }

  /**
   * Refresh the visible screen: map, action-point readout, inventory, selection highlights,
   * pause overlay, end screen and fullscreen buttons. No inline styles are written here.
   * @returns {void}
   */
  updateView() {
    const refs = this.domReferences;
    refs.app.dataset.gameState = this.gameState;

    refs.screenWelcome.hidden = this.gameState !== 'ready';
    refs.screenGame.hidden = this.gameState !== 'playing';
    refs.screenEnd.hidden = !(this.gameState === 'win' || this.gameState === 'lose');
    refs.restartRunButton.hidden = this.gameState !== 'playing';

    if (this.gameState === 'playing') {
      this.renderBoard();
      this.renderPlayerToken();
      this.renderHud();
      this.renderInventory();
      refs.pauseOverlay.hidden = !this.isPaused;
      refs.screenGame.classList.toggle('is-paused', this.isPaused);
    } else if (this.gameState === 'win' || this.gameState === 'lose') {
      this.renderEndScreen();
      refs.pauseOverlay.hidden = true;
      refs.screenGame.classList.remove('is-paused');
    } else {
      refs.pauseOverlay.hidden = true;
      refs.screenGame.classList.remove('is-paused');
    }

    this.updateFullscreenButtons();
  }

  /**
   * Evaluate win/loss conditions.
   * @returns {'win' | 'lose' | null}
   */
  checkWinCondition() {
    if (!this.player || !this.world) {
      return null;
    }

    if (this.player.actionPoints <= 0) {
      return 'lose';
    }

    const goal = this.world.goalLocation;
    if (!goal) {
      return null;
    }

    if (this.player.x === goal.x && this.player.y === goal.y && this.player.actionPoints >= 1) {
      return 'win';
    }

    return null;
  }

  /**
   * Move from playing to win/lose and show the shared result screen.
   * @param {'win' | 'lose' | null} [result] Optional explicit result; inferred when omitted.
   * @returns {void}
   */
  endGame(result = null) {
    if (this.gameState !== 'playing') {
      return;
    }

    const outcome = result ?? this.checkWinCondition();
    if (outcome !== 'win' && outcome !== 'lose') {
      return;
    }

    this.gameState = outcome;
    this.isPaused = false;
    this.isResolving = false;
    this.selection = null;
    this.hideToast();
    this.updateView();
  }

  /* ======================================================================
   * View rendering
   * ==================================================================== */

  /**
   * Render the 10x10 DOM tile buttons. The CSS class on each button selects its tile graphic.
   * @returns {void}
   */
  renderBoard() {
    if (!this.world || !this.player) {
      return;
    }

    const targetKeys = new Set(
      (this.selection?.targets ?? []).map((location) => `${location.x},${location.y}`),
    );

    const tiles = this.world.map.flatMap((row) => (
      row.map((location) => this.createTileElement(location, targetKeys))
    ));

    this.domReferences.boardTiles.replaceChildren(...tiles);
  }

  /**
   * @param {import('./Location.js').default} location
   * @param {Set<string>} targetKeys
   * @returns {HTMLButtonElement}
   */
  createTileElement(location, targetKeys) {
    const button = this.document.createElement('button');
    const key = `${location.x},${location.y}`;
    const isTarget = targetKeys.has(key);
    const isCurrent = this.player.x === location.x && this.player.y === location.y;

    button.type = 'button';
    button.className = `tile ${TILE_CLASS_NAMES[location.tileType] ?? 'tile--normal'}`;
    button.dataset.tileX = String(location.x);
    button.dataset.tileY = String(location.y);
    button.dataset.tileType = location.tileType;
    button.tabIndex = -1;

    if (isTarget) {
      button.classList.add('tile--highlighted');
    }
    if (isCurrent) {
      button.classList.add('tile--occupied');
    }

    const label = TILE_LABELS[location.tileType] ?? 'Tile';
    button.setAttribute(
      'aria-label',
      `${label}, row ${location.y + 1}, column ${location.x + 1}${isTarget ? ', reachable' : ''}`,
    );

    return button;
  }

  /**
   * The player token persists across renders so its CSS transform transition animates each move.
   * @returns {void}
   */
  renderPlayerToken() {
    if (!this.player) {
      return;
    }
    const token = this.domReferences.playerToken;
    token.dataset.x = String(this.player.x);
    token.dataset.y = String(this.player.y);
  }

  /**
   * Update the large action-point number and the one-line hint.
   * @returns {void}
   */
  renderHud() {
    if (!this.player) {
      return;
    }
    const refs = this.domReferences;
    const points = Math.max(0, this.player.actionPoints);
    refs.actionPoints.textContent = String(points);
    refs.apPanel.classList.toggle('ap-panel--low', points <= 5);
    refs.turnHint.textContent = this.getHintText();
  }

  /**
   * @returns {string}
   */
  getHintText() {
    if (this.selection?.locked) {
      return 'Lucky Clover active: click a highlighted tile to move for free (no action points).';
    }
    if (this.selection) {
      return 'Item active: click a highlighted tile to move (costs 1 action point).';
    }
    return 'WASD / Arrow keys to move · Click an inventory item to use it';
  }

  /**
   * Render exactly maxInventory slots, each clickable when it holds an item.
   * @returns {void}
   */
  renderInventory() {
    if (!this.player) {
      return;
    }
    const refs = this.domReferences;
    const { inventory, maxInventory } = this.player;
    const slots = Array.from({ length: maxInventory }, (_, index) => (
      this.createInventorySlot(index, inventory[index])
    ));

    refs.inventory.replaceChildren(...slots);
    refs.inventoryCount.textContent = `${inventory.length} / ${maxInventory}`;
    refs.inventory.classList.toggle('inventory--locked', Boolean(this.selection?.locked));
  }

  /**
   * @param {number} index
   * @param {import('./Item.js').default | undefined} item
   * @returns {HTMLButtonElement}
   */
  createInventorySlot(index, item) {
    const button = this.document.createElement('button');
    button.type = 'button';
    button.className = 'inventory-slot';
    button.dataset.inventoryIndex = String(index);

    if (!item) {
      button.classList.add('inventory-slot--empty');
      button.disabled = true;
      button.setAttribute('aria-label', `Empty inventory slot ${index + 1}`);
      return button;
    }

    button.classList.add('inventory-slot--filled', `inventory-slot--${item.kind}`);
    if (this.selection?.item === item && !this.selection.locked) {
      button.classList.add('inventory-slot--active');
    }
    button.setAttribute('aria-label', `Slot ${index + 1}: ${item.name}. ${item.description} Click to use.`);
    button.title = `${item.name}: ${item.description}`;

    const icon = this.document.createElement('span');
    icon.className = 'inventory-slot__icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = item.icon;

    const name = this.document.createElement('span');
    name.className = 'inventory-slot__name';
    name.textContent = item.name;

    button.append(icon, name);
    return button;
  }

  /**
   * Render win/lose result details.
   * @returns {void}
   */
  renderEndScreen() {
    if (!this.player) {
      return;
    }
    const refs = this.domReferences;
    const won = this.gameState === 'win';
    const points = Math.max(0, this.player.actionPoints);

    refs.screenEnd.dataset.outcome = this.gameState;
    refs.endKicker.textContent = won ? 'Adventure Won' : 'Adventure Failed';
    refs.endTitle.textContent = won ? 'You reached the goal!' : 'Out of Action Points';
    refs.endMessage.textContent = won
      ? `You left the ruin with ${points} action points remaining. The goal is yours.`
      : 'The ruin does not wait for weary travelers. Next time, leave some margin for danger.';

    const usedItems = [this.stats.cloversUsed, this.stats.medkitsUsed]
      .reduce((total, count) => total + count, 0);

    const entries = [
      { label: 'Action Points Left', value: points },
      { label: 'Moves', value: this.stats.moves },
      { label: 'Items Collected', value: this.stats.itemsCollected },
      { label: 'Items Used', value: usedItems },
      { label: 'Dice Rolls', value: this.stats.diceRolls },
    ];

    const statElements = entries.map(({ label, value }) => {
      const wrapper = this.document.createElement('div');
      wrapper.className = 'end-stat';

      const labelElement = this.document.createElement('span');
      labelElement.className = 'end-stat__label';
      labelElement.textContent = label;

      const valueElement = this.document.createElement('strong');
      valueElement.className = 'end-stat__value';
      valueElement.textContent = String(value);

      wrapper.append(labelElement, valueElement);
      return wrapper;
    });

    refs.endStats.replaceChildren(...statElements);
  }

  /**
   * Toggle fullscreen buttons. Fullscreen state is never gated by gameState.
   * @returns {void}
   */
  updateFullscreenButtons() {
    const isFullscreen = Boolean(this.document.fullscreenElement);
    this.domReferences.fullscreenEnter.hidden = isFullscreen;
    this.domReferences.fullscreenExit.hidden = !isFullscreen;
  }

  /* ======================================================================
   * Input handling and movement
   * ==================================================================== */

  /**
   * Gameplay input is accepted only while the game is playing, unpaused, not resolving a move,
   * and not waiting for a modal answer.
   * @returns {boolean}
   */
  canAcceptGameplayInput() {
    return this.gameState === 'playing'
      && !this.isPaused
      && !this.isResolving
      && !this.activeModal
      && Boolean(this.player);
  }

  /**
   * Global keydown handler. ESC pauses/resumes, or cancels an open dialog.
   * @param {KeyboardEvent} event
   * @returns {void}
   */
  handleKeydown(event) {
    const key = typeof event.key === 'string' ? event.key.toLowerCase() : '';

    if (key === 'escape') {
      if (this.activeModal) {
        event.preventDefault();
        this.cancelActiveModal();
        return;
      }
      if (this.gameState === 'playing') {
        event.preventDefault();
        this.togglePause();
      }
      return;
    }

    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    const direction = KEY_DIRECTIONS.get(key);
    if (!direction || !this.canAcceptGameplayInput()) {
      return;
    }

    event.preventDefault();
    if (event.repeat) {
      return;
    }

    if (this.selection) {
      this.showToast('Click a highlighted tile, or click the active item again to cancel.');
      return;
    }

    this.handleDirectionalMove(direction.dx, direction.dy).catch((error) => {
      this.reportActionError(error);
    });
  }

  /**
   * Move one orthonormal step via WASD/arrow input.
   * @param {number} dx
   * @param {number} dy
   * @returns {Promise<void>}
   */
  async handleDirectionalMove(dx, dy) {
    if (!this.canAcceptGameplayInput()) {
      return;
    }
    if (this.selection) {
      this.showToast('Click a highlighted tile, or click the active item again to cancel.');
      return;
    }

    const target = this.world.getLocation(this.player.x + dx, this.player.y + dy);
    if (!target) {
      this.showToast('The edge of the map blocks the way.');
      return;
    }
    if (target.tileType === TILE_TYPES.WALL) {
      this.showToast('A wall blocks the way.');
      return;
    }

    await this.moveToLocation(target, { actionCost: 1, consumedItem: null });
  }

  /**
   * Handle a click on the board. Only highlighted targets are actionable.
   * @param {MouseEvent} event
   * @returns {Promise<void>}
   */
  async handleBoardClick(event) {
    if (!this.canAcceptGameplayInput() || !this.selection) {
      return;
    }

    const tileElement = event.target?.closest?.('.tile');
    if (!tileElement) {
      return;
    }

    const x = Number(tileElement.dataset.tileX);
    const y = Number(tileElement.dataset.tileY);
    const target = this.selection.targets.find((location) => location.x === x && location.y === y);
    if (!target) {
      return;
    }

    const { actionCost, item } = this.selection;
    await this.moveToLocation(target, { actionCost, consumedItem: item });
  }

  /**
   * Handle a click on an inventory slot.
   * @param {MouseEvent} event
   * @returns {void}
   */
  handleInventoryClick(event) {
    if (!this.canAcceptGameplayInput() || !this.player) {
      return;
    }
    const slot = event.target?.closest?.('[data-inventory-index]');
    if (!slot) {
      return;
    }
    const index = Number(slot.dataset.inventoryIndex);
    const item = this.player.inventory[index];
    if (item) {
      this.useInventoryItem(item);
    }
  }

  /**
   * Core movement pipeline shared by keyboard moves, stride, jump and clover relocation.
   * Order: consume item -> pay AP -> move -> check AP/goal -> resolve landing tile.
   *
   * @param {import('./Location.js').default} target
   * @param {{ actionCost?: number, consumedItem?: import('./Item.js').default | null }} [options]
   * @returns {Promise<void>}
   */
  async moveToLocation(target, { actionCost = 1, consumedItem = null } = {}) {
    if (!this.canAcceptGameplayInput()) {
      return;
    }
    if (!target || target.tileType === TILE_TYPES.WALL) {
      return;
    }

    this.isResolving = true;
    this.selection = null;

    try {
      if (consumedItem) {
        const removed = this.player.useItem(consumedItem);
        if (!removed) {
          this.showToast('That item is no longer in your inventory.');
          this.updateView();
          return;
        }
      }

      if (actionCost > 0) {
        this.player.spendActionPoints(actionCost);
      }

      this.player.move(target.x, target.y);
      this.stats.moves += 1;
      this.updateView();

      const outcome = this.checkWinCondition();
      if (outcome === 'win' || outcome === 'lose') {
        this.endGame(outcome);
        return;
      }

      await this.resolveLanding(target);
    } finally {
      this.isResolving = false;
    }
  }

  /**
   * Resolve the tile the player just entered. Generated maps never mix item and hazard tiles;
   * the guards keep menu and end transitions safe if a fixture does.
   * @param {import('./Location.js').default} location
   * @returns {Promise<void>}
   */
  async resolveLanding(location) {
    if (!location || this.gameState !== 'playing') {
      return;
    }

    if (location.tileType === TILE_TYPES.ITEM_TILE) {
      await this.resolveItemTile(location);
    }
    if (this.gameState !== 'playing') {
      return;
    }
    if (location.tileType === TILE_TYPES.HAZARD) {
      await this.resolveHazardTile(location);
    }
  }

  /**
   * Produce (lazily) an item for an item tile, then add it to the inventory.
   * If the player declines a full-inventory replacement, the item stays on the tile.
   * @param {import('./Location.js').default} location
   * @returns {Promise<void>}
   */
  async resolveItemTile(location) {
    let newItem = location.items[0];
    if (!newItem) {
      newItem = Item.createRandom(this.random);
      location.items.push(newItem);
    }

    let picked = false;
    if (!this.player.isInventoryFull()) {
      picked = this.player.pickItem(newItem);
    } else {
      picked = await this.player.handleInventoryFull(newItem, {
        confirmReplace: (incomingItem) => this.dialog.confirm({
          title: 'Inventory Full',
          message: `Your inventory holds up to ${this.player.maxInventory} items. Discard an existing item to make room for "${incomingItem.name}"?`,
          confirmLabel: 'Discard & Replace',
          cancelLabel: 'Not Now',
        }),
        chooseSlot: (inventory, incomingItem) => this.dialog.choose({
          title: 'Choose an Item to Discard',
          message: `Choose an item to discard to make room for "${incomingItem.name}".`,
          choices: inventory.map((item, index) => ({
            label: `Slot ${index + 1} · ${item.name}`,
            description: item.description,
            value: index,
          })),
          cancelLabel: 'Keep Current Items',
        }),
      });
    }

    if (!picked) {
      this.updateView();
      this.showToast(`No item was replaced. "${newItem.name}" stays on the tile.`);
      return;
    }

    location.items = [];
    location.tileType = TILE_TYPES.NORMAL;
    location.description = TILE_DESCRIPTIONS[TILE_TYPES.NORMAL];
    this.stats.itemsCollected += 1;

    this.updateView();
    this.playPickupAnimation(location.x, location.y);
    this.showToast(`Picked up "${newItem.name}": ${newItem.description}`);
  }

  /**
   * Ask about the lucky clover (when owned), otherwise roll the hazard die.
   * @param {import('./Location.js').default} location
   * @returns {Promise<void>}
   */
  async resolveHazardTile(location) {
    const hazard = location.hazards[0];
    if (!hazard) {
      return;
    }

    const clover = this.player.inventory.find((item) => item.kind === ITEM_KINDS.CLOVER);
    if (clover) {
      const useClover = await this.dialog.confirm({
        title: 'Hazard Tile',
        message: `You stepped on "${hazard.name}". A die roll below 3 costs 3 action points. Use Lucky Clover to skip this roll and move for free?`,
        confirmLabel: 'Use Lucky Clover',
        cancelLabel: 'Take the Roll',
      });

      if (useClover) {
        this.player.useItem(clover);
        this.stats.cloversUsed += 1;
        this.showToast('Lucky Clover active: this hazard roll is blocked.');
        this.updateView();

        const action = clover.actions.get('activate');
        if (typeof action === 'function') {
          action({ game: this, player: this.player, item: clover });
        } else {
          this.activateCloverRelocation();
        }
        return;
      }
    }

    const result = hazard.applyDanger(this.player);
    this.stats.diceRolls += 1;
    if (!result.safe) {
      this.stats.hazardsFailed += 1;
    }

    this.updateView();
    if (!result.safe) {
      this.playShake();
    }
    this.showToast(result.safe
      ? `Rolled ${result.roll}: safe.`
      : `Rolled ${result.roll}: action points -${result.damage}.`);

    if (!result.safe && this.player.actionPoints <= 0) {
      this.endGame('lose');
    }
  }

  /* ======================================================================
   * Item handling and target selection
   * ==================================================================== */

  /**
   * Use an inventory item (via click) or cancel its active targeting mode.
   * @param {import('./Item.js').default} item
   * @returns {void}
   */
  useInventoryItem(item) {
    if (!this.canAcceptGameplayInput() || !item || !this.player?.inventory.includes(item)) {
      return;
    }

    if (this.selection?.locked) {
      return;
    }

    if (this.selection?.item === item) {
      this.selection = null;
      this.updateView();
      this.showToast('Target selection cancelled.');
      return;
    }

    if (item.kind === ITEM_KINDS.CLOVER) {
      this.showToast('Lucky Clover is offered when you step on a hazard.');
      return;
    }

    if (this.selection) {
      this.selection = null;
      this.updateView();
    }

    if (item.kind === ITEM_KINDS.MEDKIT) {
      const action = item.actions.get('use');
      if (typeof action !== 'function') {
        return;
      }
      action({ game: this, player: this.player, item });
      this.player.useItem(item);
      this.stats.medkitsUsed += 1;
      this.updateView();
      this.showToast('Used Medkit: action points +3.');
      return;
    }

    const action = item.actions.get('activate');
    if (typeof action === 'function') {
      action({ game: this, player: this.player, item });
    }
  }

  /**
   * Activate stride/jump targeting. The item is consumed only when a highlighted target is clicked.
   * @param {import('./Item.js').default} item
   * @param {'stride' | 'jump'} mode
   * @returns {void}
   */
  activateItem(item, mode) {
    if (!this.player || !item || !this.player.inventory.includes(item)) {
      return;
    }
    if (this.selection?.locked) {
      return;
    }

    const offsets = TARGET_OFFSETS[mode];
    if (!offsets) {
      return;
    }

    const targets = this.getTargetLocations(offsets);
    if (targets.length === 0) {
      this.showToast('There are no walkable tiles in range.');
      return;
    }

    this.selection = {
      mode,
      item,
      actionCost: 1,
      targets,
      locked: false,
    };
    this.updateView();
    this.showToast(mode === ITEM_KINDS.STRIDE
      ? 'Stride active: click a highlighted tile (costs 1 action point).'
      : 'Jump active: click a highlighted tile (costs 1 action point).');
  }

  /**
   * After a clover immunity, highlight the four orthogonally adjacent non-wall cells.
   * The relocation costs 0 AP and the clover has already been consumed.
   * @returns {void}
   */
  activateCloverRelocation() {
    if (!this.player) {
      return;
    }

    const targets = this.getTargetLocations(CLOVER_OFFSETS);
    if (targets.length === 0) {
      this.selection = null;
      this.isResolving = false;
      this.updateView();
      this.showToast('No tile is available to land on. Lucky Clover lets you stay here safely.');
      return;
    }

    this.selection = {
      mode: ITEM_KINDS.CLOVER,
      item: null,
      actionCost: 0,
      targets,
      locked: true,
    };
    this.isResolving = false;
    this.updateView();
    this.showToast('Lucky Clover active: click a highlighted tile to move for free (no action points).');
  }

  /**
   * @param {ReadonlyArray<ReadonlyArray<number>>} offsets
   * @returns {import('./Location.js').default[]}
   */
  getTargetLocations(offsets) {
    if (!this.player || !this.world) {
      return [];
    }
    const { x, y } = this.player;
    return offsets
      .map(([dx, dy]) => this.world.getLocation(x + dx, y + dy))
      .filter((location) => location !== null && location.tileType !== TILE_TYPES.WALL);
  }

  /* ======================================================================
   * Pause, fullscreen, dialogs, animations and feedback
   * ==================================================================== */

  /**
   * Toggle pause with ESC. gameState stays "playing"; isPaused gates all gameplay input.
   * @returns {void}
   */
  togglePause() {
    if (this.gameState !== 'playing' || this.isResolving || this.activeModal) {
      return;
    }
    this.setPaused(!this.isPaused);
  }

  /**
   * @param {boolean} paused
   * @returns {void}
   */
  setPaused(paused) {
    if (this.gameState !== 'playing' || this.activeModal) {
      return;
    }
    const nextPaused = Boolean(paused);
    if (this.isPaused === nextPaused) {
      return;
    }
    this.isPaused = nextPaused;
    this.hideToast();
    this.updateView();
  }

  /**
   * Enter fullscreen on the app root using the browser Fullscreen API.
   * @returns {Promise<void>}
   */
  async enterFullscreen() {
    try {
      if (this.document.fullscreenElement) {
        return;
      }
      if (typeof this.domReferences.app.requestFullscreen !== 'function') {
        throw new Error('Fullscreen API is unavailable.');
      }
      await this.domReferences.app.requestFullscreen();
    } catch (error) {
      this.showToast('This browser or environment does not allow entering fullscreen.');
    }
  }

  /**
   * Exit fullscreen using the browser Fullscreen API.
   * @returns {Promise<void>}
   */
  async exitFullscreen() {
    try {
      if (!this.document.fullscreenElement) {
        return;
      }
      if (typeof this.document.exitFullscreen !== 'function') {
        throw new Error('Fullscreen API is unavailable.');
      }
      await this.document.exitFullscreen();
    } catch (error) {
      this.showToast('This browser or environment does not allow leaving fullscreen.');
    }
  }

  /**
   * Default dialog adapter backed by the in-page modal.
   * @returns {{ confirm: Function, choose: Function }}
   */
  createDomDialog() {
    return {
      confirm: (options) => this.openConfirmDialog(options),
      choose: (options) => this.openChoiceDialog(options),
    };
  }

  /**
   * Show a confirm/cancel dialog.
   * @param {{ title?: string, message?: string, confirmLabel?: string, cancelLabel?: string }} [options]
   * @returns {Promise<boolean>}
   */
  openConfirmDialog({
    title = 'Please Confirm',
    message = '',
    confirmLabel = 'OK',
    cancelLabel = 'Cancel',
  } = {}) {
    return new Promise((resolve) => {
      const refs = this.domReferences;
      this.activeModal = { kind: 'confirm', resolve, choices: [] };

      refs.dialogTitle.textContent = title;
      refs.dialogMessage.textContent = message;
      refs.dialogConfirm.textContent = confirmLabel;
      refs.dialogCancel.textContent = cancelLabel;
      refs.dialogChoices.hidden = true;
      refs.dialogChoices.replaceChildren();
      refs.dialogConfirm.hidden = false;
      refs.dialogCancel.hidden = false;
      refs.dialogLayer.hidden = false;
      refs.dialogConfirm.focus();
    });
  }

  /**
   * Show a dialog with custom choice buttons. Resolves with the chosen `value`, or null on cancel.
   * @param {{ title?: string, message?: string, choices?: Array<{ label: string, description?: string, value: * }>, cancelLabel?: string }} [options]
   * @returns {Promise<*>}
   */
  openChoiceDialog({
    title = 'Please Choose',
    message = '',
    choices = [],
    cancelLabel = 'Cancel',
  } = {}) {
    return new Promise((resolve) => {
      const refs = this.domReferences;
      this.activeModal = { kind: 'choice', resolve, choices };

      refs.dialogTitle.textContent = title;
      refs.dialogMessage.textContent = message;
      refs.dialogCancel.textContent = cancelLabel;
      refs.dialogConfirm.hidden = true;
      refs.dialogCancel.hidden = false;

      const choiceButtons = choices.map((choice, index) => {
        const button = this.document.createElement('button');
        button.type = 'button';
        button.className = 'dialog-choice';
        button.dataset.dialogChoice = String(index);

        const label = this.document.createElement('span');
        label.className = 'dialog-choice__label';
        label.textContent = choice.label ?? `Option ${index + 1}`;
        button.append(label);

        if (choice.description) {
          const description = this.document.createElement('span');
          description.className = 'dialog-choice__description';
          description.textContent = choice.description;
          button.append(description);
        }

        return button;
      });

      refs.dialogChoices.replaceChildren(...choiceButtons);
      refs.dialogChoices.hidden = choices.length === 0;
      refs.dialogLayer.hidden = false;

      const firstChoice = choiceButtons[0];
      if (firstChoice) {
        firstChoice.focus();
      } else {
        refs.dialogCancel.focus();
      }
    });
  }

  /**
   * Resolve the active modal. Only called by the default DOM dialog.
   * @param {*} result
   * @returns {void}
   */
  closeActiveModal(result) {
    const modal = this.activeModal;
    if (!modal) {
      return;
    }
    this.activeModal = null;
    const refs = this.domReferences;
    refs.dialogLayer.hidden = true;
    refs.dialogChoices.hidden = true;
    refs.dialogChoices.replaceChildren();
    modal.resolve(result);
  }

  /**
   * Cancel the active modal: confirm -> false, choice -> null.
   * @returns {void}
   */
  cancelActiveModal() {
    const modal = this.activeModal;
    if (!modal) {
      return;
    }
    this.closeActiveModal(modal.kind === 'confirm' ? false : null);
  }

  /**
   * @returns {void}
   */
  handleDialogConfirm() {
    if (this.activeModal?.kind === 'confirm') {
      this.closeActiveModal(true);
    }
  }

  /**
   * @returns {void}
   */
  handleDialogCancel() {
    this.cancelActiveModal();
  }

  /**
   * @param {MouseEvent} event
   * @returns {void}
   */
  handleDialogChoice(event) {
    if (!this.activeModal || this.activeModal.kind !== 'choice') {
      return;
    }
    const button = event.target?.closest?.('[data-dialog-choice]');
    if (!button) {
      return;
    }
    const choice = this.activeModal.choices[Number(button.dataset.dialogChoice)];
    if (choice) {
      this.closeActiveModal(choice.value);
    }
  }

  /**
   * Show a short-lived toast inside the game screen.
   * @param {string} message
   * @returns {void}
   */
  showToast(message) {
    if (!message) {
      return;
    }
    const toast = this.domReferences.toast;
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
    }
    toast.textContent = message;
    toast.hidden = false;
    this.toastTimer = setTimeout(() => {
      toast.hidden = true;
      this.toastTimer = null;
    }, TOAST_DURATION_MS);
  }

  /**
   * Hide the toast immediately.
   * @returns {void}
   */
  hideToast() {
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.domReferences.toast.hidden = true;
  }

  /**
   * Restart the page-shake animation class used when a hazard roll fails.
   * @returns {void}
   */
  playShake() {
    const app = this.domReferences.app;
    app.classList.remove('app--shake');
    app.classList.add('app--shake');
    if (this.shakeTimer !== null) {
      clearTimeout(this.shakeTimer);
    }
    this.shakeTimer = setTimeout(() => {
      app.classList.remove('app--shake');
      this.shakeTimer = null;
    }, SHAKE_DURATION_MS);
  }

  /**
   * Add the pickup blip class to the freshly rendered tile.
   * @param {number} x
   * @param {number} y
   * @returns {void}
   */
  playPickupAnimation(x, y) {
    const tile = this.domReferences.board.querySelector(
      `.tile[data-tile-x="${x}"][data-tile-y="${y}"]`,
    );
    if (!tile) {
      return;
    }
    tile.classList.remove('tile--pickup');
    tile.classList.add('tile--pickup');
    tile.addEventListener('animationend', () => {
      tile.classList.remove('tile--pickup');
    }, { once: true });
  }

  /**
   * Clear feedback timers and the shake class.
   * @returns {void}
   */
  clearTimers() {
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.shakeTimer !== null) {
      clearTimeout(this.shakeTimer);
      this.shakeTimer = null;
    }
    this.domReferences.app.classList.remove('app--shake');
  }

  /**
   * Surface unexpected async failures without leaving input permanently locked.
   * @param {Error} error
   * @returns {void}
   */
  reportActionError(error) {
    this.isResolving = false;
    // eslint-disable-next-line no-console
    console.error('Game action failed:', error);
    this.showToast('Something went wrong. Please restart the game.');
  }
}
