import { readFileSync } from 'node:fs';
import { ESLint } from 'eslint';
import stylelint from 'stylelint';
import { offlineBlock } from './offline-block.js';

const eslint = new ESLint();
for (const file of ['docs/leopold.html', 'optimizer-atlas/index.html']) {
  const html = readFileSync(file, 'utf8');
  const [script] = await eslint.lintText(offlineBlock(html, file, 'script'), {
    filePath: 'site/offline.js'
  });
  const {
    results: [style]
  } = await stylelint.lint({
    code: offlineBlock(html, file, 'style'),
    codeFilename: 'site/offline.css'
  });
  for (const issue of [...script.messages, ...style.warnings]) {
    console.error(`${file}:${issue.line}:${issue.column} ${issue.message ?? issue.text}`);
    process.exitCode = 1;
  }
}
