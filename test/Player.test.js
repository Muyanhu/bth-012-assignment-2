/**
 * Player unit tests: cover action points, inventory capacity, item use, and full-inventory replacement.
 */
import { describe, expect, it, vi } from 'vitest';
import Player, { INITIAL_ACTION_POINTS, MAX_INVENTORY } from '../src/Player.js';

function makeItems(count) {
  return Array.from({ length: count }, (_, index) => ({ id: index }));
}

describe('Player', () => {
  it('starts with 15 action points, an empty 8-slot inventory and default coordinates', () => {
    const player = new Player();

    expect(player.x).toBe(0);
    expect(player.y).toBe(0);
    expect(player.actionPoints).toBe(INITIAL_ACTION_POINTS);
    expect(INITIAL_ACTION_POINTS).toBe(15);
    expect(player.maxInventory).toBe(MAX_INVENTORY);
    expect(MAX_INVENTORY).toBe(8);
    expect(player.inventory).toEqual([]);
  });

  it('accepts custom state and copies the supplied inventory', () => {
    const inventory = makeItems(2);
    const player = new Player({ x: 2, y: 3, actionPoints: 12, inventory });

    expect(player.x).toBe(2);
    expect(player.y).toBe(3);
    expect(player.actionPoints).toBe(12);
    expect(player.inventory).toEqual(inventory);
    expect(player.inventory).not.toBe(inventory);
  });

  it('move updates coordinates and returns them', () => {
    const player = new Player();
    const result = player.move(4, 7);

    expect(result).toEqual({ x: 4, y: 7 });
    expect(player.x).toBe(4);
    expect(player.y).toBe(7);
  });

  it('pickItem adds an item until capacity is reached', () => {
    const player = new Player();
    const item = { name: 'Medkit' };

    expect(player.pickItem(item)).toBe(true);
    expect(player.inventory).toEqual([item]);
    expect(player.pickItem(null)).toBe(false);
  });

  it('pickItem refuses items when the inventory is full', () => {
    const player = new Player({ inventory: makeItems(8) });

    expect(player.isInventoryFull()).toBe(true);
    expect(player.pickItem({ name: 'Lucky Clover' })).toBe(false);
    expect(player.inventory).toHaveLength(8);
  });

  it('useItem removes the exact item instance and reports whether it was removed', () => {
    const first = { name: 'Stride' };
    const second = { name: 'Stride' };
    const player = new Player({ inventory: [first, second] });

    expect(player.useItem(second)).toBe(true);
    expect(player.inventory).toEqual([first]);
    expect(player.useItem(second)).toBe(false);
    expect(player.useItem({ name: 'Stride' })).toBe(false);
  });

  it('spendActionPoints deducts and clamps at zero', () => {
    const player = new Player({ actionPoints: 2 });

    expect(player.spendActionPoints(1)).toBe(1);
    expect(player.spendActionPoints(5)).toBe(0);
    expect(player.spendActionPoints(1)).toBe(0);
  });

  it('spendActionPoints ignores invalid costs', () => {
    const player = new Player({ actionPoints: 5 });

    expect(player.spendActionPoints(-1)).toBe(5);
    expect(player.spendActionPoints(0)).toBe(5);
    expect(player.spendActionPoints(Number.NaN)).toBe(5);
    expect(player.spendActionPoints(Number.POSITIVE_INFINITY)).toBe(5);
  });

  it('restoreActionPoints adds positive amounts and ignores invalid ones', () => {
    const player = new Player({ actionPoints: 5 });

    expect(player.restoreActionPoints(3)).toBe(8);
    expect(player.restoreActionPoints(-2)).toBe(8);
    expect(player.restoreActionPoints(Number.NaN)).toBe(8);
    expect(player.restoreActionPoints(0)).toBe(8);
  });

  describe('handleInventoryFull', () => {
    it('returns false for a missing new item', async () => {
      const player = new Player();

      await expect(player.handleInventoryFull(null)).resolves.toBe(false);
      expect(player.inventory).toEqual([]);
    });

    it('picks normally when there is still room, without needing callbacks', async () => {
      const player = new Player({ inventory: makeItems(2) });
      const newItem = { id: 'new' };

      await expect(player.handleInventoryFull(newItem)).resolves.toBe(true);
      expect(player.inventory).toContain(newItem);
      expect(player.inventory).toHaveLength(3);
    });

    it('returns false when the inventory is full and callbacks are missing', async () => {
      const player = new Player({ inventory: makeItems(8) });

      await expect(player.handleInventoryFull({ id: 'new' })).resolves.toBe(false);
      expect(player.inventory).toHaveLength(8);
    });

    it('keeps the inventory unchanged when replacement is declined', async () => {
      const player = new Player({ inventory: makeItems(8) });
      const original = [...player.inventory];
      const confirmReplace = vi.fn().mockResolvedValue(false);
      const chooseSlot = vi.fn().mockResolvedValue(0);

      const result = await player.handleInventoryFull({ id: 'new' }, { confirmReplace, chooseSlot });

      expect(result).toBe(false);
      expect(confirmReplace).toHaveBeenCalledTimes(1);
      expect(confirmReplace).toHaveBeenCalledWith({ id: 'new' });
      expect(chooseSlot).not.toHaveBeenCalled();
      expect(player.inventory).toEqual(original);
    });

    it('replaces the chosen slot when replacement is confirmed', async () => {
      const initialInventory = makeItems(8);
      const player = new Player({ inventory: initialInventory });
      const newItem = { id: 'new' };
      const confirmReplace = vi.fn().mockResolvedValue(true);
      const chooseSlot = vi.fn().mockResolvedValue(3);

      const result = await player.handleInventoryFull(newItem, { confirmReplace, chooseSlot });

      expect(result).toBe(true);
      expect(player.inventory).toHaveLength(8);
      expect(player.inventory[3]).toBe(newItem);
      expect(player.inventory[0]).toEqual({ id: 0 });
      expect(chooseSlot).toHaveBeenCalledWith(initialInventory, newItem);
      // The dialog receives a snapshot, not the live array instance.
      expect(chooseSlot.mock.calls[0][0]).not.toBe(player.inventory);
    });

    it('supports synchronous dialog callbacks', async () => {
      const player = new Player({ inventory: makeItems(8) });
      const newItem = { id: 'sync' };

      const result = await player.handleInventoryFull(newItem, {
        confirmReplace: () => true,
        chooseSlot: () => 1,
      });

      expect(result).toBe(true);
      expect(player.inventory[1]).toBe(newItem);
    });

    it.each([-1, 8, 1.5, '2', null, undefined])(
      'keeps the inventory unchanged for invalid slot %s',
      async (invalidSlot) => {
        const player = new Player({ inventory: makeItems(8) });
        const original = [...player.inventory];

        const result = await player.handleInventoryFull(
          { id: 'new' },
          {
            confirmReplace: vi.fn().mockResolvedValue(true),
            chooseSlot: vi.fn().mockResolvedValue(invalidSlot),
          },
        );

        expect(result).toBe(false);
        expect(player.inventory).toEqual(original);
      },
    );
  });
});
