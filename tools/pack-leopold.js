// Ship the same typography in the standalone HTML and the single-file offline download.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { format, resolveConfig } from 'prettier';

const file = 'docs/leopold.html';
const html = readFileSync(file, 'utf8');
const font = readFileSync('site/stix-two-text-latin.woff2').toString('base64');
const license = readFileSync('site/STIX-LICENSE.txt', 'utf8').trim();
const css = readFileSync('site/profile.css', 'utf8').replace(
  'stix-two-text-latin.woff2',
  'data:font/woff2;base64,' + font
);
const block = /\/\* Begin site\/profile.css \*\/[\s\S]*?\/\* End site\/profile.css \*\//;
if (!block.test(html)) throw new Error('Missing profile.css markers in ' + file);
const styles = `/* Begin site/profile.css */
/*
${license}
*/
${css}/* End site/profile.css */`;
const packed = await format(
  html.replace(block, () => styles),
  {
    ...(await resolveConfig(file)),
    filepath: file
  }
);
if (packed !== html) writeFileSync(file, packed);
execFileSync('zip', ['-qjX', 'docs/leopold.zip', file]);
