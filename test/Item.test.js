/**
 * Item unit tests: cover the four item specs, the actions Map, and random generation.
 */
import { describe, expect, it, vi } from 'vitest';
import Item, { ITEM_KINDS, ITEM_KINDS_LIST, ITEM_SPECS } from '../src/Item.js';

describe('Item', () => {
  it('defines exactly the four required item kinds', () => {
    expect(ITEM_KINDS_LIST).toEqual(['medkit', 'stride', 'jump', 'clover']);
    expect(ITEM_KINDS_LIST).toHaveLength(4);
    expect(Object.isFrozen(ITEM_KINDS)).toBe(true);
    expect(Object.isFrozen(ITEM_SPECS)).toBe(true);
  });

  it.each([
    [ITEM_KINDS.MEDKIT, 'Medkit'],
    [ITEM_KINDS.STRIDE, 'Stride'],
    [ITEM_KINDS.JUMP, 'Jump'],
    [ITEM_KINDS.CLOVER, 'Lucky Clover'],
  ])('creates %s with its name, description, icon and action map', (kind, name) => {
    const item = new Item(kind);

    expect(item.kind).toBe(kind);
    expect(item.name).toBe(name);
    expect(item.description).toBe(ITEM_SPECS[kind].description);
    expect(item.icon).toBe(ITEM_SPECS[kind].icon);
    expect(item.actions).toBeInstanceOf(Map);
    for (const action of item.actions.values()) {
      expect(typeof action).toBe('function');
      // Arrow functions have no own prototype.
      expect(action.prototype).toBeUndefined();
    }
    expect(item.actions.size).toBe(1);
  });

  it('uses "use" for the medkit and "activate" for movement items', () => {
    expect(new Item(ITEM_KINDS.MEDKIT).actions.has('use')).toBe(true);
    expect(new Item(ITEM_KINDS.STRIDE).actions.has('activate')).toBe(true);
    expect(new Item(ITEM_KINDS.JUMP).actions.has('activate')).toBe(true);
    expect(new Item(ITEM_KINDS.CLOVER).actions.has('activate')).toBe(true);
  });

  it('medkit action restores 3 action points and returns the healed amount', () => {
    const item = new Item(ITEM_KINDS.MEDKIT);
    const player = { actionPoints: 7 };

    const healed = item.actions.get('use')({ game: {}, player, item });

    expect(healed).toBe(3);
    expect(player.actionPoints).toBe(10);
  });

  it.each([ITEM_KINDS.STRIDE, ITEM_KINDS.JUMP])(
    '%s activation delegates targeting to Game with the item and mode',
    (kind) => {
      const item = new Item(kind);
      const game = { activateItem: vi.fn() };

      item.actions.get('activate')({ game, player: {}, item });

      expect(game.activateItem).toHaveBeenCalledTimes(1);
      expect(game.activateItem).toHaveBeenCalledWith(item, kind);
    },
  );

  it('clover activation delegates free relocation to Game', () => {
    const item = new Item(ITEM_KINDS.CLOVER);
    const game = { activateCloverRelocation: vi.fn() };

    item.actions.get('activate')({ game, player: {}, item });

    expect(game.activateCloverRelocation).toHaveBeenCalledTimes(1);
  });

  it('rejects unknown item kinds', () => {
    expect(() => new Item('shield')).toThrow(RangeError);
  });

  it('Item.create is a thin factory', () => {
    const item = Item.create(ITEM_KINDS.JUMP);
    expect(item).toBeInstanceOf(Item);
    expect(item.kind).toBe(ITEM_KINDS.JUMP);
  });

  it.each([
    [0, 'medkit'],
    [0.2499, 'medkit'],
    [0.25, 'stride'],
    [0.5, 'jump'],
    [0.7499, 'jump'],
    [0.75, 'clover'],
    [0.9999, 'clover'],
    [1, 'clover'],
    [-3, 'medkit'],
    [99, 'clover'],
    [Number.NaN, 'medkit'],
  ])('createRandom(%s) selects %s', (randomValue, expectedKind) => {
    const item = Item.createRandom(() => randomValue);
    expect(item.kind).toBe(expectedKind);
  });

  it('createRandom falls back to Math.random when no function is supplied', () => {
    const item = Item.createRandom(null);
    expect(ITEM_KINDS_LIST).toContain(item.kind);
  });
});
