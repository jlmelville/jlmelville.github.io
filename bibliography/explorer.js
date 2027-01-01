import { button, createFinder, link, loadIndex, node, readJSON } from './finder.js?v=8';
import { selectPair, pairURL } from './selection.js';

const el = (id) => document.getElementById(id);
const getButton = (id) => /** @type {HTMLButtonElement} */ (el(id));
const getDetails = (id) => /** @type {HTMLDetailsElement} */ (el(id));
const modes = {
  words: ['Wording', el('mode-help').textContent],
  references: [
    'References',
    'Click a dot to find papers that cite the same work, with rarer references counting for more.'
  ],
  checked: [
    'Reading notes',
    'Choose a paper with reading notes to see the passages or figures that connect it to its neighbors.'
  ]
};
const papers = new Map();
const checked = new Map();
const points = new Map();
const maxZoom = 4;
const markerRadius = 8;
const searchIds = new Set();
let mapSearch, searchSummary;
/** @type {import('../site/map-geometry.js').MapPoint[]} */
const coordinates = [];
/** @type {ReturnType<typeof import('../site/map-view.js').createPointView>} */
let view;
/** @type {SVGSVGElement} */
let map;
let referenceTitles, referenceFrequency, finder, overlay;
let seed, matches, mode, neighbor, linked, mapOrder;
function showCitation(host, p) {
  // Long collaborations get the same one-line citation until the reader asks for all authors.
  const authors = p.authors.split(', ');
  if (authors.length <= 4) {
    host.replaceChildren(node('p', p.authors + ' · ' + p.year), node('p', p.publication, 'venue'));
  } else {
    const names = node('details', undefined, 'author-list');
    names.append(
      node('summary', p.cite + ' · ' + p.year + ' · ' + authors.length + ' authors'),
      node('p', p.authors)
    );
    host.replaceChildren(names, node('p', p.publication, 'venue'));
  }
}

const tip = node('div', undefined, 'paper-tooltip');
tip.id = 'paper-tooltip';
tip.setAttribute('role', 'tooltip');
tip.hidden = true;
document.body.append(tip);
let tipAnchor, dismissTimer;
function cancelDismissal() {
  clearTimeout(dismissTimer);
}
function scheduleDismissal() {
  cancelDismissal();
  dismissTimer = setTimeout(() => {
    if (!tip.matches(':hover') && !tipAnchor?.matches(':hover, :focus-visible')) hideTip();
  }, 180);
}
tip.addEventListener('pointerenter', cancelDismissal);
tip.addEventListener('pointerleave', scheduleDismissal);
function hideTip() {
  cancelDismissal();
  tipAnchor?.removeAttribute('aria-describedby');
  tipAnchor = undefined;
  tip.hidden = true;
  previewPaper();
}
function showTip(anchor, p) {
  hideTip();
  tipAnchor = anchor;
  const section = node('span', p.section + ' · ' + p.year, 'tip-section');
  section.style.setProperty('--section-color', points.get(p.id).getAttribute('fill'));
  tip.replaceChildren(
    section,
    node('strong', p.title),
    node('span', p.authors),
    node('span', p.publication, 'tip-publication')
  );
  if (anchor.classList.contains('pin-label')) {
    tip.append(
      node(
        'span',
        p.id === seed.id ? 'Read starting paper details' : 'Read this comparison',
        'tip-action'
      )
    );
  } else if (p.id !== seed.id && p.id !== neighbor) {
    const match = currentRows().some((e) => e.id === p.id);
    if (match) previewPaper(p.id);
    const action = match ? 'Compare with ' + seed.cite : 'Start from this paper';
    tip.append(node('span', action, 'tip-action'));
  }
  tip.hidden = false;
  anchor.setAttribute('aria-describedby', tip.id);
  const r = anchor.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  const x = r.right + tip.offsetWidth <= width ? r.right : r.left - tip.offsetWidth;
  tip.style.left = Math.max(6, Math.min(x, width - tip.offsetWidth - 6)) + 'px';
  tip.style.top = Math.max(6, Math.min(r.top, innerHeight - tip.offsetHeight - 6)) + 'px';
}
function svgNode(tag, attrs) {
  const item = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) item.setAttribute(name, value);
  return item;
}
function rankOnMap(id) {
  if (!view) return new Map();
  const origin = coordinates.find((p) => p.id === id);
  if (!origin) return new Map();
  const d = (p) => Math.hypot(p.x - origin.x, p.y - origin.y);
  const order = coordinates
    .filter((p) => p.id !== id)
    .sort((a, b) => d(a) - d(b) || a.id.localeCompare(b.id));
  return new Map(order.map((p, i) => [p.id, i + 1]));
}

