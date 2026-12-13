// House style: no semicolons, single quotes, 2-space indent.
import js from '@eslint/js'
import globals from 'globals'

export default [
  { ignores: ['node_modules/**', 'coverage/**', 'data/**'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node } },
    rules: {
      semi: ['error', 'never'],
      quotes: ['error', 'single', { avoidEscape: true }],
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      // House style is default-first, single-exit (let x = fallback; if (...) x = ...),
      // which this rule flags on purpose. Off to match the house standard.
      'no-useless-assignment': 'off'
    }
  },
  { files: ['public/**/*.js', 'shared/**/*.js'], languageOptions: { globals: { ...globals.browser } } },
  { files: ['test/**/*.js'], languageOptions: { globals: { ...globals.jest, ...globals.node } } },
  // Browser tests run some callbacks inside the page.
  { files: ['e2e/**/*.js', 'scripts/screenshots.js'], languageOptions: { globals: { ...globals.node, ...globals.browser } } }
]
