export function node(tag, text, className) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
}
export function link(label, url) {
  const a = node('a', label);
  a.href = url;
  return a;
}
export function button(label, action, className) {
  const b = node('button', label, className);
  b.type = 'button';
  b.addEventListener('click', action);
  return b;
}
export async function readJSON(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error('Could not load ' + path);
  return res.json();
}

export function searchTerms(query) {
  const text = query
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[‐‑‒–—−]/g, '-')
    .replace(/\bfit[\s-]*sne\b/g, 'fitsne')
    .replace(/\bt[\s-]*sne\b/g, 'tsne')
    .replace(/\bnon[\s-]*metric\b/g, 'nonmetric')
    .replace(/\bcoil[\s-]*20\b/g, 'coil20');
  return [...new Set(text.match(/[\p{L}\p{N}]{2,}/gu) || [])];
}
function matchUnits(index, terms) {
  const N = index.units.length;
  const lists = terms.map((term) => (Object.hasOwn(index.terms, term) ? index.terms[term] : []));
  if (lists.some((list) => !list.length)) return [];
  lists.sort((a, b) => a.length - b.length);
  let scores = new Map();
  for (const [column, list] of lists.entries()) {
    const df = list.length / 2;
    const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
    const next = new Map();
    for (let i = 0; i < list.length; i += 2) {
      const unit = list[i];
      if (column > 0 && !scores.has(unit)) continue;
      const tf = list[i + 1],
        length = index.units[unit][3];
      const normalized = (tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * length) / index.meanLength));
      next.set(unit, (scores.get(unit) || 0) + idf * normalized);
    }
    scores = next;
  }
  const byPaper = new Map();
  for (const [unit, score] of scores) {
    const [id, url, label] = index.units[unit];
    if (!byPaper.has(id)) byPaper.set(id, []);
    byPaper.get(id).push({ url, label, score, unit });
  }
  for (const units of byPaper.values()) units.sort((a, b) => b.score - a.score || a.unit - b.unit);
  return [...byPaper].sort((a, b) => b[1][0].score - a[1][0].score || a[0].localeCompare(b[0]));
}

const el = (id) => document.getElementById(id);
let indexRequest;
export function loadIndex() {
  indexRequest ??= readJSON('search-index.json?v=3')
    .then((index) => {
      index.meanLength = index.units.reduce((sum, unit) => sum + unit[3], 0) / index.units.length;
      return index;
    })
    .catch((error) => {
      indexRequest = undefined;
      throw error;
    });
  return indexRequest;
}