function showOverlap() {
  if (!mapOrder.size) return;
  const words = matches.words.map((edge) => edge.id);
  const nearest = [...mapOrder.keys()].slice(0, words.length);
  const both = words.filter((id) => nearest.includes(id));
  const details = el('overlap');
  details.hidden = false;
  details.querySelector('summary').textContent =
    both.length +
    ' of ' +
    words.length +
    ' wording neighbors also in the map’s top ' +
    words.length;
  const groups = el('overlap-groups');
  groups.replaceChildren();
  for (const [label, ids] of [
    ['In both lists', both],
    ['Wording only', words.filter((id) => !nearest.includes(id))],
    ['Map only', nearest.filter((id) => !words.includes(id))]
  ]) {
    if (!ids.length) continue;
    const list = node('ul');
    for (const id of ids) {
      const li = node('li');
      const url = pairURL(
        location.href,
        { seed, mode: 'words', neighbor: id, linked: false },
        true
      );
      const a = link(papers.get(id).title, url);
      // Keep a highlighted search in this tab. Copied links still describe just the pair.
      a.onclick = (event) => {
        if (!mapSearch || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        history.pushState({ mapSearch }, '', url);
        fromURL();
        el('neighbor-title').focus();
      };
      li.append(a);
      list.append(li);
    }
    groups.append(node('h3', label), list);
  }
}

function pickPaper(id) {
  if (currentRows().some((edge) => edge.id === id)) selectNeighbor(id);
  else if (id !== seed.id) startAt(id);
}
async function loadMap() {
  const [
    response,
    { createLabelPlacer, createPointChooser, createPointView, createSearchSummary }
  ] = await Promise.all([fetch('map.svg?v=7'), import('../site/map-view.js?v=2')]);
  if (!response.ok) throw Error('Could not load the map');
  const svg = new DOMParser().parseFromString(
    await response.text(),
    'image/svg+xml'
  ).documentElement;
  if (!(svg instanceof SVGSVGElement)) throw Error('Invalid map');
  map = document.importNode(svg, true);
  const sections = new Map();
  for (const dot of map.querySelectorAll('circle[data-key]')) {
    if (!(dot instanceof SVGCircleElement)) continue;
    points.set(dot.dataset.key, dot);
    coordinates.push({ id: dot.dataset.key, x: dot.cx.baseVal.value, y: dot.cy.baseVal.value });
    dot.querySelector('title')?.remove();
    const name = dot.dataset.section;
    if (!sections.has(name)) sections.set(name, []);
    sections.get(name).push(dot);
  }
  const key = getDetails('map-key');
  let highlighted;
  function highlightSection(name) {
    highlighted = name;
    for (const [section, dots] of sections) {
      for (const dot of dots) dot.classList.toggle('dimmed', Boolean(name) && section !== name);
    }
    for (const b of key.querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(b.dataset.sectionName === name));
    view.redraw();
  }
  const list = key.querySelector('ul');
  for (const [section, dots] of [...sections].sort(([a], [b]) => a.localeCompare(b))) {
    const li = node('li');
    const b = button('', () => highlightSection(highlighted === section ? undefined : section));
    b.dataset.sectionName = section;
    b.setAttribute('aria-pressed', 'false');
    b.style.setProperty('--swatch', dots[0].getAttribute('fill'));
    b.append(node('span', section), node('span', String(dots.length), 'section-count'));
    b.setAttribute('aria-label', section + ', ' + dots.length + ' papers');
    li.append(b);
    list.append(li);
  }
  key.addEventListener('toggle', () => {
    if (!key.open) highlightSection();
  });
  key.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      key.open = false;
      key.querySelector('summary').focus();
    }
  });
  overlay = svgNode('g', { class: 'overlay', 'aria-hidden': 'true' });
  const labels = svgNode('g', { class: 'paper-labels', 'aria-hidden': 'true' });
  map.append(overlay, labels);
  map.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch' || event.buttons || !(event.target instanceof Element))
      return;
    const dot = event.target.closest('[data-key]');
    const paper = papers.get(dot?.getAttribute('data-key'));
    if (paper) showTip(dot, paper);
  });
  map.addEventListener('pointerout', scheduleDismissal);
  el('map').replaceChildren(map);
  map.setAttribute('tabindex', '0');
  map.setAttribute('role', 'group');
  map.setAttribute(
    'aria-label',
    'Paper map. Left and right arrows browse neighbors. Enter starts from the selected neighbor.'
  );
  map.addEventListener('keydown', (event) => {
    if (!seed || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      stepNeighbor(event.key === 'ArrowRight' ? 1 : -1);
    } else if (event.key === 'Enter' && neighbor) {
      event.preventDefault();
      startAt(neighbor);
    }
  });
  const { x, y, width, height } = map.viewBox.baseVal;
  view = createPointView(map, {
    points: coordinates,
    extent: [x, y, width, height],
    markerRadius,
    maxZoom,
    panHost: document.querySelector('.map-pan'),
    onPick({ ids, target }) {
      if (!seed) return;
      hideTip();
      const direct = target.closest('[data-key]');
      // A label or ring identifies one paper, even in a tight cluster.
      if (direct && (direct.matches('text, .match-marker') || ids.length < 2))
        pickPaper(direct.getAttribute('data-key'));
      else if (ids.length === 1) pickPaper(ids[0]);
      else if (ids.length > 1) {
        if (searchIds.size) ids.sort((a, b) => Number(searchIds.has(b)) - Number(searchIds.has(a)));
        openChooser(ids, ids.length + ' nearby papers');
      }
    },
    draw(frame) {
      const { box, zoom } = frame;
      map.setAttribute('viewBox', box.join(' '));
      hideTip();
      getButton('closer').disabled = zoom >= maxZoom;
      getButton('farther').disabled = zoom <= 1;
      const reset = getButton('reset-map');
      reset.disabled = zoom <= 1;
      reset.textContent = zoom + '×';
      reset.setAttribute('aria-label', reset.textContent + ' — Reset map view');
      if (seed) {
        const occupied = positionPins();
        labelPapers(labels, frame, occupied, createLabelPlacer);
      }
    }
  });
  const openChooser = createPointChooser({
    describe(id) {
      const p = papers.get(id);
      const suffix = searchIds.has(id) ? ' · Search result' : '';
      return { name: p.title, detail: p.cite + ' · ' + p.year + suffix };
    },
    choose: pickPaper
  });
  searchSummary = createSearchSummary(el('paper-search'), {
    edit: () => getButton('open-search').click(),
    fit: () => view.fit([...searchIds]),
    clear: () => {
      highlightSearch(null);
      history.replaceState(null, '');
      view.redraw();
      getButton('open-search').focus({ preventScroll: true });
    }
  });
}

