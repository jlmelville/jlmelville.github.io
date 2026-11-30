import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['study/**', 'node_modules/**', 'test-results/**', 'playwright-report/**'] },
  js.configs.recommended,
  { files: ['site/*.js', 'bibliography/*.js'], languageOptions: { globals: globals.browser } },
  {
    files: ['tests/*.js', 'tools/*.js', '*.config.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } }
  }
];
