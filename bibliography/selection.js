// A shared link may name a pair that is no longer in any of the short lists.
/** @param {{paper?: string, by?: string, neighbor?: string}} request */
export function selectPair(papers, notes, request) {
  const { paper, by, neighbor } = request;
  const seed = papers.get(paper) ?? papers.get('damrich2026');
  const matches = {
    words: seed.neighbors.words,
    references: seed.neighbors.references,
    checked: notes.get(seed.id) ?? []
  };
  const available = Object.keys(matches).filter((key) => matches[key].length);
  const contains = (key) => matches[key].some((edge) => edge.id === neighbor);
  let mode = available.includes(by) ? by : available[0];
  if (papers.has(neighbor) && neighbor !== seed.id) {
    if (!contains(mode)) mode = available.find(contains);
    return { seed, matches, mode: mode ?? 'words', neighbor, linked: !mode };
  }
  return { seed, matches, mode, neighbor: matches[mode][0].id, linked: false };
}

export function pairURL(href, { seed, mode, neighbor, linked }, clearAnchor = false) {
  const url = new URL(href);
  if (clearAnchor) url.hash = '';
  url.searchParams.delete('layout');
  url.searchParams.delete('q');
  url.searchParams.set('paper', seed.id);
  url.searchParams.set('by', linked ? 'paper' : mode);
  url.searchParams.set('neighbor', neighbor);
  return url;
}
