// Both offline pages have one inline module or classic script, plus JSON data.
// Preserve the original line numbers for lint and type diagnostics.
export function offlineBlock(html, file, tag) {
  const re = new RegExp(`<${tag}(?: type="module")?>([\\s\\S]*?)</${tag}>`, 'g');
  const matches = [...html.matchAll(re)];
  if (matches.length !== 1) throw new Error(`Expected one <${tag}> in ${file}`);
  const [match] = matches;
  return html.slice(0, match.index).replace(/[^\n]/g, '') + match[1];
}