function highlightSearch(search) {
  mapSearch = search;
  searchIds.clear();
  for (const id of search?.ids ?? []) if (points.has(id)) searchIds.add(id);
  // Closing the color key also releases its temporary section highlight.
  if (searchIds.size) getDetails('map-key').open = false;
  map.classList.toggle('searching', searchIds.size > 0);
  for (const [id, dot] of points) {
    dot.classList.toggle('search-result', searchIds.has(id));
    dot.classList.toggle('search-dimmed', searchIds.size > 0 && !searchIds.has(id));
  }
  searchSummary(
    search?.query ?? '',
    searchIds.size,
    search?.fullText ? 'Full text' : 'Titles and authors'
  );
}

function showOnMap(search) {
  finder.hide();
  highlightSearch(search);
  save('replaceState');
  view.fit([...searchIds]);
  map.focus({ preventScroll: true });
  map.scrollIntoView({ block: 'nearest' });
}
function plot(rows) {
  if (!view) return;
  hideTip();
  pinLines = ['start', 'selected'].map((kind) =>
    svgNode('line', { class: 'pin-leader line-' + kind })
  );
  overlay.replaceChildren(...pinLines);
  const a = points.get(seed.id),
    b = points.get(neighbor);
  if (!a) return;
  const cx = a.cx.baseVal.value,
    cy = a.cy.baseVal.value;
  if (b)
    overlay.append(
      svgNode('line', {
        x1: cx,
        y1: cy,
        x2: b.cx.baseVal.value,
        y2: b.cy.baseVal.value,
        class: 'bridge'
      })
    );
  for (const edge of rows) {
    const p = points.get(edge.id);
    if (p && edge.id !== neighbor)
      overlay.append(
        svgNode('circle', {
          cx: p.cx.baseVal.value,
          cy: p.cy.baseVal.value,
          r: 5.7,
          class: 'match-marker',
          'data-key': edge.id
        })
      );
  }
  if (b)
    overlay.append(
      svgNode('path', {
        d: 'M 0 -6.8 L 6.8 0 L 0 6.8 L -6.8 0 Z',
        transform: 'translate(' + b.cx.baseVal.value + ' ' + b.cy.baseVal.value + ')',
        class: 'neighbor-marker',
        'data-key': neighbor
      })
    );
  overlay.append(
    svgNode('circle', { cx, cy, r: 6.6, class: 'seed-marker', 'data-key': seed.id }),
    svgNode('circle', { cx, cy, r: 2, class: 'seed-center' })
  );
  view.reveal([seed.id, neighbor]);
}
function previewPaper(id) {
  if (!view) return;
  overlay.querySelector('.preview')?.remove();
  const p = points.get(id);
  if (!p || id === neighbor) return;
  const a = points.get(seed.id);
  const preview = svgNode('g', { class: 'preview' });
  preview.append(
    svgNode('line', {
      x1: a.getAttribute('cx'),
      y1: a.getAttribute('cy'),
      x2: p.getAttribute('cx'),
      y2: p.getAttribute('cy'),
      class: 'preview-bridge'
    }),
    svgNode('circle', {
      cx: p.getAttribute('cx'),
      cy: p.getAttribute('cy'),
      r: 8.5,
      class: 'preview-ring'
    })
  );
  overlay.insertBefore(preview, overlay.querySelector('[data-key]'));
}
let pinLines = [];
const pinLabels = ['start', 'selected'].map((kind) => {
  const label = button(
    '',
    () => {
      const title = el(kind === 'start' ? 'seed-title' : 'neighbor-title');
      title.focus({ preventScroll: true });
      title.scrollIntoView({ block: 'nearest' });
    },
    'pin-label pin-' + kind
  );
  const paper = () => (kind === 'start' ? seed : papers.get(neighbor));
  label.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'touch') showTip(label, paper());
  });
  label.addEventListener('focus', () => {
    if (label.matches(':focus-visible')) showTip(label, paper());
  });
  label.addEventListener('pointerleave', scheduleDismissal);
  label.addEventListener('blur', scheduleDismissal);
  label.hidden = true;
  el('pin-labels').append(label);
  return label;
});
function positionPins() {
  const frame = el('map').getBoundingClientRect();
  const taken = [];
  const pins = [seed.id, neighbor].map((key) => points.get(key)?.getBoundingClientRect());
  const landmarks = [...map.querySelectorAll('#paper-landmarks text')].filter(
    (label) => label instanceof SVGTextElement
  );
  const landmarkBoxes = landmarks.map((label) => label.getBoundingClientRect());
  const markers = [...map.querySelectorAll('.overlay [data-key], circle.search-result')].map(
    (marker) => marker.getBoundingClientRect()
  );
  const overlap = (a, b) =>
    Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  for (const [i, id] of [seed.id, neighbor].entries()) {
    const label = pinLabels[i],
      pin = pins[i];
    if (!pin) {
      label.hidden = true;
      continue;
    }
    const x = (pin.left + pin.right) / 2,
      y = (pin.top + pin.bottom) / 2;
    label.hidden = x < frame.left || x > frame.right || y < frame.top || y > frame.bottom;
    const leader = pinLines[i];
    if (leader) leader.style.display = label.hidden ? 'none' : '';
    if (label.hidden) continue;
    const p = papers.get(id);
    const name = frame.width < 500 ? p.cite : p.cite + ' · ' + p.year;
    if (label.textContent !== name) {
      label.textContent = name;
    }
    label.setAttribute(
      'aria-label',
      name + ' — Read ' + (i ? 'neighbor' : 'starting paper') + ' details for ' + p.title
    );
    const w = label.offsetWidth,
      h = label.offsetHeight;
    // Find a short leader that clears the other pin, its name, and the fixed landmarks.
    let best,
      cost = Infinity;
    const other = pins[1 - i];
    const distance = (px, py, r) =>
      Math.hypot(Math.max(0, r.left - px, px - r.right), Math.max(0, r.top - py, py - r.bottom));
    for (const gap of [8, 22, 36]) {
      const positions = [
        [gap, -h / 2],
        [-w - gap, -h / 2],
        [-w / 2, -h - gap],
        [-w / 2, gap],
        [gap, -h - gap],
        [-w - gap, -h - gap],
        [gap, gap],
        [-w - gap, gap]
      ];
      for (const [dx, dy] of positions) {
        const left = Math.max(frame.left + 4, Math.min(frame.right - w - 4, x + dx));
        const top = Math.max(frame.top + 4, Math.min(frame.bottom - h - 4, y + dy));
        const rect = { left, top, right: left + w, bottom: top + h };
        const pad = {
          left: left - 3,
          top: top - 3,
          right: rect.right + 3,
          bottom: rect.bottom + 3
        };
        const covered = (boxes) => boxes.reduce((sum, box) => sum + overlap(pad, box), 0);
        const length = distance(x, y, rect);
        const ambiguous = other
          ? Math.max(
              0,
              length +
                3 -
                distance((other.left + other.right) / 2, (other.top + other.bottom) / 2, rect)
            )
          : 0;
        const score =
          1000 * covered(taken) +
          100 * covered(markers) +
          10 * covered(landmarkBoxes) +
          4 * ambiguous +
          length;
        if (score < cost) {
          best = rect;
          cost = score;
        }
      }
    }
    label.style.left = best.left - frame.left + 'px';
    label.style.top = best.top - frame.top + 'px';
    if (leader) {
      const ex = Math.max(best.left, Math.min(best.right, x)),
        ey = Math.max(best.top, Math.min(best.bottom, y));
      const end = new DOMPoint(ex, ey).matrixTransform(map.getScreenCTM().inverse());
      const point = points.get(id);
      for (const [attr, value] of Object.entries({
        x1: point.getAttribute('cx'),
        y1: point.getAttribute('cy'),
        x2: end.x,
        y2: end.y
      }))
        leader.setAttribute(attr, value);
    }
    taken.push(best);
  }
  for (const [i, label] of landmarks.entries()) {
    label.style.visibility = taken.some((rect) => overlap(rect, landmarkBoxes[i]) > 0)
      ? 'hidden'
      : '';
  }
  return [...taken, ...landmarkBoxes].map((r) => ({
    left: r.left - frame.left,
    top: r.top - frame.top,
    right: r.right - frame.left,
    bottom: r.bottom - frame.top
  }));
}

