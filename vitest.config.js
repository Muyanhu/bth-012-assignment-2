/**
 * Vitest configuration: run all unit tests under test/ in a jsdom environment.
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.js'],
    globals: false,
    clearMocks: true,
    restoreMocks: true,
    reporters: ['default'],
  },
});
