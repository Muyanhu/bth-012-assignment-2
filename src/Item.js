/**
 * Item module: defines the four items (Medkit, Stride, Jump, Lucky Clover) and their use actions.
 */
/**
 * The four collectible item kinds. The string values are also used as CSS class suffixes
 * (`inventory-slot--medkit`, ...), so keep them stable.
 */
export const ITEM_KINDS = Object.freeze({
  MEDKIT: 'medkit',
  STRIDE: 'stride',
  JUMP: 'jump',
  CLOVER: 'clover',
});

export const ITEM_KINDS_LIST = Object.freeze(Object.values(ITEM_KINDS));

export const ITEM_SPECS = Object.freeze({
  [ITEM_KINDS.MEDKIT]: {
    name: 'Medkit',
    description: 'Use to restore 3 action points. Consumed on use.',
    icon: '✚',
    actionName: 'use',
  },
  [ITEM_KINDS.STRIDE]: {
    name: 'Stride',
    description: 'Activate, then choose a non-wall tile within 8 squares; move there for 1 action point. Consumed on use.',
    icon: '↗',
    actionName: 'activate',
  },
  [ITEM_KINDS.JUMP]: {
    name: 'Jump',
    description: 'Activate, then choose a non-wall tile within 12 squares; move there for 1 action point. Consumed on use.',
    icon: '⤴',
    actionName: 'activate',
  },
  [ITEM_KINDS.CLOVER]: {
    name: 'Lucky Clover',
    description: 'Use when you step on a hazard to skip that die roll and move for free to a non-wall tile within 4 squares. Consumed on use.',
    icon: '☘',
    actionName: 'activate',
  },
});

/**
 * A collectible item. `actions` is a Map of action name -> arrow function.
 * The arrow functions receive a context object ({ game, player, item }).
 */
export default class Item {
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
    // Map keys are action names and values are arrow functions (required advanced JS features).
    this.actions = this.createActions(kind);
  }

  /**
   * Build the action table for an item kind.
   * @param {string} kind
   * @returns {Map<string, Function>}
   */
  createActions(kind) {
    const actions = new Map();

    if (kind === ITEM_KINDS.MEDKIT) {
      actions.set('use', ({ player }) => {
        player.actionPoints += 3;
        return 3;
      });
    }

    if (kind === ITEM_KINDS.STRIDE || kind === ITEM_KINDS.JUMP) {
      actions.set('activate', ({ game, item }) => game.activateItem(item, kind));
    }

    if (kind === ITEM_KINDS.CLOVER) {
      actions.set('activate', ({ game }) => game.activateCloverRelocation());
    }

    return actions;
  }

  /**
   * Factory helper for a specific kind.
   * @param {string} kind
   * @returns {Item}
   */
  static create(kind) {
    return new Item(kind);
  }

  /**
   * Create a random item using an injectable random source.
   * @param {() => number} [random]
   * @returns {Item}
   */
  static createRandom(random = Math.random) {
    const source = typeof random === 'function' ? random : Math.random;
    const rawValue = Number(source());
    const value = Number.isFinite(rawValue) ? rawValue : 0;
    const clamped = Math.min(1, Math.max(0, value));
    // Math.random() is never 1, but injected test doubles may return 1.
    const index = Math.min(ITEM_KINDS_LIST.length - 1, Math.floor(clamped * ITEM_KINDS_LIST.length));
    return new Item(ITEM_KINDS_LIST[index]);
  }
}
