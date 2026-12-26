/**
 * Player module: manages position, action points, and inventory, including item use and full-inventory replacement.
 */
export const INITIAL_ACTION_POINTS = 15;
export const MAX_INVENTORY = 8;

/**
 * The player's position, action points and inventory.
 * Game rules such as walls and tile effects are handled by Game/World; Player only owns state.
 */
export default class Player {
  /**
   * @param {{ x?: number, y?: number, actionPoints?: number, maxInventory?: number, inventory?: Array }} [options]
   */
  constructor({
    x = 0,
    y = 0,
    actionPoints = INITIAL_ACTION_POINTS,
    maxInventory = MAX_INVENTORY,
    inventory = [],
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
    if (typeof confirmReplace !== 'function' || typeof chooseSlot !== 'function') {
      return false;
    }

    const confirmed = await confirmReplace(newItem);
    if (!confirmed) {
      return false;
    }

    const selectedSlot = await chooseSlot([...this.inventory], newItem);
    if (
      !Number.isInteger(selectedSlot)
      || selectedSlot < 0
      || selectedSlot >= this.inventory.length
    ) {
      return false;
    }

    this.inventory.splice(selectedSlot, 1, newItem);
    return true;
  }
}