/**
 * @param {import('../site/map-view.js').MapFrame} frame
 * @param {typeof import('../site/map-view.js').createLabelPlacer} createLabelPlacer
 */
function labelPapers(labels, frame, occupied, createLabelPlacer) {
  labels.replaceChildren();
  if (frame.zoom === 1 && !searchIds.size) return;
  // The marker layer's CTM includes the viewBox transform in all three engines.
  const matrix = overlay.getCTM();
  labels.transform.baseVal.initialize(map.createSVGTransformFromMatrix(matrix.inverse()));
  const neighbors = new Set(currentRows().map((edge) => edge.id));
  const radius = frame.zoom === 1 ? 5 : 4;
  const projected = coordinates.map((point) => {
    const [x, y] = frame.project(point);
    const selected = point.id === seed.id || point.id === neighbor;
    const size = selected ? markerRadius : neighbors.has(point.id) ? 6.6 : radius;
    return { id: point.id, x, y, selected, radius: size * matrix.a };
  });
  // Muted background dots can sit behind labels, particularly on a small screen.
  const active = projected.filter(
    (p) => p.selected || !points.get(p.id).matches('.dimmed, .search-dimmed')
  );
  const place = createLabelPlacer({
    width: frame.width,
    height: frame.height,
    points: active,
    occupied
  });
  const candidates = [];
  for (const point of active) {
    if (point.selected) continue;
    const { id } = point;
    const dot = points.get(id);
    const paper = papers.get(id);
    const short = dot.dataset.label;
    if (frame.zoom < maxZoom && !searchIds.has(id) && !neighbors.has(id) && !short) continue;
    const name = short ?? paper.cite;
    const text = frame.zoom === maxZoom ? name + ' · ' + paper.year : name;
    const priority = neighbors.has(id) ? 0 : short ? 1 : 2;
    candidates.push({ point, text, priority });
  }
  for (const { point, text } of candidates.sort((a, b) => a.priority - b.priority)) {
    const pos = place(point, text);
    if (!pos) continue;
    const direction = Math.sign(pos.y - point.y);
    if (direction)
      labels.append(
        svgNode('line', {
          x1: point.x,
          y1: point.y + direction * point.radius,
          x2: pos.x,
          y2: pos.y - direction * 8
        })
      );
    const label = svgNode('text', { x: pos.x, y: pos.y + 4, 'data-key': point.id });
    label.textContent = text;
    labels.append(label);
  }
}
function save(method, clearAnchor = false) {
  const url = pairURL(location.href, { seed, mode, neighbor, linked }, clearAnchor);
  if (url.href !== location.href) history[method]({ mapSearch }, '', url);
}
function chooseSeed(pair) {
  ({ seed, matches, mode, neighbor, linked } = pair);
  mapOrder = rankOnMap(seed.id);
  el('seed-title').textContent = seed.title;
  showCitation(el('seed-cite'), seed);
  el('seed-link').setAttribute('href', seed.url);
  el('seed-link').hidden = false;
  const note = el('entry-note');
  note.hidden = true;
  el('entry-toggle').hidden = false;
  el('entry-toggle').setAttribute('aria-expanded', 'false');
  note.replaceChildren();
  if (seed.note) note.append(node('p', seed.note));
  const sources = node('div', undefined, 'sources');
  sources.append(link('Annotated bibliography ↗', seed.bibliography));
  for (const source of seed.noteLinks || []) sources.append(link(source.label, source.url));
  note.append(sources);
  showOverlap();
  renderNeighbors();
}
function startAt(id, fromFinder = false) {
  finder.hide();
  chooseSeed(selectPair(papers, checked, { paper: id, by: mode }));
  save(fromFinder ? 'replaceState' : 'pushState', true);
  if (fromFinder) focusStartingPaper();
}
function focusStartingPaper() {
  const target = matchMedia('(max-width: 860px)').matches && view ? map : el('seed-title');
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'nearest' });
}
function fromURL() {
  const url = new URL(location.href);
  // In-page links such as “Back to map” create entries without a state object.
  if (url.hash && !history.state && mapSearch) history.replaceState({ mapSearch }, '');
  const search = history.state?.mapSearch;
  const changed = search?.query !== mapSearch?.query || search?.fullText !== mapSearch?.fullText;
  if (view && changed) highlightSearch(search);
  const request = Object.fromEntries(url.searchParams);
  const pair = selectPair(papers, checked, request);
  if (pair.seed !== seed || pair.mode !== mode || pair.neighbor !== neighbor) chooseSeed(pair);
  if (view && changed) {
    if (searchIds.size) view.fit([...searchIds]);
    else view.redraw();
  }
  if (url.searchParams.has('q'))
    finder.open(request.q, request.q === mapSearch?.query ? mapSearch.fullText : true);
  else finder.hide();
}
function sharedRefs(edge) {
  const refs = node('div', undefined, 'reference-evidence');
  refs.append(node('p', edge.count + ' shared references', 'evidence-label'));
  function citation(id) {
    const row = node('li');
    row.append(link(referenceTitles[id] || 'OpenAlex work ' + id, 'https://openalex.org/' + id));
    if (referenceFrequency[id])
      row.append(
        node(
          'span',
          'Cited by ' + referenceFrequency[id] + ' papers in this bibliography',
          'ref-count'
        )
      );
    return row;
  }
  // The catalog orders these by contribution to reference similarity, highest first.
  const first = node('ul');
  first.append(citation(edge.shared[0]));
  refs.append(first);
  const remaining = edge.shared.slice(1);
  if (remaining.length) {
    const detail = node('details', undefined, 'shared-list');
    detail.append(
      node(
        'summary',
        remaining.length + ' more shared ' + (remaining.length === 1 ? 'reference' : 'references')
      )
    );
    const list = node('ul');
    for (const id of remaining) list.append(citation(id));
    detail.append(list);
    refs.append(detail);
  }
  return refs;
}
function evidence(edge, p) {
  const box = node('div', undefined, 'evidence');
  box.id = 'evidence-' + p.id;
  if (edge.terms) {
    const terms = node('div', undefined, 'shared-words');
    terms.append(node('span', 'Strongest shared words', 'evidence-label'));
    const words = node('ul');
    for (const term of edge.terms) words.append(node('li', term));
    terms.append(words);
    box.append(terms);
  }
  if (edge.count) box.append(sharedRefs(edge));
  const note = matches.checked.find((e) => e.id === p.id)?.record;
  if (note) {
    box.append(node('p', note.evidence, 'why'));
    const sources = node('div', undefined, 'sources');
    for (const source of note.sources) sources.append(link(source.label + ' ↗', source.url));
    box.append(sources);
  }
  const wordRank = seed.wordRanks[p.position],
    mapRank = mapOrder.get(p.id);
  const ranks = ['Ranked ' + wordRank + ' by wording'];
  if (mapRank) ranks.push(mapRank + ' by distance on the map');
  box.append(node('p', ranks.join(' · '), 'ranks'));
  const actions = node('div', undefined, 'paper-links');
  actions.append(
    link('Read paper ↗', p.url),
    button(
      'Explore from here →',
      () => {
        startAt(p.id);
        focusStartingPaper();
      },
      'advance'
    )
  );
  box.append(actions);
  return box;
}
function currentRows() {
  return linked ? [{ id: neighbor }, ...matches[mode]] : matches[mode];
}
function selectNeighbor(id) {
  if (id !== neighbor) {
    neighbor = id;
    linked = false;
    save('pushState');
  }
  renderSelection();
}
function stepNeighbor(direction) {
  const rows = currentRows();
  const next = rows[rows.findIndex((e) => e.id === neighbor) + direction];
  if (next) selectNeighbor(next.id);
}
function renderSelection() {
  const rows = currentRows();
  const i = rows.findIndex((edge) => edge.id === neighbor);
  const edge = rows[i];
  getButton('previous').disabled = i <= 0;
  getButton('next').disabled = i < 0 || i >= rows.length - 1;
  el('neighbor-position').textContent = edge ? i + 1 + ' / ' + rows.length : '0 / 0';
  const selected = papers.get(neighbor);
  el('neighbor-title').textContent = selected?.title || 'No matches';
  el('map-neighbor').textContent = selected?.title || 'No matches';
  el('neighbor-cite').replaceChildren();
  el('neighbor-evidence').replaceChildren();
  if (selected && edge) {
    showCitation(el('neighbor-cite'), selected);
    el('neighbor-evidence').append(evidence(edge, selected));
    el('selection-status').textContent =
      seed.cite +
      ' (' +
      seed.year +
      '), neighbor ' +
      (i + 1) +
      ' of ' +
      rows.length +
      ': ' +
      selected.title;
  }
  const list = el('neighbor-list');
  const frag = document.createDocumentFragment();
  for (const [rank, match] of rows.entries()) {
    const p = papers.get(match.id);
    const active = p.id === neighbor;
    const li = node('li', undefined, active ? 'neighbor active' : 'neighbor');
    const b = button(
      '',
      () => {
        selectNeighbor(p.id);
        getDetails('all-neighbors').open = false;
        el('neighbor-title').focus({ preventScroll: true });
        el('neighbor-title').scrollIntoView({ block: 'nearest' });
      },
      'row'
    );
    b.dataset.id = p.id;
    b.setAttribute('aria-current', String(active));
    b.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'mouse') previewPaper(p.id);
    });
    b.addEventListener('pointerleave', () => previewPaper());
    b.addEventListener('focus', () => previewPaper(p.id));
    b.addEventListener('blur', () => previewPaper());
    const identity = node('span');
    identity.append(
      node('span', p.title, 'title'),
      node('span', p.cite + ' · ' + p.year, 'byline')
    );
    b.append(node('span', String(rank + 1), 'ord'), identity);
    li.append(b);
    frag.append(li);
  }
  list.replaceChildren(frag);
  getDetails('all-neighbors').querySelector('summary').textContent =
    'All ' + rows.length + ' neighbors';
  el('mode-help').textContent = linked
    ? 'This linked pair is followed by the starting paper’s closest matches by wording.'
    : modes[mode][1];
  for (const b of el('modes').children)
    b.setAttribute('aria-pressed', String(!linked && mode === b.getAttribute('data-mode')));
  plot(rows);
}
function renderNeighbors() {
  const group = el('modes');
  group.replaceChildren();
  for (const [key, [label]] of Object.entries(modes)) {
    if (!matches[key].length) continue;
    const b = button(label, () => {
      mode = key;
      linked = false;
      if (!matches[key].some((e) => e.id === neighbor)) neighbor = matches[key][0].id;
      save('pushState');
      renderSelection();
    });
    b.dataset.mode = key;
    group.append(b);
  }
  getDetails('all-neighbors').open = false;
  renderSelection();
}

