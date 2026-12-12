import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['study/**', 'node_modules/**', 'test-results/**', 'playwright-report/**'] },
  js.configs.recommended,
  {
    rules: {
      'prefer-const': 'error',
      'no-shadow': 'error',
      'no-var': 'error',
      'no-duplicate-imports': 'error',
      eqeqeq: 'error'
    }
  },
  { files: ['site/*.js', 'bibliography/*.js'], languageOptions: { globals: globals.browser } },
  {
    files: ['tests/*.js', 'tools/*.js', '*.config.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } }
  }
];
