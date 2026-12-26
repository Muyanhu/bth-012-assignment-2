/**
 * Location unit tests: cover coordinates, tile types, description text, and default data.
 */
import { describe, expect, it } from 'vitest';
import Location, {
  TILE_DESCRIPTIONS,
  TILE_TYPE_LIST,
  TILE_TYPES,
} from '../src/Location.js';

describe('Location', () => {
  it('creates a normal tile with safe defaults', () => {
    const location = new Location(3, 4);

    expect(location.x).toBe(3);
    expect(location.y).toBe(4);
    expect(location.tileType).toBe(TILE_TYPES.NORMAL);
    expect(location.items).toEqual([]);
    expect(location.hazards).toEqual([]);
    expect(location.description).toBe(TILE_DESCRIPTIONS[TILE_TYPES.NORMAL]);
  });

  it('accepts every supported tile type and exposes its description', () => {
    for (const tileType of TILE_TYPE_LIST) {
      const location = new Location(0, 0, tileType);
      expect(location.tileType).toBe(tileType);
      expect(location.description).toBe(TILE_DESCRIPTIONS[tileType]);
      expect(typeof location.description).toBe('string');
    }
  });

  it('copies item and hazard arrays instead of sharing caller references', () => {
    const items = [{ name: 'Medkit' }];
    const hazards = [{ name: 'Hazard Zone' }];
    const location = new Location(1, 2, TILE_TYPES.ITEM_TILE, {
      items,
      hazards,
      description: 'Custom description',
    });

    expect(location.items).toEqual(items);
    expect(location.items).not.toBe(items);
    expect(location.hazards).toEqual(hazards);
    expect(location.hazards).not.toBe(hazards);
    expect(location.description).toBe('Custom description');
  });

  it('allows a custom description to override the default', () => {
    const location = new Location(1, 1, TILE_TYPES.WALL, { description: 'Collapsed wall' });
    expect(location.description).toBe('Collapsed wall');
  });

  it('rejects non-integer coordinates', () => {
    expect(() => new Location(1.5, 0)).toThrow(TypeError);
    expect(() => new Location(0, Number.NaN)).toThrow(TypeError);
    expect(() => new Location('0', 1)).toThrow(TypeError);
  });

  it('rejects unknown tile types', () => {
    expect(() => new Location(0, 0, 'lava')).toThrow(RangeError);
  });
});