export function createFinder(papers, { pick, close, changeQuery, showOnMap }) {
  const dialog = el('finder');
  const input = el('query');
  const catalog = el('catalog-results');
  const passages = el('passages');
  const records = [...papers.values()].sort(
    (a, b) => a.cite.localeCompare(b.cite, 'en') || a.year - b.year
  );
  const tokens = new Map(
    records.map((p) => [p.id, searchTerms(p.title + ' ' + p.authors + ' ' + p.year)])
  );
  let version = 0;

  function heading(label, ids, fullText = false) {
    const query = input.value.trim();
    const row = node('div', undefined, 'map-search-actions');
    row.append(node('h3', label + ' · ' + ids.length));
    if (showOnMap && query && ids.length) {
      const show = button('Show on map', () => showOnMap({ query, ids, fullText }), 'map-show');
      show.setAttribute('aria-label', 'Show on map · ' + label);
      row.append(show);
    }
    return row;
  }

  function result(p) {
    const b = button('', () => pick(p.id), 'find-result');
    const queryWords = searchTerms(input.value);
    const names = p.authors
      .split(', ')
      .filter((name) => searchTerms(name).some((t) => queryWords.some((q) => t.startsWith(q))));
    const byline = names.length ? names.join(', ') : p.cite;
    b.append(node('strong', p.title), node('span', byline + ' · ' + p.year));
    b.dataset.id = p.id;
    return b;
  }
  function listPapers(matches, limit = 12) {
    catalog.replaceChildren(
      heading(
        input.value.trim() ? 'Titles and authors' : 'All papers',
        matches.map((p) => p.id)
      )
    );
    for (const p of matches.slice(0, limit)) {
      const row = node('div', undefined, 'catalog-item');
      row.append(result(p));
      catalog.append(row);
    }
    if (matches.length > limit)
      catalog.append(
        button(
          'Show more papers',
          () => {
            listPapers(matches, limit + 20);
            catalog.querySelectorAll('.find-result')[limit]?.focus();
          },
          'text-button'
        )
      );
  }
  function renderTitles() {
    version++;
    const q = input.value.trim();
    const words = searchTerms(q);
    const prefixes = words.length ? words : [q.toLowerCase()];
    const matches = q
      ? records.filter((p) => prefixes.every((w) => tokens.get(p.id).some((t) => t.startsWith(w))))
      : records;
    listPapers(matches);
    passages.replaceChildren();
    el('passage-submit').disabled = !words.length;
    el('search-status').textContent = matches.length + ' matching titles or authors.';
    dialog.querySelector('.finder-body').scrollTop = 0;
  }
  function showHits(hits, limit = 8) {
    passages.replaceChildren(
      heading(
        'Papers with matching pages or sections',
        hits.map(([id]) => id),
        true
      )
    );
    if (!hits.length)
      passages.append(node('p', 'No indexed page or passage contains all those words.'));
    for (const [id, locations] of hits.slice(0, limit)) {
      const hit = node('article', undefined, 'hit');
      hit.dataset.id = id;
      hit.append(result(papers.get(id)));
      const links = node('div', undefined, 'pages');
      for (const location of locations.slice(0, 3))
        links.append(link(location.label, location.url));
      if (locations.length > 3) {
        const more = node('details', undefined, 'more-pages');
        more.append(node('summary', locations.length - 3 + ' more'));
        for (const location of locations.slice(3)) more.append(link(location.label, location.url));
        links.append(more);
      }
      hit.append(links);
      passages.append(hit);
    }
    if (hits.length > limit)
      passages.append(
        button(
          'Show more passage matches',
          () => {
            showHits(hits, limit + 10);
            passages.querySelectorAll('.find-result')[limit]?.focus();
          },
          'text-button'
        )
      );
    el('search-status').textContent = hits.length + ' papers have matching passages.';
  }
  async function searchPassages() {
    const words = searchTerms(input.value.trim());
    if (!words.length) return;
    const request = ++version;
    input.focus();
    passages.replaceChildren(node('p', 'Looking up passages…'));
    el('search-status').textContent = 'Looking up passages.';
    try {
      const index = await loadIndex();
      if (version === request) showHits(matchUnits(index, words));
    } catch {
      if (version !== request) return;
      el('search-status').textContent = 'The passage index could not be loaded.';
      passages.replaceChildren(
        node('p', 'The passage index could not be loaded.'),
        button('Try again', searchPassages, 'text-button')
      );
    }
  }
  input.addEventListener('input', () => {
    renderTitles();
    changeQuery(input.value);
  });
  el('search-form').addEventListener('submit', (event) => {
    event.preventDefault();
    searchPassages();
  });
  el('close-search').onclick = close;
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    if (event.target !== input && !event.target.matches('.find-result')) return;
    const buttons = [...dialog.querySelectorAll('.find-result')];
    const index = buttons.indexOf(event.target);
    event.preventDefault();
    const next = index + (event.key === 'ArrowDown' ? 1 : -1);
    if (next < 0) input.focus();
    else buttons[Math.min(next, buttons.length - 1)]?.focus();
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom
    )
      close();
  });
  return {
    open(q, fullText = true) {
      if (!dialog.open) dialog.showModal();
      input.value = q;
      renderTitles();
      if (q && fullText) searchPassages();
      input.focus();
    },
    hide() {
      version++;
      if (dialog.open) dialog.close();
    }
  };
}
