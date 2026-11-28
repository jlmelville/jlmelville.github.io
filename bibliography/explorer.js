import {button, createFinder, link, loadIndex, node, readJSON} from './finder.js?v=4';

const el = id => document.getElementById(id);
const modes = {
  words: ['Wording','Ranked by title and abstract wording. Even a close match can land across the map.'],
  references: ['References','Ranked by shared references. Less common citations count for more. The dots stay in place.'],
  checked: ['Notes','I’ve linked a passage or figure in each paper so you can check the connection.']
};
const papers = new Map();
const checked = new Map();
const points = new Map();
let referenceTitles, referenceFrequency, finder, map, overlay, baseBox;
let seed, mode, neighbor, linked, expanded, mapOrder, zoom = 1;
const citation = p => p.authors + ' · ' + p.publication + ' · ' + p.year;
const edges = key => key === 'checked' ? checked.get(seed.id) || [] : seed.neighbors[key] || [];

const tip = node('div',undefined,'paper-tooltip');
tip.id = 'paper-tooltip';
tip.setAttribute('role','tooltip');
tip.hidden = true;
document.body.append(tip);
let tipAnchor;
function hideTip() {
  tipAnchor?.removeAttribute('aria-describedby');
  tipAnchor = undefined;
  tip.hidden = true;
}
function showTip(anchor,p) {
  hideTip();
  tipAnchor = anchor;
  tip.replaceChildren(node('strong',p.title),node('span',p.authors),node('span',p.publication + ' · ' + p.year,'tip-publication'));
  tip.hidden = false;
  anchor.setAttribute('aria-describedby',tip.id);
  const r = anchor.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  const x = r.right+12+tip.offsetWidth < width ? r.right+12 : r.left-12-tip.offsetWidth;
  tip.style.left = Math.max(6,Math.min(x,width-tip.offsetWidth-6)) + 'px';
  tip.style.top = Math.max(6,Math.min(r.top,innerHeight-tip.offsetHeight-6)) + 'px';
}
function svgNode(tag, attrs) {
  const item = document.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [name,value] of Object.entries(attrs)) item.setAttribute(name,value);
  return item;
}
function rankOnMap(id) {
  const a = points.get(id);
  if (!a) return new Map();
  const d = p => Math.hypot(p.cx.baseVal.value-a.cx.baseVal.value,p.cy.baseVal.value-a.cy.baseVal.value);
  const order = [...points].filter(([key]) => key !== id).sort((a,b) => d(a[1])-d(b[1]) || a[0].localeCompare(b[0]));
  return new Map(order.map(([key],i) => [key,i+1]));
}
async function loadMap() {
  const response = await fetch('map.svg');
  if (!response.ok) throw Error('Could not load the map');
  const svg = new DOMParser().parseFromString(await response.text(),'image/svg+xml').documentElement;
  if (svg.localName !== 'svg') throw Error('Invalid map');
  map = document.importNode(svg,true);
  baseBox = map.getAttribute('viewBox').split(/\s+/).map(Number);
  const colors = new Map();
  for (const dot of map.querySelectorAll('circle[data-key]')) {
    points.set(dot.dataset.key,dot);
    dot.querySelector('title')?.remove();
    colors.set(dot.dataset.section,dot.getAttribute('fill'));
  }
  for (const [section,color] of [...colors].sort()) {
    const li = node('li',section);
    li.style.setProperty('--swatch',color);
    el('map-key').querySelector('ul').append(li);
  }
  overlay = svgNode('g',{class:'overlay','aria-hidden':'true'});
  map.append(overlay);
  map.addEventListener('pointerover',event => {
    const dot = event.target.closest('[data-key]');
    if (dot && papers.has(dot.dataset.key) && event.pointerType !== 'touch') showTip(dot,papers.get(dot.dataset.key));
  });
  map.addEventListener('pointerout',hideTip);
  map.addEventListener('click',event => {
    let dot = event.target.closest('[data-key]');
    if (!dot && event.pointerType === 'touch') {
      const transform = map.getScreenCTM();
      const tap = new DOMPoint(event.clientX,event.clientY).matrixTransform(transform.inverse());
      let nearest = 12 / transform.a;
      for (const point of points.values()) {
        const distance = Math.hypot(tap.x-point.cx.baseVal.value,tap.y-point.cy.baseVal.value);
        if (distance < nearest) { nearest = distance; dot = point; }
      }
    }
    if (dot && papers.has(dot.dataset.key)) startAt(dot.dataset.key);
  });
  el('map').replaceChildren(map);
}
function plot(rows) {
  if (!map) return;
  hideTip();
  overlay.replaceChildren();
  const a = points.get(seed.id), b = points.get(neighbor);
  if (!a) return;
  const cx = a.cx.baseVal.value, cy = a.cy.baseVal.value;
  if (b) overlay.append(svgNode('line',{x1:cx,y1:cy,x2:b.cx.baseVal.value,y2:b.cy.baseVal.value,class:'bridge'}));
  for (const edge of rows) {
    const p = points.get(edge.id);
    if (p && edge.id !== neighbor) overlay.append(svgNode('circle',{cx:p.cx.baseVal.value,cy:p.cy.baseVal.value,r:5.7,class:'match-marker','data-key':edge.id}));
  }
  if (b) overlay.append(svgNode('path',{d:'M 0 -6.8 L 6.8 0 L 0 6.8 L -6.8 0 Z',transform:'translate('+b.cx.baseVal.value+' '+b.cy.baseVal.value+')',class:'neighbor-marker','data-key':neighbor}));
  overlay.append(svgNode('circle',{cx,cy,r:6.6,class:'seed-marker','data-key':seed.id}),svgNode('circle',{cx,cy,r:2,class:'seed-center'}));
  setZoom(zoom);
}
function previewPaper(id) {
  if (!overlay) return;
  overlay.querySelector('.preview-ring')?.remove();
  const p = points.get(id);
  if (p) overlay.append(svgNode('circle',{
    cx:p.cx.baseVal.value, cy:p.cy.baseVal.value, r:9, class:'preview-ring'
  }));
}
function setZoom(value) {
  if (!map) return;
  zoom = value;
  const [x,y,w,h] = baseBox;
  const dot = points.get(seed.id);
  const width = w/zoom, height = h/zoom;
  const left = Math.max(x,Math.min(dot.cx.baseVal.value-width/2,x+w-width));
  const top = Math.max(y,Math.min(dot.cy.baseVal.value-height/2,y+h-height));
  map.setAttribute('viewBox',[left,top,width,height].join(' '));
  el('closer').disabled = zoom >= 4;
  el('farther').disabled = zoom <= 1;
  hideTip();
}

