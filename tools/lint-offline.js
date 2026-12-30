// Both offline pages embed their code. Skip the JSON data and preserve line numbers.
import { readFileSync } from 'node:fs';
import { ESLint } from 'eslint';
import stylelint from 'stylelint';

const eslint = new ESLint();
for (const file of ['docs/leopold.html', 'optimizer-atlas/index.html']) {
  const html = readFileSync(file, 'utf8');
  function block(tag) {
    const re = new RegExp(`<${tag}(?: type="module")?>([\\s\\S]*?)</${tag}>`, 'g');
    const matches = [...html.matchAll(re)];
    if (matches.length !== 1) throw new Error(`Expected one <${tag}> in ${file}`);
    const [match] = matches;
    const padding = html.slice(0, match.index).replace(/[^\n]/g, '');
    return padding + match[1];
  }
  const [script] = await eslint.lintText(block('script'), { filePath: 'site/offline.js' });
  const {
    results: [style]
  } = await stylelint.lint({ code: block('style'), codeFilename: 'site/offline.css' });
  for (const issue of [...script.messages, ...style.warnings]) {
    console.error(`${file}:${issue.line}:${issue.column} ${issue.message ?? issue.text}`);
    process.exitCode = 1;
  }
}
