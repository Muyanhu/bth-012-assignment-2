/* Compatibility build: loaded when index.html is opened directly via file://. Sources live in src/; run npm run build:compat after changing the source. */
(() => {
  // src/Location.js
  var TILE_TYPES = Object.freeze({
    WALL: "wall",
    ITEM_TILE: "itemTile",
    START: "start",
    HAZARD: "hazard",
    GOAL: "goal",
    NORMAL: "normal"
  });
  var TILE_DESCRIPTIONS = Object.freeze({
    [TILE_TYPES.WALL]: "Wall: impassable; blocks normal movement and paths.",
    [TILE_TYPES.ITEM_TILE]: "Item tile: stepping here randomly yields a Medkit, Stride, Jump, or Lucky Clover.",
    [TILE_TYPES.START]: "Start: the adventure begins here.",
    [TILE_TYPES.HAZARD]: "Hazard tile: stepping here triggers a die roll; a result below 3 costs 3 action points.",
    [TILE_TYPES.GOAL]: "Goal: arrive with at least 1 action point to win.",
    [TILE_TYPES.NORMAL]: "Normal floor: free to walk on."
  });
  var TILE_TYPE_LIST = Object.freeze(Object.values(TILE_TYPES));
  var Location = class {
    /**
     * @param {number} x Horizontal coordinate (0-9).
     * @param {number} y Vertical coordinate (0-9).
     * @param {string} tileType One of TILE_TYPES.
     * @param {{ items?: Array, hazards?: Array, description?: string }} [options]
     */
    constructor(x, y, tileType = TILE_TYPES.NORMAL, options = {}) {
      if (!Number.isInteger(x) || !Number.isInteger(y)) {
        throw new TypeError("Location coordinates must be integers.");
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
  };

  // src/Hazard.js
  var DICE_SIDES = 6;
  var SAFE_ROLL_THRESHOLD = 3;
  var DANGER_DAMAGE = 3;
  var Hazard = class {
    /**
     * @param {string} [name]
     * @param {string} [description]
     * @param {() => number} [random]
     */
    constructor(name = "Hazard Zone", description = "Stepping here triggers a 1-6 die roll: 3 or higher is safe; otherwise you lose 3 action points.", random = Math.random) {
      this.name = name;
      this.description = description;
      this.random = typeof random === "function" ? random : Math.random;
    }
    /**
     * Roll one six-sided die and apply the result to the player.
     * A failed roll removes 3 action points, but action points never drop below zero.
     *
     * @param {{ actionPoints: number }} player
     * @returns {{ roll: number, safe: boolean, damage: number, actionPoints: number }}
     */
    applyDanger(player) {
      if (!player || typeof player.actionPoints !== "number" || Number.isNaN(player.actionPoints)) {
        throw new TypeError("Hazard.applyDanger requires a player with a numeric actionPoints value.");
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
        actionPoints: player.actionPoints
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
  };

  // src/World.js
  var WORLD_WIDTH = 10;
  var WORLD_HEIGHT = 10;
  var WALL_COUNT = 30;
  var ITEM_CHANCE = 0.3;
  var HAZARD_CHANCE = 0.25;
  var MIN_ITEM_COUNT = 8;
  var MIN_HAZARD_COUNT = 5;
  var REQUIRED_START_ITEM_COUNT = 2;
  var START_ZONE_SIZE = 3;
  var GOAL_MIN_AXIS_DISTANCE = 6;
  var MAX_GENERATION_ATTEMPTS = 1e3;
  var CARDINAL_OFFSETS = Object.freeze([
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0]
  ]);
  var ALL_NEIGHBOR_OFFSETS = Object.freeze([
    [-1, -1],
    [0, -1],
    [1, -1],
    [-1, 0],
    [1, 0],
    [-1, 1],
    [0, 1],
    [1, 1]
  ]);
  var World = class {
    /**
     * @param {{ random?: () => number, autoGenerate?: boolean, maxGenerationAttempts?: number }} [options]
     */
    constructor({
      random = Math.random,
      autoGenerate = true,
      maxGenerationAttempts = MAX_GENERATION_ATTEMPTS
    } = {}) {
      this.width = WORLD_WIDTH;
      this.height = WORLD_HEIGHT;
      this.random = typeof random === "function" ? random : Math.random;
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
      return Array.from({ length: this.height }, (_, y) => Array.from({ length: this.width }, (_2, x) => new Location(x, y, TILE_TYPES.NORMAL)));
    }
    /**
     * Build an empty grid, then let the generator yield one complete candidate per iteration.
     * @returns {Generator<{ map: Location[][], attempt: number }, void, void>}
     */
    *generateMap() {
      let attempt = 0;
      for (; ; ) {
        attempt += 1;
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
      const start = this.pickStartLocation(map);
      this.setTileType(start, TILE_TYPES.START);
      const requiredItemLocations = this.shuffle(this.getNeighbors(start.x, start.y, map, false)).slice(0, REQUIRED_START_ITEM_COUNT);
      if (requiredItemLocations.length < REQUIRED_START_ITEM_COUNT) {
        throw new Error("Unable to place two item tiles next to the start.");
      }
      requiredItemLocations.forEach((location) => this.setTileType(location, TILE_TYPES.ITEM_TILE));
      const reserved = /* @__PURE__ */ new Set([start, ...requiredItemLocations]);
      const goalCandidates = allLocations.filter((location) => !reserved.has(location) && this.isGoalFarEnough(start, location));
      if (goalCandidates.length === 0) {
        throw new Error("Unable to find a goal location outside the start range.");
      }
      const goal = this.pickRandom(goalCandidates);
      this.setTileType(goal, TILE_TYPES.GOAL);
      const wallLocations = this.shuffle(
        allLocations.filter((location) => !reserved.has(location) && location !== goal)
      ).slice(0, WALL_COUNT);
      wallLocations.forEach((location) => this.setTileType(location, TILE_TYPES.WALL));
      const remaining = allLocations.filter((location) => location.tileType === TILE_TYPES.NORMAL);
      this.classifyRemainingTiles(remaining);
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
      return Math.abs(location.x - start.x) >= GOAL_MIN_AXIS_DISTANCE || Math.abs(location.y - start.y) >= GOAL_MIN_AXIS_DISTANCE;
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
      const currentItems = REQUIRED_START_ITEM_COUNT + cells.filter((location) => location.tileType === TILE_TYPES.ITEM_TILE).length;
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
        throw new Error("Unable to satisfy the minimum hazard count.");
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
        location.hazards.push(new Hazard("Hazard Zone", TILE_DESCRIPTIONS[tileType], this.random));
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
      const visited = /* @__PURE__ */ new Set([`${start.x},${start.y}`]);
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
      return offsets.map(([dx, dy]) => this.getLocationFrom(map, x + dx, y + dy)).filter(Boolean);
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
      return map.reduce((total, row) => total + row.filter((location) => location.tileType === tileType).length, 0);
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
        throw new Error("Cannot pick a random element from an empty list.");
      }
      return items[this.randomIndex(items.length)];
    }
  };

  // src/Player.js
  var INITIAL_ACTION_POINTS = 15;
  var MAX_INVENTORY = 8;
  var Player = class {
    /**
     * @param {{ x?: number, y?: number, actionPoints?: number, maxInventory?: number, inventory?: Array }} [options]
     */
    constructor({
      x = 0,
      y = 0,
      actionPoints = INITIAL_ACTION_POINTS,
      maxInventory = MAX_INVENTORY,
      inventory = []
    } = {}) {
      this.x = x;
      this.y = y;
      this.actionPoints = actionPoints;
      this.maxInventory = maxInventory;
      this.inventory = [...inventory];
    }
    /**
     * Set the player's coordinates.
     * @param {number} x
     * @param {number} y
     * @returns {{ x: number, y: number }}
     */
    move(x, y) {
      this.x = x;
      this.y = y;
      return { x: this.x, y: this.y };
    }
    /**
     * @returns {boolean} True when no free inventory slot remains.
     */
    isInventoryFull() {
      return this.inventory.length >= this.maxInventory;
    }
    /**
     * Add an item when there is room.
     * @param {object} item
     * @returns {boolean} True when the item was added.
     */
    pickItem(item) {
      if (!item || this.isInventoryFull()) {
        return false;
      }
      this.inventory.push(item);
      return true;
    }
    /**
     * Remove a specific item instance from the inventory.
     * The item's effect is applied by Game through Item.actions.
     * @param {object} item
     * @returns {boolean} True when the item was found and removed.
     */
    useItem(item) {
      const index = this.inventory.indexOf(item);
      if (index === -1) {
        return false;
      }
      this.inventory.splice(index, 1);
      return true;
    }
    /**
     * @param {number} amount
     * @returns {number} The resulting action points.
     */
    restoreActionPoints(amount) {
      if (Number.isFinite(amount) && amount > 0) {
        this.actionPoints += amount;
      }
      return this.actionPoints;
    }
    /**
     * Spend action points. The value is clamped at zero.
     * @param {number} cost
     * @returns {number} The resulting action points.
     */
    spendActionPoints(cost) {
      if (Number.isFinite(cost) && cost > 0) {
        this.actionPoints = Math.max(0, this.actionPoints - cost);
      }
      return this.actionPoints;
    }
    /**
     * Resolve a pickup when the inventory is full by asking for confirmation and a slot to replace.
     * Both callbacks may be synchronous or return promises, which lets Game plug in modal dialogs.
     *
     * @param {object} newItem
     * @param {{ confirmReplace?: Function, chooseSlot?: Function }} [callbacks]
     * @returns {Promise<boolean>} True when the new item was added.
     */
    async handleInventoryFull(newItem, callbacks = {}) {
      if (!newItem) {
        return false;
      }
      if (!this.isInventoryFull()) {
        return this.pickItem(newItem);
      }
      const { confirmReplace, chooseSlot } = callbacks;
      if (typeof confirmReplace !== "function" || typeof chooseSlot !== "function") {
        return false;
      }
      const confirmed = await confirmReplace(newItem);
      if (!confirmed) {
        return false;
      }
      const selectedSlot = await chooseSlot([...this.inventory], newItem);
      if (!Number.isInteger(selectedSlot) || selectedSlot < 0 || selectedSlot >= this.inventory.length) {
        return false;
      }
      this.inventory.splice(selectedSlot, 1, newItem);
      return true;
    }
  };

  // src/Item.js
  var ITEM_KINDS = Object.freeze({
    MEDKIT: "medkit",
    STRIDE: "stride",
    JUMP: "jump",
    CLOVER: "clover"
  });
  var ITEM_KINDS_LIST = Object.freeze(Object.values(ITEM_KINDS));
  var ITEM_SPECS = Object.freeze({
    [ITEM_KINDS.MEDKIT]: {
      name: "Medkit",
      description: "Use to restore 3 action points. Consumed on use.",
      icon: "✚",
      actionName: "use"
    },
    [ITEM_KINDS.STRIDE]: {
      name: "Stride",
      description: "Activate, then choose a non-wall tile within 8 squares; move there for 1 action point. Consumed on use.",
      icon: "↗",
      actionName: "activate"
    },
    [ITEM_KINDS.JUMP]: {
      name: "Jump",
      description: "Activate, then choose a non-wall tile within 12 squares; move there for 1 action point. Consumed on use.",
      icon: "⤴",
      actionName: "activate"
    },
    [ITEM_KINDS.CLOVER]: {
      name: "Lucky Clover",
      description: "Use when you step on a hazard to skip that die roll and move for free to a non-wall tile within 4 squares. Consumed on use.",
      icon: "☘",
      actionName: "activate"
    }
  });
  var Item = class _Item {
    /**
     * @param {string} kind One of ITEM_KINDS.
     */
    constructor(kind) {
      const spec = ITEM_SPECS[kind];
      if (!spec) {
        throw new RangeError(`Unknown item kind: ${kind}`);
      }
      this.kind = kind;
      this.name = spec.name;
      this.description = spec.description;
      this.icon = spec.icon;
      this.actions = this.createActions(kind);
    }
    /**
     * Build the action table for an item kind.
     * @param {string} kind
     * @returns {Map<string, Function>}
     */
    createActions(kind) {
      const actions = /* @__PURE__ */ new Map();
      if (kind === ITEM_KINDS.MEDKIT) {
        actions.set("use", ({ player }) => {
          player.actionPoints += 3;
          return 3;
        });
      }
      if (kind === ITEM_KINDS.STRIDE || kind === ITEM_KINDS.JUMP) {
        actions.set("activate", ({ game, item }) => game.activateItem(item, kind));
      }
      if (kind === ITEM_KINDS.CLOVER) {
        actions.set("activate", ({ game }) => game.activateCloverRelocation());
      }
      return actions;
    }
    /**
     * Factory helper for a specific kind.
     * @param {string} kind
     * @returns {Item}
     */
    static create(kind) {
      return new _Item(kind);
    }
    /**
     * Create a random item using an injectable random source.
     * @param {() => number} [random]
     * @returns {Item}
     */
    static createRandom(random = Math.random) {
      const source = typeof random === "function" ? random : Math.random;
      const rawValue = Number(source());
      const value = Number.isFinite(rawValue) ? rawValue : 0;
      const clamped = Math.min(1, Math.max(0, value));
      const index = Math.min(ITEM_KINDS_LIST.length - 1, Math.floor(clamped * ITEM_KINDS_LIST.length));
      return new _Item(ITEM_KINDS_LIST[index]);
    }
  };

  // src/Game.js
  var KEY_DIRECTIONS = /* @__PURE__ */ new Map([
    ["w", { dx: 0, dy: -1 }],
    ["arrowup", { dx: 0, dy: -1 }],
    ["s", { dx: 0, dy: 1 }],
    ["arrowdown", { dx: 0, dy: 1 }],
    ["a", { dx: -1, dy: 0 }],
    ["arrowleft", { dx: -1, dy: 0 }],
    ["d", { dx: 1, dy: 0 }],
    ["arrowright", { dx: 1, dy: 0 }]
  ]);
  var STRIDE_OFFSETS = Object.freeze([
    [-1, -1],
    [0, -1],
    [1, -1],
    [-1, 0],
    [1, 0],
    [-1, 1],
    [0, 1],
    [1, 1]
  ]);
  var JUMP_OFFSETS = Object.freeze([
    ...STRIDE_OFFSETS,
    [-2, 0],
    [2, 0],
    [0, -2],
    [0, 2]
  ]);
  var CLOVER_OFFSETS = Object.freeze([
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0]
  ]);
  var TARGET_OFFSETS = Object.freeze({
    [ITEM_KINDS.STRIDE]: STRIDE_OFFSETS,
    [ITEM_KINDS.JUMP]: JUMP_OFFSETS,
    [ITEM_KINDS.CLOVER]: CLOVER_OFFSETS
  });
  var TILE_CLASS_NAMES = Object.freeze({
    [TILE_TYPES.WALL]: "tile--wall",
    [TILE_TYPES.ITEM_TILE]: "tile--itemTile",
    [TILE_TYPES.START]: "tile--start",
    [TILE_TYPES.HAZARD]: "tile--hazard",
    [TILE_TYPES.GOAL]: "tile--goal",
    [TILE_TYPES.NORMAL]: "tile--normal"
  });
  var TILE_LABELS = Object.freeze({
    [TILE_TYPES.WALL]: "Wall",
    [TILE_TYPES.ITEM_TILE]: "Item Tile",
    [TILE_TYPES.START]: "Start",
    [TILE_TYPES.HAZARD]: "Hazard Tile",
    [TILE_TYPES.GOAL]: "Goal",
    [TILE_TYPES.NORMAL]: "Normal Floor"
  });
  var TOAST_DURATION_MS = 3e3;
  var SHAKE_DURATION_MS = 520;
  var Game = class {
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
      worldFactory = null
    } = {}) {
      if (!documentRef) {
        throw new Error("Game requires a DOM document.");
      }
      this.document = documentRef;
      this.random = typeof random === "function" ? random : Math.random;
      this.worldFactory = typeof worldFactory === "function" ? worldFactory : () => new World({ random: this.random });
      this.gameState = "ready";
      this.world = null;
      this.player = null;
      this.domReferences = this.collectDomReferences();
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
        app: byId("app"),
        screenWelcome: byId("screen-welcome"),
        screenGame: byId("screen-game"),
        screenEnd: byId("screen-end"),
        startButton: byId("start-button"),
        restartButton: byId("restart-button"),
        restartRunButton: byId("restart-run-button"),
        restartPauseButton: byId("restart-pause-button"),
        fullscreenEnter: byId("fullscreen-enter"),
        fullscreenExit: byId("fullscreen-exit"),
        board: byId("board"),
        boardTiles: byId("board-tiles"),
        playerToken: byId("player-token"),
        inventory: byId("inventory"),
        inventoryCount: byId("inventory-count"),
        turnHint: byId("turn-hint"),
        apPanel: byId("ap-panel"),
        actionPoints: byId("action-points"),
        pauseOverlay: byId("pause-overlay"),
        resumeButton: byId("resume-button"),
        toast: byId("toast"),
        dialogLayer: byId("dialog-layer"),
        dialogTitle: byId("dialog-title"),
        dialogMessage: byId("dialog-message"),
        dialogChoices: byId("dialog-choices"),
        dialogConfirm: byId("dialog-confirm"),
        dialogCancel: byId("dialog-cancel"),
        endKicker: byId("end-kicker"),
        endTitle: byId("end-title"),
        endMessage: byId("end-message"),
        endStats: byId("end-stats")
      };
    }
    /**
     * Attach DOM listeners once. Handlers are arrow functions so `this` stays bound.
     */
    bindEvents() {
      const refs = this.domReferences;
      this.boundHandlers = {
        startClick: () => {
          if (this.gameState === "ready") {
            this.startGame();
          }
        },
        restartClick: () => {
          if (this.gameState === "win" || this.gameState === "lose") {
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
        }
      };
      refs.startButton.addEventListener("click", this.boundHandlers.startClick);
      refs.restartButton.addEventListener("click", this.boundHandlers.restartClick);
      refs.restartRunButton.addEventListener("click", this.boundHandlers.restartDuringRun);
      refs.restartPauseButton.addEventListener("click", this.boundHandlers.restartDuringRun);
      refs.resumeButton.addEventListener("click", this.boundHandlers.resumeClick);
      refs.fullscreenEnter.addEventListener("click", this.boundHandlers.enterFullscreen);
      refs.fullscreenExit.addEventListener("click", this.boundHandlers.exitFullscreen);
      refs.board.addEventListener("click", this.boundHandlers.boardClick);
      refs.inventory.addEventListener("click", this.boundHandlers.inventoryClick);
      refs.dialogConfirm.addEventListener("click", this.boundHandlers.dialogConfirm);
      refs.dialogCancel.addEventListener("click", this.boundHandlers.dialogCancel);
      refs.dialogChoices.addEventListener("click", this.boundHandlers.dialogChoice);
      refs.dialogLayer.addEventListener("click", this.boundHandlers.dialogBackdrop);
      this.document.addEventListener("keydown", this.boundHandlers.keydown);
      this.document.addEventListener("fullscreenchange", this.boundHandlers.fullscreenChange);
    }
    /**
     * Remove all listeners and timers. Useful for tests and for tearing the game down.
     */
    destroy() {
      const refs = this.domReferences;
      const handlers = this.boundHandlers;
      refs.startButton.removeEventListener("click", handlers.startClick);
      refs.restartButton.removeEventListener("click", handlers.restartClick);
      refs.restartRunButton.removeEventListener("click", handlers.restartDuringRun);
      refs.restartPauseButton.removeEventListener("click", handlers.restartDuringRun);
      refs.resumeButton.removeEventListener("click", handlers.resumeClick);
      refs.fullscreenEnter.removeEventListener("click", handlers.enterFullscreen);
      refs.fullscreenExit.removeEventListener("click", handlers.exitFullscreen);
      refs.board.removeEventListener("click", handlers.boardClick);
      refs.inventory.removeEventListener("click", handlers.inventoryClick);
      refs.dialogConfirm.removeEventListener("click", handlers.dialogConfirm);
      refs.dialogCancel.removeEventListener("click", handlers.dialogCancel);
      refs.dialogChoices.removeEventListener("click", handlers.dialogChoice);
      refs.dialogLayer.removeEventListener("click", handlers.dialogBackdrop);
      this.document.removeEventListener("keydown", handlers.keydown);
      this.document.removeEventListener("fullscreenchange", handlers.fullscreenChange);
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
        hazardsFailed: 0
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
        throw new Error("Game.startGame requires a world with a start and a goal.");
      }
      this.player = new Player({ x: start.x, y: start.y });
      this.gameState = "playing";
      this.isPaused = false;
      this.isResolving = false;
      this.selection = null;
      this.stats = this.createStats();
      this.updateView();
      this.showToast("Goal: reach the exit with at least 1 action point.");
    }
    /**
     * Restart the current run from the game screen. Pausing is allowed; an ongoing
     * hazard resolution or an open dialog blocks it.
     * @returns {boolean} Whether a fresh run was started.
     */
    restartGame() {
      if (this.gameState !== "playing" || this.isResolving || this.activeModal) {
        return false;
      }
      this.startGame();
      this.showToast("The run has restarted.");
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
      refs.screenWelcome.hidden = this.gameState !== "ready";
      refs.screenGame.hidden = this.gameState !== "playing";
      refs.screenEnd.hidden = !(this.gameState === "win" || this.gameState === "lose");
      refs.restartRunButton.hidden = this.gameState !== "playing";
      if (this.gameState === "playing") {
        this.renderBoard();
        this.renderPlayerToken();
        this.renderHud();
        this.renderInventory();
        refs.pauseOverlay.hidden = !this.isPaused;
        refs.screenGame.classList.toggle("is-paused", this.isPaused);
      } else if (this.gameState === "win" || this.gameState === "lose") {
        this.renderEndScreen();
        refs.pauseOverlay.hidden = true;
        refs.screenGame.classList.remove("is-paused");
      } else {
        refs.pauseOverlay.hidden = true;
        refs.screenGame.classList.remove("is-paused");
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
        return "lose";
      }
      const goal = this.world.goalLocation;
      if (!goal) {
        return null;
      }
      if (this.player.x === goal.x && this.player.y === goal.y && this.player.actionPoints >= 1) {
        return "win";
      }
      return null;
    }
    /**
     * Move from playing to win/lose and show the shared result screen.
     * @param {'win' | 'lose' | null} [result] Optional explicit result; inferred when omitted.
     * @returns {void}
     */
    endGame(result = null) {
      if (this.gameState !== "playing") {
        return;
      }
      const outcome = result ?? this.checkWinCondition();
      if (outcome !== "win" && outcome !== "lose") {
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
        (this.selection?.targets ?? []).map((location) => `${location.x},${location.y}`)
      );
      const tiles = this.world.map.flatMap((row) => row.map((location) => this.createTileElement(location, targetKeys)));
      this.domReferences.boardTiles.replaceChildren(...tiles);
    }
    /**
     * @param {import('./Location.js').default} location
     * @param {Set<string>} targetKeys
     * @returns {HTMLButtonElement}
     */
    createTileElement(location, targetKeys) {
      const button = this.document.createElement("button");
      const key = `${location.x},${location.y}`;
      const isTarget = targetKeys.has(key);
      const isCurrent = this.player.x === location.x && this.player.y === location.y;
      button.type = "button";
      button.className = `tile ${TILE_CLASS_NAMES[location.tileType] ?? "tile--normal"}`;
      button.dataset.tileX = String(location.x);
      button.dataset.tileY = String(location.y);
      button.dataset.tileType = location.tileType;
      button.tabIndex = -1;
      if (isTarget) {
        button.classList.add("tile--highlighted");
      }
      if (isCurrent) {
        button.classList.add("tile--occupied");
      }
      const label = TILE_LABELS[location.tileType] ?? "Tile";
      button.setAttribute(
        "aria-label",
        `${label}, row ${location.y + 1}, column ${location.x + 1}${isTarget ? ", reachable" : ""}`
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
      refs.apPanel.classList.toggle("ap-panel--low", points <= 5);
      refs.turnHint.textContent = this.getHintText();
    }
    /**
     * @returns {string}
     */
    getHintText() {
      if (this.selection?.locked) {
        return "Lucky Clover active: click a highlighted tile to move for free (no action points).";
      }
      if (this.selection) {
        return "Item active: click a highlighted tile to move (costs 1 action point).";
      }
      return "WASD / Arrow keys to move · Click an inventory item to use it";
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
      const slots = Array.from({ length: maxInventory }, (_, index) => this.createInventorySlot(index, inventory[index]));
      refs.inventory.replaceChildren(...slots);
      refs.inventoryCount.textContent = `${inventory.length} / ${maxInventory}`;
      refs.inventory.classList.toggle("inventory--locked", Boolean(this.selection?.locked));
    }
    /**
     * @param {number} index
     * @param {import('./Item.js').default | undefined} item
     * @returns {HTMLButtonElement}
     */
    createInventorySlot(index, item) {
      const button = this.document.createElement("button");
      button.type = "button";
      button.className = "inventory-slot";
      button.dataset.inventoryIndex = String(index);
      if (!item) {
        button.classList.add("inventory-slot--empty");
        button.disabled = true;
        button.setAttribute("aria-label", `Empty inventory slot ${index + 1}`);
        return button;
      }
      button.classList.add("inventory-slot--filled", `inventory-slot--${item.kind}`);
      if (this.selection?.item === item && !this.selection.locked) {
        button.classList.add("inventory-slot--active");
      }
      button.setAttribute("aria-label", `Slot ${index + 1}: ${item.name}. ${item.description} Click to use.`);
      button.title = `${item.name}: ${item.description}`;
      const icon = this.document.createElement("span");
      icon.className = "inventory-slot__icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = item.icon;
      const name = this.document.createElement("span");
      name.className = "inventory-slot__name";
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
      const won = this.gameState === "win";
      const points = Math.max(0, this.player.actionPoints);
      refs.screenEnd.dataset.outcome = this.gameState;
      refs.endKicker.textContent = won ? "Adventure Won" : "Adventure Failed";
      refs.endTitle.textContent = won ? "You reached the goal!" : "Out of Action Points";
      refs.endMessage.textContent = won ? `You left the ruin with ${points} action points remaining. The goal is yours.` : "The ruin does not wait for weary travelers. Next time, leave some margin for danger.";
      const usedItems = [this.stats.cloversUsed, this.stats.medkitsUsed].reduce((total, count) => total + count, 0);
      const entries = [
        { label: "Action Points Left", value: points },
        { label: "Moves", value: this.stats.moves },
        { label: "Items Collected", value: this.stats.itemsCollected },
        { label: "Items Used", value: usedItems },
        { label: "Dice Rolls", value: this.stats.diceRolls }
      ];
      const statElements = entries.map(({ label, value }) => {
        const wrapper = this.document.createElement("div");
        wrapper.className = "end-stat";
        const labelElement = this.document.createElement("span");
        labelElement.className = "end-stat__label";
        labelElement.textContent = label;
        const valueElement = this.document.createElement("strong");
        valueElement.className = "end-stat__value";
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
      return this.gameState === "playing" && !this.isPaused && !this.isResolving && !this.activeModal && Boolean(this.player);
    }
    /**
     * Global keydown handler. ESC pauses/resumes, or cancels an open dialog.
     * @param {KeyboardEvent} event
     * @returns {void}
     */
    handleKeydown(event) {
      const key = typeof event.key === "string" ? event.key.toLowerCase() : "";
      if (key === "escape") {
        if (this.activeModal) {
          event.preventDefault();
          this.cancelActiveModal();
          return;
        }
        if (this.gameState === "playing") {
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
        this.showToast("Click a highlighted tile, or click the active item again to cancel.");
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
        this.showToast("Click a highlighted tile, or click the active item again to cancel.");
        return;
      }
      const target = this.world.getLocation(this.player.x + dx, this.player.y + dy);
      if (!target) {
        this.showToast("The edge of the map blocks the way.");
        return;
      }
      if (target.tileType === TILE_TYPES.WALL) {
        this.showToast("A wall blocks the way.");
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
      const tileElement = event.target?.closest?.(".tile");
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
      const slot = event.target?.closest?.("[data-inventory-index]");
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
            this.showToast("That item is no longer in your inventory.");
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
        if (outcome === "win" || outcome === "lose") {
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
      if (!location || this.gameState !== "playing") {
        return;
      }
      if (location.tileType === TILE_TYPES.ITEM_TILE) {
        await this.resolveItemTile(location);
      }
      if (this.gameState !== "playing") {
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
            title: "Inventory Full",
            message: `Your inventory holds up to ${this.player.maxInventory} items. Discard an existing item to make room for "${incomingItem.name}"?`,
            confirmLabel: "Discard & Replace",
            cancelLabel: "Not Now"
          }),
          chooseSlot: (inventory, incomingItem) => this.dialog.choose({
            title: "Choose an Item to Discard",
            message: `Choose an item to discard to make room for "${incomingItem.name}".`,
            choices: inventory.map((item, index) => ({
              label: `Slot ${index + 1} · ${item.name}`,
              description: item.description,
              value: index
            })),
            cancelLabel: "Keep Current Items"
          })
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
          title: "Hazard Tile",
          message: `You stepped on "${hazard.name}". A die roll below 3 costs 3 action points. Use Lucky Clover to skip this roll and move for free?`,
          confirmLabel: "Use Lucky Clover",
          cancelLabel: "Take the Roll"
        });
        if (useClover) {
          this.player.useItem(clover);
          this.stats.cloversUsed += 1;
          this.showToast("Lucky Clover active: this hazard roll is blocked.");
          this.updateView();
          const action = clover.actions.get("activate");
          if (typeof action === "function") {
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
      this.showToast(result.safe ? `Rolled ${result.roll}: safe.` : `Rolled ${result.roll}: action points -${result.damage}.`);
      if (!result.safe && this.player.actionPoints <= 0) {
        this.endGame("lose");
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
        this.showToast("Target selection cancelled.");
        return;
      }
      if (item.kind === ITEM_KINDS.CLOVER) {
        this.showToast("Lucky Clover is offered when you step on a hazard.");
        return;
      }
      if (this.selection) {
        this.selection = null;
        this.updateView();
      }
      if (item.kind === ITEM_KINDS.MEDKIT) {
        const action2 = item.actions.get("use");
        if (typeof action2 !== "function") {
          return;
        }
        action2({ game: this, player: this.player, item });
        this.player.useItem(item);
        this.stats.medkitsUsed += 1;
        this.updateView();
        this.showToast("Used Medkit: action points +3.");
        return;
      }
      const action = item.actions.get("activate");
      if (typeof action === "function") {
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
        this.showToast("There are no walkable tiles in range.");
        return;
      }
      this.selection = {
        mode,
        item,
        actionCost: 1,
        targets,
        locked: false
      };
      this.updateView();
      this.showToast(mode === ITEM_KINDS.STRIDE ? "Stride active: click a highlighted tile (costs 1 action point)." : "Jump active: click a highlighted tile (costs 1 action point).");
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
        this.showToast("No tile is available to land on. Lucky Clover lets you stay here safely.");
        return;
      }
      this.selection = {
        mode: ITEM_KINDS.CLOVER,
        item: null,
        actionCost: 0,
        targets,
        locked: true
      };
      this.isResolving = false;
      this.updateView();
      this.showToast("Lucky Clover active: click a highlighted tile to move for free (no action points).");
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
      return offsets.map(([dx, dy]) => this.world.getLocation(x + dx, y + dy)).filter((location) => location !== null && location.tileType !== TILE_TYPES.WALL);
    }
    /* ======================================================================
     * Pause, fullscreen, dialogs, animations and feedback
     * ==================================================================== */
    /**
     * Toggle pause with ESC. gameState stays "playing"; isPaused gates all gameplay input.
     * @returns {void}
     */
    togglePause() {
      if (this.gameState !== "playing" || this.isResolving || this.activeModal) {
        return;
      }
      this.setPaused(!this.isPaused);
    }
    /**
     * @param {boolean} paused
     * @returns {void}
     */
    setPaused(paused) {
      if (this.gameState !== "playing" || this.activeModal) {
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
        if (typeof this.domReferences.app.requestFullscreen !== "function") {
          throw new Error("Fullscreen API is unavailable.");
        }
        await this.domReferences.app.requestFullscreen();
      } catch (error) {
        this.showToast("This browser or environment does not allow entering fullscreen.");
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
        if (typeof this.document.exitFullscreen !== "function") {
          throw new Error("Fullscreen API is unavailable.");
        }
        await this.document.exitFullscreen();
      } catch (error) {
        this.showToast("This browser or environment does not allow leaving fullscreen.");
      }
    }
    /**
     * Default dialog adapter backed by the in-page modal.
     * @returns {{ confirm: Function, choose: Function }}
     */
    createDomDialog() {
      return {
        confirm: (options) => this.openConfirmDialog(options),
        choose: (options) => this.openChoiceDialog(options)
      };
    }
    /**
     * Show a confirm/cancel dialog.
     * @param {{ title?: string, message?: string, confirmLabel?: string, cancelLabel?: string }} [options]
     * @returns {Promise<boolean>}
     */
    openConfirmDialog({
      title = "Please Confirm",
      message = "",
      confirmLabel = "OK",
      cancelLabel = "Cancel"
    } = {}) {
      return new Promise((resolve) => {
        const refs = this.domReferences;
        this.activeModal = { kind: "confirm", resolve, choices: [] };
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
      title = "Please Choose",
      message = "",
      choices = [],
      cancelLabel = "Cancel"
    } = {}) {
      return new Promise((resolve) => {
        const refs = this.domReferences;
        this.activeModal = { kind: "choice", resolve, choices };
        refs.dialogTitle.textContent = title;
        refs.dialogMessage.textContent = message;
        refs.dialogCancel.textContent = cancelLabel;
        refs.dialogConfirm.hidden = true;
        refs.dialogCancel.hidden = false;
        const choiceButtons = choices.map((choice, index) => {
          const button = this.document.createElement("button");
          button.type = "button";
          button.className = "dialog-choice";
          button.dataset.dialogChoice = String(index);
          const label = this.document.createElement("span");
          label.className = "dialog-choice__label";
          label.textContent = choice.label ?? `Option ${index + 1}`;
          button.append(label);
          if (choice.description) {
            const description = this.document.createElement("span");
            description.className = "dialog-choice__description";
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
      this.closeActiveModal(modal.kind === "confirm" ? false : null);
    }
    /**
     * @returns {void}
     */
    handleDialogConfirm() {
      if (this.activeModal?.kind === "confirm") {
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
      if (!this.activeModal || this.activeModal.kind !== "choice") {
        return;
      }
      const button = event.target?.closest?.("[data-dialog-choice]");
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
      app.classList.remove("app--shake");
      app.classList.add("app--shake");
      if (this.shakeTimer !== null) {
        clearTimeout(this.shakeTimer);
      }
      this.shakeTimer = setTimeout(() => {
        app.classList.remove("app--shake");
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
        `.tile[data-tile-x="${x}"][data-tile-y="${y}"]`
      );
      if (!tile) {
        return;
      }
      tile.classList.remove("tile--pickup");
      tile.classList.add("tile--pickup");
      tile.addEventListener("animationend", () => {
        tile.classList.remove("tile--pickup");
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
      this.domReferences.app.classList.remove("app--shake");
    }
    /**
     * Surface unexpected async failures without leaving input permanently locked.
     * @param {Error} error
     * @returns {void}
     */
    reportActionError(error) {
      this.isResolving = false;
      console.error("Game action failed:", error);
      this.showToast("Something went wrong. Please restart the game.");
    }
  };

  // src/main.js
  function startApp() {
    globalThis.relicRunnerGame = new Game();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startApp, { once: true });
  } else {
    startApp();
  }
})();