async function showCoverage() {
  const list = getDetails('missing-texts').querySelector('ul');
  if (list.dataset.ready) return;
  list.replaceChildren(node('li', 'Loading coverage…'));
  try {
    const index = await loadIndex();
    list.replaceChildren();
    const missing = [...papers.values()].filter((p) => !index.sources[p.id]);
    for (const p of missing) {
      const li = node('li');
      li.append(link(p.cite + ' (' + p.year + ') · ' + p.title, '?paper=' + p.id));
      if (p.abstract) {
        const abstract = node('details');
        abstract.append(
          node('summary', 'Abstract' + (p.abstractCredit ? ' · ' + p.abstractCredit : ''))
        );
        for (const paragraph of p.abstract.split('\n')) abstract.append(node('p', paragraph));
        li.append(abstract);
      } else if (p.abstractExcerpt) {
        li.append(node('p', p.abstractExcerpt), link('Source ↗', p.abstractURL));
      }
      list.append(li);
    }
    list.dataset.ready = 'true';
  } catch {
    list.replaceChildren(node('li', 'Coverage is unavailable. Close and reopen to retry.'));
  }
}
async function init() {
  const [catalog, relations] = await Promise.all([
    readJSON('papers.json?v=2'),
    readJSON('connections.json?v=3').catch(() => {
      el('error').hidden = false;
      el('error').textContent =
        'Reading notes are unavailable. You can still search the papers and compare their wording and references.';
      return [];
    }),
    loadMap().catch(() => {
      getDetails('map-key').hidden = true;
      el('map').replaceChildren(
        node(
          'p',
          'The map could not be loaded. Use “Find a paper” to browse the bibliography.',
          'map-tip'
        )
      );
    })
  ]);
  referenceTitles = catalog.referenceTitles;
  referenceFrequency = catalog.referenceFrequency;
  catalog.papers.forEach((p, i) => {
    p.position = i;
    papers.set(p.id, p);
  });
  for (const record of relations) {
    for (const [id, other] of [
      [record.a, record.b],
      [record.b, record.a]
    ]) {
      if (!checked.has(id)) checked.set(id, []);
      checked.get(id).push({ id: other, record });
    }
  }
  finder = createFinder(papers, {
    pick: (id) => startAt(id, true),
    showOnMap: view && showOnMap,
    close() {
      finder.hide();
      if (history.state?.finder) history.back();
      else save('replaceState');
      getButton('open-search').focus({ preventScroll: true });
    },
    changeQuery(q) {
      const url = new URL(location.href);
      url.searchParams.set('q', q);
      history.replaceState(history.state, '', url);
    }
  });
  el('map-title').textContent = papers.size + ' papers';
  el('find-shortcut').textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';
  document.fonts.ready.then(() => {
    if (seed && view) view.redraw();
  });
  const n = catalog.papers.filter((p) => p.hasAbstract).length;
  el('coverage-text').textContent =
    n +
    ' of the ' +
    papers.size +
    ' works have an abstract. The other ' +
    (papers.size - n) +
    ' contribute their titles.';
  el('seed-title').tabIndex = -1;
  getButton('open-search').onclick = () => {
    hideTip();
    const url = new URL(location.href);
    const query = mapSearch?.query ?? '';
    url.searchParams.set('q', query);
    history.pushState({ finder: true, mapSearch }, '', url);
    finder.open(query, mapSearch?.fullText);
  };
  getButton('open-search').disabled = false;
  el('entry-toggle').onclick = () => {
    const note = el('entry-note');
    note.hidden = !note.hidden;
    el('entry-toggle').setAttribute('aria-expanded', String(!note.hidden));
  };
  const phone = matchMedia('(max-width: 860px)');
  const placeControls = () => {
    const host = phone.matches ? el('mobile-steps') : document.querySelector('.neighbor-bar');
    host.append(el('steps'));
    el(phone.matches ? 'mobile-modes' : 'reader-modes').append(el('neighbors-title'));
  };
  phone.addEventListener('change', placeControls);
  placeControls();
  getButton('previous').onclick = () => stepNeighbor(-1);
  getButton('next').onclick = () => stepNeighbor(1);
  if (view) {
    getButton('fit-pair').disabled = false;
    getButton('fit-pair').onclick = () => view.fit([seed.id, neighbor]);
    getButton('reset-map').onclick = () => view.reset();
    getButton('closer').onclick = () => view.zoomBy(2, mapSearch ? undefined : seed.id);
    getButton('farther').onclick = () => view.zoomBy(0.5, mapSearch ? undefined : seed.id);
  }
  getDetails('missing-texts').addEventListener('toggle', () => {
    if (getDetails('missing-texts').open) showCoverage();
  });
  if (location.hash === '#missing-texts')
    getDetails('methods').open = getDetails('missing-texts').open = true;
  window.addEventListener('popstate', fromURL);
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hideTip();
    if (
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === 'k'
    ) {
      event.preventDefault();
      const search = document.querySelector('dialog[open] input[type="search"]');
      if (search instanceof HTMLInputElement) search.select();
      else getButton('open-search').click();
    }
  });
  window.addEventListener('scroll', hideTip, { passive: true });
  window.addEventListener('resize', hideTip);
  fromURL();
  el('neighbors-title').hidden = false;
  document.querySelector('.neighbor-sheet').removeAttribute('hidden');
  document.querySelector('.mobile-comparison').removeAttribute('hidden');
}
init().catch(() => {
  el('error').hidden = false;
  el('error').textContent =
    'The paper records could not be loaded. Reload the page or follow the bibliography link above.';
  el('seed-title').textContent = 'Paper records unavailable';
});