function save(method) {
  const url = new URL(location.href);
  url.searchParams.delete('layout');
  url.searchParams.delete('q');
  url.searchParams.set('paper',seed.id);
  url.searchParams.set('by',linked ? 'paper' : mode);
  if (neighbor) url.searchParams.set('neighbor',neighbor);
  else url.searchParams.delete('neighbor');
  if (url.href !== location.href) history[method](null,'',url);
}
function chooseSeed(id,by,other) {
  seed = papers.get(id) || papers.get('damrich2026');
  const available = Object.keys(modes).filter(key => edges(key).length);
  mode = available.includes(by) ? by : available[0];
  // Old links from either layout can still open a particular pair.
  if (other && !edges(mode).some(e => e.id === other)) {
    mode = available.find(key => edges(key).some(e => e.id === other)) || mode;
  }
  linked = papers.has(other) && other !== seed.id && !edges(mode).some(e => e.id === other);
  if (linked) mode = 'words';
  neighbor = (linked || edges(mode).some(e => e.id === other)) ? other : edges(mode)[0]?.id;
  expanded = true;
  mapOrder = rankOnMap(seed.id);
  el('seed-title').textContent = seed.title;
  el('seed-cite').textContent = citation(seed);
  el('seed-link').href = seed.url;
  el('seed-link').hidden = false;
  const note = el('entry-note');
  note.hidden = true;
  el('entry-toggle').hidden = false;
  el('entry-toggle').setAttribute('aria-expanded','false');
  note.replaceChildren();
  if (seed.note) note.append(node('p',seed.note));
  const sources = node('div',undefined,'sources');
  sources.append(link('Annotated bibliography ↗',seed.bibliography));
  for (const source of seed.noteLinks || []) sources.append(link(source.label,source.url));
  note.append(sources);
  renderNeighbors();
}
function startAt(id,fromFinder=false) {
  finder.hide();
  chooseSeed(id,mode);
  save(fromFinder ? 'replaceState' : 'pushState');
  if (fromFinder) {
    el('seed-title').focus({preventScroll:true});
    el('seed-title').scrollIntoView({block:'nearest'});
  }
}
function fromURL() {
  const url = new URL(location.href);
  chooseSeed(url.searchParams.get('paper'),url.searchParams.get('by'),url.searchParams.get('neighbor'));
  if (url.searchParams.has('q')) finder.open(url.searchParams.get('q'));
  else finder.hide();
}
function sharedRefs(edge) {
  const detail = node('details',undefined,'shared-list');
  detail.append(node('summary','See the shared references'));
  const list = node('ul');
  for (const id of edge.shared) {
    const li = node('li');
    li.append(link(referenceTitles[id] || 'OpenAlex work '+id,'https://openalex.org/'+id));
    if (referenceFrequency[id]) li.append(' · cited by '+referenceFrequency[id]+' here');
    list.append(li);
  }
  detail.append(list);
  return detail;
}
function evidence(edge,p) {
  const box = node('div',undefined,'evidence');
  box.id = 'evidence-'+p.id;
  if (edge.terms) box.append(node('p','The strongest matching words are '+edge.terms.join(', ')+'.','why'));
  if (edge.count) box.append(node('p','Both papers cite '+edge.count+' of the same works.','why'),sharedRefs(edge));
  const note = edges('checked').find(e => e.id === p.id)?.record;
  if (note) {
    box.append(node('p',note.evidence,'why'));
    const sources = node('div',undefined,'sources');
    for (const source of note.sources) sources.append(link(source.label+' ↗',source.url));
    box.append(sources);
  }
  const wordRank = seed.wordRanks[p.position], mapRank = mapOrder.get(p.id);
  const ranks = ['Wording rank '+wordRank];
  if (mapRank) ranks.push('Map rank '+mapRank);
  box.append(node('p',ranks.join(' · '),'ranks'));
  const actions = node('div',undefined,'paper-links');
  actions.append(link('Read paper ↗',p.url),button('Start here →',() => {
    startAt(p.id);
    el('seed-title').focus({preventScroll:true});
    el('seed-title').scrollIntoView({block:'nearest'});
  },'advance'));
  box.append(actions);
  return box;
}
function renderNeighbors(focusId) {
  const group = el('modes');
  group.replaceChildren();
  for (const [key,[label]] of Object.entries(modes)) {
    if (!edges(key).length) continue;
    const b = button(label,() => {
      mode = key;
      linked = false;
      if (!edges(key).some(e => e.id === neighbor)) neighbor = edges(key)[0].id;
      expanded = true;
      save('pushState');
      renderNeighbors();
      group.querySelector('[aria-pressed=true]').focus({preventScroll:true});
    });
    b.setAttribute('aria-pressed',String(!linked && mode === key));
    group.append(b);
  }
  const rows = linked ? [{id:neighbor},...edges(mode)] : edges(mode);
  el('mode-help').textContent = linked ? 'Your linked pair, followed by the closest wording matches.' : modes[mode][1];
  const list = el('neighbor-list');
  const frag = document.createDocumentFragment();
  for (const [i,edge] of rows.entries()) {
    const p = papers.get(edge.id), active = p.id === neighbor;
    const li = node('li',undefined,active ? 'neighbor active' : 'neighbor');
    const b = button('',() => {
      expanded = neighbor !== p.id || !expanded;
      neighbor = p.id;
      if (linked && i > 0) linked = false;
      save('pushState');
      renderNeighbors(p.id);
      document.activeElement.scrollIntoView({block:'nearest'});
    },'row');
    b.dataset.id = p.id;
    b.addEventListener('pointerenter',event => { if (event.pointerType === 'mouse') previewPaper(p.id); });
    b.addEventListener('pointerleave',() => previewPaper());
    b.addEventListener('focus',() => { if (b.matches(':focus-visible')) previewPaper(p.id); });
    b.addEventListener('blur',() => previewPaper());
    b.setAttribute('aria-expanded',String(active && expanded));
    if (active && expanded) b.setAttribute('aria-controls','evidence-'+p.id);
    const symbol = active ? node('i',undefined,'mark selected') : node('span',String(linked ? i : i+1),'ord');
    symbol.setAttribute('aria-hidden','true');
    const title = node('span');
    const byline = active && expanded ? citation(p) : p.cite+' · '+p.year;
    title.append(node('span',p.title,'title'),node('span',byline,'byline'));
    b.append(symbol,title);
    li.append(b);
    if (active && expanded) li.append(evidence(edge,p));
    frag.append(li);
  }
  list.replaceChildren(frag);
  plot(rows);
  if (focusId) list.querySelector('[data-id="'+focusId+'"]')?.focus({preventScroll:true});
}

