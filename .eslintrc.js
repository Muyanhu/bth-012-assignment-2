/**
 * ESLint configuration: shared syntax and style rules for browser, Node, and test code.
 */
module.exports = {
  root: true,
  env: {
    browser: true,
    es2022: true,
  },
  parserOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
  },
  extends: ['eslint:recommended'],
  ignorePatterns: ['node_modules/', '.npm-cache/', 'coverage/', 'dist/', 'compat/'],
  rules: {
    'no-var': 'error',
    'prefer-const': 'error',
    eqeqeq: ['error', 'always'],
    curly: ['error', 'all'],
    'no-unused-vars': ['error', { args: 'after-used', ignoreRestSiblings: true }],
  },
  overrides: [
    {
      files: ['test/**/*.js'],
      env: {
        node: true,
      },
      globals: {
        describe: 'readonly',
        it: 'readonly',
        test: 'readonly',
        expect: 'readonly',
        vi: 'readonly',
        beforeEach: 'readonly',
        afterEach: 'readonly',
        beforeAll: 'readonly',
        afterAll: 'readonly',
      },
    },
    {
      files: ['vitest.config.js', 'server.mjs', 'scripts/**/*.mjs'],
      env: {
        node: true,
      },
    },
    {
      files: ['.eslintrc.js'],
      env: {
        node: true,
      },
      parserOptions: {
        sourceType: 'commonjs',
      },
    },
  ],
};
