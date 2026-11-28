const el = id => document.getElementById(id);
const svgNS = 'http://www.w3.org/2000/svg';
const modes = {
  words: ['Title and abstract wording', 'The eight closest papers by cosine distance in the word vectors supplied to UMAP.'],
  map: ['Closest on the map', 'The eight closest dots by straight-line distance in the finished plot. Compare their ranks before and after UMAP.'],
  references: ['Shared references', 'Ranked by similarity of the weighted reference lists. A work cited by only a few papers in this bibliography carries more weight.'],
  checked: ['Checked connections', 'Comparisons I checked in the papers, listed in editorial order. Follow the links to see the evidence.'],
  topic: ['Bibliography headings', 'Papers under the same heading come first, followed by papers in the same section. Within each group, the closest publication years come first.']
};
const papers = new Map();
const paperIndex = new Map();
const checked = new Map();
let referenceTitles = {};
let referenceFrequency = {};
let referenceCoverage = 0;
let state = {};
let map, baseBox, overlay, zoom = 1;
let index, indexRequest;
let queryLimit = 8;
const points = new Map();

function node(tag, text, className) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
}
function link(label, url) {
  const a = node('a', label);
  a.href = url;
  return a;
}
function button(label, action, className) {
  const b = node('button', label, className);
  b.type = 'button';
  b.addEventListener('click', action);
  return b;
}
function svgNode(tag, attrs) {
  const n = document.createElementNS(svgNS, tag);
  for (const [key, value] of Object.entries(attrs)) n.setAttribute(key, value);
  return n;
}
async function readJSON(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error('Could not load ' + path);
  return res.json();
}
const cite = p => p.cite + ' (' + p.year + ')';
const publication = p => [p.publication, p.year].filter(Boolean).join(' · ');
const citationTip = node('div',undefined,'paper-tooltip');
citationTip.id = 'paper-tooltip';
citationTip.setAttribute('role','tooltip');
citationTip.hidden = true;
document.body.append(citationTip);
let tipAnchor;
function hideCitation() {
  if (tipAnchor) tipAnchor.removeAttribute('aria-describedby');
  tipAnchor = undefined;
  citationTip.hidden = true;
}
function showCitation(anchor, paper) {
  if (!paper || anchor === tipAnchor) return;
  hideCitation();
  const tip = citationTip;
  tip.replaceChildren(node('strong',paper.title),node('span',paper.authors),node('span',publication(paper),'tip-publication'));
  tip.hidden = false;
  tipAnchor = anchor;
  anchor.setAttribute('aria-describedby',tip.id);
  const box = anchor.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  const left = box.right + 10 + tip.offsetWidth <= width ? box.right + 10 : box.left - 10 - tip.offsetWidth;
  tip.style.left = (window.scrollX + Math.max(6,Math.min(left,width-tip.offsetWidth-6))) + 'px';
  tip.style.top = (window.scrollY + Math.max(6,Math.min(box.top,window.innerHeight-tip.offsetHeight-6))) + 'px';
}
function edges(mode) {
  if (mode === 'map') return state.mapOrder.slice(0,8);
  return mode === 'checked' ? checked.get(state.paper.id) || [] : state.paper.neighbors[mode] || [];
}
function orderOnMap(id) {
  const start = points.get(id);
  if (!start) return [];
  const x = start.cx.baseVal.value, y = start.cy.baseVal.value;
  return [...points].filter(([key]) => key !== id).map(([key,point]) => ({
    id:key, distance:Math.hypot(point.cx.baseVal.value-x,point.cy.baseVal.value-y)
  })).sort((a,b) => a.distance-b.distance || a.id.localeCompare(b.id));
}
function fromURL() {
  const url = new URL(location.href);
  const paper = papers.get(url.searchParams.get('paper')) || papers.get('damrich2026');
  const mode = url.searchParams.get('by');
  state = {paper, mode, neighbor:url.searchParams.get('neighbor')};
  reconcile();
  el('query').value = url.searchParams.get('q') || '';
  queryLimit = 8;
  render();
  updateSearch();
}
function reconcile() {
  state.mapOrder ??= orderOnMap(state.paper.id);
  const available = Object.keys(modes).filter(mode => edges(mode).length);
  if (!available.includes(state.mode)) state.mode = available[0];
  const list = edges(state.mode);
  if (!list.some(e => e.id === state.neighbor)) state.neighbor = list[0]?.id;
}
function save(method) {
  const url = new URL(location.href);
  for (const [key,val] of Object.entries({paper:state.paper.id, by:state.mode, neighbor:state.neighbor, q:el('query').value.trim()})) {
    if (val) url.searchParams.set(key, val);
    else url.searchParams.delete(key);
  }
  if (location.href !== url.href) history[method](null, '', url);
}
function startAt(id, closeResults = false) {
  if (closeResults) {
    el('query').value = '';
    updateSearch();
  }
  state = {paper:papers.get(id), mode:state.mode};
  reconcile();
  save('pushState');
  render();
}
function compare(mode, neighbor) {
  state.mode = mode;
  state.neighbor = neighbor;
  reconcile();
  save('pushState');
  render();
}
function reason(edge, position) {
  if (state.mode === 'map') return 'Distance on the map · ' + position + ' of ' + state.mapOrder.length;
  if (state.mode === 'checked') return edge.record.relation;
  if (state.mode === 'words') return 'Shared words · ' + edge.terms.join(', ');
  if (state.mode === 'references') {
    const title = edge.shared.map(id => referenceTitles[id]).find(Boolean);
    return edge.count + ' shared references' + (title ? ', including ' + title : '');
  }
  return 'Filed under ' + edge.label;
}
function renderComparison(rows) {
  const panel = el('comparison');
  panel.replaceChildren();
  const position = rows.findIndex(e => e.id === state.neighbor);
  const edge = rows[position];
  if (!edge) {
    panel.append(node('p','No neighbor with supporting evidence in this snapshot.','why'));
    return;
  }
  const target = papers.get(edge.id);
  const label = node('span', undefined, 'section-label');
  label.append(node('i', '', 'key-dot neighbor-dot'), document.createTextNode('Why this neighbor?'));
  const title = node('h3', target.title);
  const byline = node('p', target.authors + ' · ' + publication(target), 'citation');
  const text = node('p', undefined, 'why');
  const sources = node('div', undefined, 'sources');
  const rank = node('p',modes[state.mode][0] + ' · ' + (position+1) + ' of ' + rows.length,'match-rank');
  panel.append(label, rank, byline, title, text);
  const mapRank = state.mapOrder.findIndex(e => e.id === target.id) + 1;
  const wordRank = state.paper.wordRanks?.[paperIndex.get(target.id)];
  if (wordRank && mapRank) {
    const ranks = node('dl',undefined,'pair-ranks');
    for (const [label,value] of [['Wording rank before UMAP',wordRank],['Distance rank on the map',mapRank]]) {
      const row = node('div');
      row.append(node('dt',label),node('dd',value + ' of ' + state.mapOrder.length));
      ranks.append(row);
    }
    panel.append(ranks);
  }
  if (state.mode === 'checked') {
    text.textContent = edge.record.evidence;
    for (const s of edge.record.sources) sources.append(link(s.label + ' ↗', s.url));
  } else {
    if (state.mode === 'references') {
      text.textContent = 'Both papers cite ' + edge.count + ' of the same works.';
      if (edge.shared.length) {
        const refs = node('details', undefined, 'shared-list');
        refs.append(node('summary', 'See shared references, rarest first'));
        const ul = node('ul');
        for (const id of edge.shared) {
          const li = node('li');
          li.append(link(referenceTitles[id] || 'OpenAlex work ' + id, 'https://openalex.org/' + id));
          if (referenceFrequency[id]) li.append(node('span','Cited by ' + referenceFrequency[id] + ' of ' + referenceCoverage + ' papers with reference lists here','reference-frequency'));
          ul.append(li);
        }
        refs.append(ul);
        panel.append(refs);
      }
    } else if (state.mode === 'words') {
      const fields = state.paper.hasAbstract && target.hasAbstract ? 'titles and abstracts' : 'available titles and abstracts';
      text.textContent = 'The strongest matching words in their ' + fields + ' are ' + edge.terms.join(', ') + '.';
    } else if (state.mode === 'map') {
      const reverse = target.wordRanks?.[paperIndex.get(state.paper.id)];
      text.textContent = reverse ? 'Looking back from ' + cite(target) + ', ' + cite(state.paper) + ' ranks ' + reverse + ' of ' + state.mapOrder.length + ' by wording.' : 'These dots lie close together on the two-dimensional map.';
    } else {
      text.textContent = 'The annotated bibliography puts both papers under “' + edge.label + '”.';
    }
    sources.append(link('Read ' + cite(target) + ' ↗',target.url));
  }
  panel.append(sources);
  const relatedMode = state.mode === 'checked' ? 'references' : 'checked';
  const other = edges(relatedMode).find(e => e.id === target.id);
  if (other) {
    const label = relatedMode === 'references' ? 'Compare their ' + other.count + ' shared references' : 'See the checked connection';
    panel.append(button(label,() => {
      compare(relatedMode,target.id);
      const details = panel.querySelector('.shared-list');
      if (details) details.open = true;
      panel.focus({preventScroll:true});
    },'other-signal'));
  }
  panel.append(button('Start from ' + cite(target) + ' →', () => startAt(target.id), 'switch'));
}
function render() {
  hideCitation();
  const p = state.paper;
  el('start').value = p.id;
  el('seed-cite').textContent = cite(p) + ' · ' + p.topic;
  el('seed-title').textContent = p.title;
  el('seed-link').href = p.url;
  el('seed-link').hidden = false;
  const notes = document.querySelector('.seed-notes') || node('details',undefined,'seed-notes');
  const opened = notes.open && notes.dataset.paper === p.id;
  notes.dataset.paper = p.id;
  notes.replaceChildren(node('summary','Bibliography entry'),node('p',p.authors + ' · ' + publication(p)));
  if (p.note) notes.append(node('p',p.note));
  notes.append(node('div', '', 'coverage-note'));
  notes.append(link('Open the annotated section ↗',p.bibliography));
  notes.open = opened;
  el('seed-link').after(notes);
  showPaperCoverage();
  el('neighbor-caption').textContent = 'of ' + cite(p) + (state.mode ? ' · ' + modes[state.mode][0] : '');
  const group = el('modes');
  group.replaceChildren();
  for (const [mode,[label]] of Object.entries(modes)) {
    const list = edges(mode);
    if (!list.length) continue;
    const b = button(label + ' · ' + list.length, () => {
      compare(mode);
      el('modes').querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    });
    b.setAttribute('aria-pressed', String(mode === state.mode));
    group.append(b);
  }
  const rows = edges(state.mode);
  el('mode-help').textContent = modes[state.mode]?.[1] || '';
  const list = el('neighbor-list');
  list.replaceChildren();
  for (const [i,edge] of rows.entries()) {
    const other = papers.get(edge.id);
    const b = button('', () => {
      compare(state.mode, edge.id);
      el('comparison').scrollIntoView({block:'nearest'});
      el('comparison').focus({preventScroll:true});
    }, 'row');
    b.dataset.id = edge.id;
    b.setAttribute('aria-current',String(other.id === state.neighbor));
    b.append(node('strong',cite(other)),node('span',other.title,'row-title'),node('span',reason(edge,i+1),'reason'));
    const li = node('li');
    li.append(b);
    list.append(li);
  }
  renderComparison(rows);
  highlight(rows);
}
function highlight(rows) {
  if (!map || !state.paper) return;
  overlay.replaceChildren();
  const a = points.get(state.paper.id);
  const b = points.get(state.neighbor);
  if (!a) return;
  const xy = point => [Number(point.getAttribute('cx')),Number(point.getAttribute('cy'))];
  const [ax,ay] = xy(a);
  if (b) {
    const [bx,by] = xy(b);
    overlay.append(svgNode('line',{x1:ax,y1:ay,x2:bx,y2:by,class:'bridge'}));
    for (const match of rows) {
      if (match.id === state.neighbor) continue;
      const point = points.get(match.id);
      const [cx,cy] = xy(point);
      const ring = svgNode('circle',{cx,cy,r:5.7,class:'match-marker','data-key':match.id});
      overlay.append(ring);
    }
    const diamond = svgNode('path',{d:'M 0 -8 L 8 0 L 0 8 L -8 0 Z',
      transform:'translate(' + bx + ' ' + by + ')',class:'neighbor-marker','data-key':state.neighbor});
    overlay.append(diamond);
  }
  overlay.append(svgNode('circle',{cx:ax,cy:ay,r:6.6,class:'seed-marker','data-key':state.paper.id}));
  overlay.append(svgNode('circle',{cx:ax,cy:ay,r:2,class:'seed-center'}));
  adjustZoom();
}
function adjustZoom() {
  if (!map) return;
  const [x,y,w,h] = baseBox;
  let view = baseBox;
  if (zoom > 1) {
    const dot = points.get(state.paper?.id);
    const width = w / zoom, height = h / zoom;
    const clamp = (n,low,high) => Math.max(low,Math.min(n,high));
    const left = clamp(Number(dot?.getAttribute('cx')) - width/2,x,x+w-width);
    const top = clamp(Number(dot?.getAttribute('cy')) - height/2,y,y+h-height);
    view = [left,top,width,height];
  }
  map.setAttribute('viewBox',view.join(' '));
  el('closer').disabled = zoom >= 4;
  el('farther').disabled = el('fit').disabled = zoom === 1;
}
async function loadMap() {
  const res = await fetch('map.svg');
  if (!res.ok) throw new Error('Map unavailable');
  const xml = new DOMParser().parseFromString(await res.text(),'image/svg+xml');
  if (xml.querySelector('parsererror')) throw new Error('Invalid map');
  map = document.importNode(xml.documentElement,true);
  baseBox = map.getAttribute('viewBox').trim().split(/[ ,]+/).map(Number);
  for (const point of map.querySelectorAll('circle[data-key]')) {
    points.set(point.dataset.key,point);
    point.querySelector('title')?.remove();
  }
  const colors = new Map([...points.values()].map(p => [p.dataset.section,p.getAttribute('fill')]));
  const key = el('map-key').querySelector('ul');
  for (const [section,color] of [...colors].sort()) {
    const item = node('li',section);
    item.style.setProperty('--swatch',color);
    key.append(item);
  }
  overlay = svgNode('g',{class:'overlay','aria-hidden':'true'});
  map.append(overlay);
  map.addEventListener('pointerover',event => {
    const point = event.target.closest('[data-key]');
    if (point && event.pointerType !== 'touch') showCitation(point,papers.get(point.dataset.key));
  });
  map.addEventListener('pointerout',event => {
    if (event.target.closest('[data-key]') === tipAnchor) hideCitation();
  });
  map.addEventListener('click',event => {
    const point = event.target.closest('[data-key]');
    if (point && papers.has(point.dataset.key)) startAt(point.dataset.key);
  });
  el('map').replaceChildren(map);
}
function searchTerms(query) {
  const text = query.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
    .replace(/[‐‑‒–—−]/g,'-')
    .replace(/\bfit[\s-]*sne\b/g,'fitsne').replace(/\bt[\s-]*sne\b/g,'tsne')
    .replace(/\bnon[\s-]*metric\b/g,'nonmetric').replace(/\bcoil[\s-]*20\b/g,'coil20');
  return [...new Set(text.match(/[\p{L}\p{N}]{2,}/gu) || [])];
}
function matchUnits(terms) {
  const N = index.units.length;
  const lists = terms.map(term => Object.hasOwn(index.terms,term) ? index.terms[term] : []);
  if (lists.some(list => !list.length)) return [];
  lists.sort((a,b) => a.length - b.length);
  let scores = new Map();
  for (const [column,list] of lists.entries()) {
    const df = list.length/2;
    const idf = Math.log(1 + (N - df + 0.5)/(df + 0.5));
    const next = new Map();
    for (let i=0; i<list.length; i+=2) {
      const unit = list[i];
      if (column > 0 && !scores.has(unit)) continue;
      const tf = list[i+1], length = index.units[unit][3];
      const normalized = tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * length / index.meanLength));
      next.set(unit,(scores.get(unit) || 0) + idf * normalized);
    }
    scores = next;
  }
  const byPaper = new Map();
  for (const [unit,score] of scores) {
    const [id,url,label] = index.units[unit];
    if (!papers.has(id)) continue;
    if (!byPaper.has(id)) byPaper.set(id,[]);
    byPaper.get(id).push({url,label,score,unit});
  }
  for (const units of byPaper.values()) units.sort((a,b) => b.score - a.score || a.unit - b.unit);
  return [...byPaper].sort((a,b) => b[1][0].score - a[1][0].score || a[0].localeCompare(b[0]));
}
async function ensureIndex() {
  if (!indexRequest) {
    indexRequest = readJSON('search-index.json').then(data => {
      index = data;
      index.meanLength = data.units.reduce((sum,u) => sum+u[3],0)/data.units.length;
      setCoverage(data.sources);
      showPaperCoverage();
    }).catch(e => { indexRequest = null; throw e; });
  }
  return indexRequest;
}
function availableText(p) {
  if (p.abstract) {
    const abstract = node('details', undefined, 'text-available');
    abstract.append(node('summary', 'Map abstract' + (p.abstractCredit ? ' · ' + p.abstractCredit : '')));
    for (const paragraph of p.abstract.split('\n')) abstract.append(node('p', paragraph));
    abstract.append(link('Read the source ↗', p.url));
    return abstract;
  }
  const detail = node('span', '', 'text-available');
  if (p.abstractExcerpt) {
    detail.append('The map uses the title and abstract. “' + p.abstractExcerpt + '” ', link('Read abstract ↗', p.abstractURL));
  } else if (p.hasAbstract) {
    detail.append('The map uses the title and abstract. ', link('Source ↗', p.url));
  } else {
    detail.append('The map uses the title alone.');
    if (p.note) detail.append(' The bibliography adds, “' + p.note + '”');
  }
  return detail;
}
function setCoverage(sources) {
  const n = Object.keys(sources).length;
  const missing = [...papers.values()].filter(p => !sources[p.id]);
  const details = el('missing-texts');
  details.hidden = !missing.length;
  details.querySelector('summary').textContent = 'Works without indexed full text · ' + missing.length;
  const list = details.querySelector('ul');
  for (const p of missing) {
    const item = node('li');
    item.append(link(cite(p) + ' — ' + p.title, '?paper=' + encodeURIComponent(p.id)));
    item.append(availableText(p));
    list.append(item);
  }
  if (location.hash === '#missing-texts') {
    details.closest('.methods').open = true;
    details.open = true;
  }
  const count = el('coverage-count');
  if (count) count.textContent = n + ' of ' + papers.size + ' works';
}
function showPaperCoverage() {
  const note = document.querySelector('.coverage-note');
  if (!index || !state.paper || !note) return;
  if (index.sources[state.paper.id]) {
    note.textContent = 'Included in full-text search.';
  } else {
    note.replaceChildren('You can find this work by title or author. Its full text is outside the search index.');
    if (state.paper.hasAbstract) note.append(availableText(state.paper));
    else note.append(' The map uses the title alone.');
  }
}
function titleMatches(terms) {
  const root = el('title-matches');
  root.replaceChildren();
  if (!terms.length) return;
  const matches = [...papers.values()].filter(p => {
    const tokens = searchTerms(p.title + ' ' + p.authors + ' ' + p.year);
    return terms.every(word => tokens.includes(word));
  });
  if (!matches.length) return;
  const group = node('details');
  group.open = matches.length <= 4;
  group.append(node('summary','Title or author matches · ' + matches.length));
  for (const p of matches) {
    const b = button(cite(p) + ' — ' + p.title,() => { startAt(p.id,true); el('start').focus({preventScroll:true}); });
    group.append(b);
  }
  root.append(group);
}
function sourceLinks(matches) {
  const container = node('div',undefined,'pages');
  const extra = node('details',undefined,'extra-pages');
  const links = node('div',undefined,'more-pages');
  for (const [i,m] of matches.entries()) {
    const a = link(m.label + ' ↗',m.url);
    if (i < 3) container.append(a);
    else links.append(a);
  }
  if (matches.length > 3) {
    extra.append(node('summary','+' + (matches.length-3) + ' more'),links);
    container.append(extra);
  }
  return container;
}
let searchVersion = 0;
async function updateSearch() {
  const version = ++searchVersion;
  const q = el('query').value.trim();
  el('results').hidden = !q;
  const list = el('search-list');
  list.replaceChildren();
  if (!q) return;
  const words = searchTerms(q);
  titleMatches(words);
  if (!words.length) {
    el('search-status').textContent = 'Enter a word of at least two letters or digits.';
    return;
  }
  if (!index) el('search-status').textContent = 'Loading the word index…';
  try { await ensureIndex(); } catch {
    if (version !== searchVersion) return;
    el('search-status').textContent = 'The search index could not be loaded.';
    list.append(button('Retry',updateSearch,'more'));
    return;
  }
  if (version !== searchVersion) return;
  const hits = matchUnits(words);
  const n = Object.keys(index.sources).length;
  el('search-status').textContent = hits.length ?
    hits.length + (hits.length === 1 ? ' paper matches' : ' papers match') + ' across ' + n + ' indexed texts. Select a title to start there or a location to read the passage.' :
    'No matching page or passage in the ' + n + ' indexed texts. Try fewer words.';
  for (const [id,matches] of hits.slice(0,queryLimit)) {
    const p = papers.get(id);
    const entry = node('article',undefined,'hit');
    const info = node('div');
    const pick = button(p.title,() => {
      startAt(id,true);
      el('start').focus({preventScroll:true});
    });
    pick.dataset.paper = id;
    info.append(node('div',cite(p),'hit-cite'),pick);
    entry.dataset.id = id;
    entry.append(info,sourceLinks(matches));
    list.append(entry);
  }
  if (hits.length > queryLimit) list.append(button('Show more matching papers',() => {
    queryLimit += 12;
    updateSearch();
  },'more'));
}
function bind() {
  el('comparison').tabIndex = -1;
  el('neighbor-list').addEventListener('focusin',event => {
    const row = event.target.closest('button[data-id]');
    if (row?.matches(':focus-visible')) showCitation(row,papers.get(row.dataset.id));
  });
  el('neighbor-list').addEventListener('focusout',hideCitation);
  window.addEventListener('keydown',event => { if (event.key === 'Escape') hideCitation(); });
  window.addEventListener('resize',hideCitation);
  el('start').addEventListener('change',event => startAt(event.target.value,true));
  el('closer').onclick = () => { zoom = Math.min(4, zoom*2); adjustZoom(); };
  el('farther').onclick = () => { zoom = Math.max(1, zoom/2); adjustZoom(); };
  el('fit').onclick = () => { zoom=1; adjustZoom(); };
  el('query').addEventListener('input',() => {
    queryLimit=8;
    save('replaceState');
    updateSearch();
  });
  el('clear-search').onclick = () => {
    el('query').value='';
    save('replaceState');
    updateSearch();
    el('query').focus();
  };
  el('try-search').onclick = () => {
    el('query').value='isotonic regression';
    queryLimit=8;
    save('pushState');
    updateSearch();
    el('query').focus({preventScroll:true});
  };
  window.addEventListener('popstate',fromURL);
}
async function init() {
  const [catalog,relations] = await Promise.all([readJSON('papers.json?v=2'),readJSON('connections.json?v=2'),
    loadMap().catch(() => { el('map').textContent = 'The map could not be loaded. Use the paper menu and neighbor lists to explore.'; })]);
  const records = catalog.papers;
  referenceTitles = catalog.referenceTitles;
  referenceFrequency = catalog.referenceFrequency || {};
  referenceCoverage = records.filter(p => p.refCount > 0).length;
  for (const [i,p] of records.entries()) {
    papers.set(p.id,p);
    paperIndex.set(p.id,i);
  }
  for (const record of relations) {
    for (const [id,other] of [[record.a,record.b],[record.b,record.a]]) {
      if (!checked.has(id)) checked.set(id,[]);
      checked.get(id).push({id:other,record});
    }
  }
  const selector = el('start');
  selector.replaceChildren();
  for (const p of [...records].sort((a,b) => a.cite.localeCompare(b.cite,'en') || a.year-b.year || a.title.localeCompare(b.title))) {
    selector.add(new Option(cite(p) + ' — ' + p.title,p.id));
  }
  selector.disabled = false;
  el('map-count').textContent = papers.size + ' papers';
  const nAbstract = records.filter(p => p.hasAbstract).length;
  const coverage = el('word-coverage');
  if (coverage) coverage.textContent = nAbstract + ' works supply a title and abstract, and ' + (papers.size-nAbstract) + ' supply their title alone.';
  bind();
  fromURL();
  // Fetch page postings after the map request so browsing the catalog works independently.
  ensureIndex().catch(() => {});
}
init().catch(() => {
  el('error').hidden = false;
  el('error').textContent = 'The paper records could not be loaded. Reload the page or open the annotated bibliography above.';
  el('seed-title').textContent = 'Paper records unavailable';
  el('try-search').disabled = el('query').disabled = true;
});
