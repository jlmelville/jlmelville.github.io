// Check the two call sites with normal JS inference. The library itself gets strict tsc.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { offlineBlock } from './offline-block.js';
import config from '../tsconfig.json' with { type: 'json' };

const atlas = 'optimizer-atlas/index.html';
const paper = 'bibliography/explorer.js';
const options = {
  ...ts.convertCompilerOptionsFromJson(config.compilerOptions, process.cwd()).options,
  noImplicitAny: false,
  strictNullChecks: false
};
const host = ts.createCompilerHost(options);
const read = host.readFile;
host.readFile = (path) => {
  if (resolve(path) === resolve(atlas + '.js')) {
    return offlineBlock(readFileSync(atlas, 'utf8'), atlas, 'script');
  }
  // Browser imports may include a cache version.
  if (resolve(path) === resolve(paper)) return read(path).replace(/\.js\?v=\d+/g, '.js');
  return read(path);
};
const files = [paper, atlas + '.js'];
const program = ts.createProgram(files, options, host);
for (const file of files) {
  const source = program.getSourceFile(file);
  if (!source) throw Error('Missing ' + file);
  const issues = ts.getPreEmitDiagnostics(program, source);
  if (issues.length) {
    console.error(ts.formatDiagnostics(issues, host));
    process.exitCode = 1;
  }
}