async function showCoverage() {
  const list = el('missing-texts').querySelector('ul');
  if (list.dataset.ready) return;
  list.replaceChildren(node('li','Loading coverage…'));
  try {
    const index = await loadIndex();
    list.replaceChildren();
    const missing = [...papers.values()].filter(p => !index.sources[p.id]);
    for (const p of missing) {
      const li = node('li');
      li.append(link(p.cite+' ('+p.year+') · '+p.title,'?paper='+p.id));
      if (p.abstract) {
        const abstract = node('details');
        abstract.append(node('summary','Abstract'+(p.abstractCredit ? ' · '+p.abstractCredit : '')));
        for (const paragraph of p.abstract.split('\n')) abstract.append(node('p',paragraph));
        li.append(abstract);
      } else if (p.abstractExcerpt) {
        li.append(node('p',p.abstractExcerpt),link('Source ↗',p.abstractURL));
      }
      list.append(li);
    }
    list.dataset.ready = 'true';
  } catch {
    list.replaceChildren(node('li','Coverage is unavailable. Close and reopen to retry.'));
  }
}
async function init() {
  const [catalog,relations] = await Promise.all([readJSON('papers.json?v=2'),readJSON('connections.json?v=3'),
    loadMap().catch(() => { el('map').append(node('p','The map could not be loaded. Use “Find a paper” to browse the bibliography.','map-tip')); })]);
  referenceTitles = catalog.referenceTitles;
  referenceFrequency = catalog.referenceFrequency;
  catalog.papers.forEach((p,i) => { p.position = i; papers.set(p.id,p); });
  for (const record of relations) {
    for (const [id,other] of [[record.a,record.b],[record.b,record.a]]) {
      if (!checked.has(id)) checked.set(id,[]);
      checked.get(id).push({id:other,record});
    }
  }
  finder = createFinder(papers,id => startAt(id,true),() => {
    finder.hide();
    if (history.state?.finder) history.back();
    else save('replaceState');
    el('open-search').focus({preventScroll:true});
  },q => {
    const url = new URL(location.href);
    url.searchParams.set('q',q);
    history.replaceState(history.state,'',url);
  });
  el('map-count').textContent = papers.size+' papers · TF–IDF of titles and abstracts';
  const n = catalog.papers.filter(p => p.hasAbstract).length;
  el('coverage-text').textContent = n+' of the '+papers.size+' works have an abstract. The other '+(papers.size-n)+' contribute their titles.';
  el('seed-title').tabIndex = -1;
  el('open-search').onclick = () => {
    hideTip();
    const url = new URL(location.href);
    url.searchParams.set('q','');
    history.pushState({finder:true},'',url);
    finder.open('');
  };
  el('open-search').disabled = false;
  el('entry-toggle').onclick = () => {
    const note = el('entry-note');
    note.hidden = !note.hidden;
    el('entry-toggle').setAttribute('aria-expanded',String(!note.hidden));
  };
  el('closer').onclick = () => setZoom(Math.min(zoom*2,4));
  el('farther').onclick = () => setZoom(Math.max(zoom/2,1));
  el('missing-texts').addEventListener('toggle',() => { if (el('missing-texts').open) showCoverage(); });
  if (location.hash === '#missing-texts') el('methods').open = el('missing-texts').open = true;
  window.addEventListener('popstate',fromURL);
  window.addEventListener('keydown',event => { if (event.key === 'Escape') hideTip(); });
  window.addEventListener('scroll',hideTip,{passive:true});
  window.addEventListener('resize',hideTip);
  fromURL();
}
init().catch(() => {
  el('error').hidden = false;
  el('error').textContent = 'The paper records could not be loaded. Reload the page or follow the bibliography link above.';
  el('seed-title').textContent = 'Paper records unavailable';
});
