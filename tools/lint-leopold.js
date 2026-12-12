// The offline explorer ships as one file. Lint only the authored blocks, preserving line numbers.
import { readFileSync } from 'node:fs';
import { ESLint } from 'eslint';
import stylelint from 'stylelint';

const file = 'docs/leopold.html';
const html = readFileSync(file, 'utf8');
function block(tag) {
  const matches = [...html.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))];
  if (matches.length !== 1) throw new Error(`Expected one plain <${tag}> in ${file}`);
  const [match] = matches;
  const padding = html.slice(0, match.index).replace(/[^\n]/g, '');
  return padding + match[1];
}

const eslint = new ESLint();
const [script] = await eslint.lintText(block('script'), { filePath: 'site/leopold.js' });
const {
  results: [style]
} = await stylelint.lint({ code: block('style'), codeFilename: 'site/leopold.css' });
for (const issue of [...script.messages, ...style.warnings]) {
  console.error(`${file}:${issue.line}:${issue.column} ${issue.message ?? issue.text}`);
  process.exitCode = 1;
}
