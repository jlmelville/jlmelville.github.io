import { button, createFinder, link, loadIndex, node, readJSON } from './finder.js?v=6';

const el = (id) => document.getElementById(id);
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
let referenceTitles, referenceFrequency, finder, map, overlay, baseBox;
let seed,
  mode,
  neighbor,
  linked,
  mapOrder,
  zoom = 1;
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
const edges = (key) => (key === 'checked' ? checked.get(seed.id) || [] : seed.neighbors[key] || []);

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
  const a = points.get(id);
  if (!a) return new Map();
  const d = (p) =>
    Math.hypot(p.cx.baseVal.value - a.cx.baseVal.value, p.cy.baseVal.value - a.cy.baseVal.value);
  const order = [...points]
    .filter(([key]) => key !== id)
    .sort((a, b) => d(a[1]) - d(b[1]) || a[0].localeCompare(b[0]));
  return new Map(order.map(([key], i) => [key, i + 1]));
}
async function loadMap() {
  const response = await fetch('map.svg?v=6');
  if (!response.ok) throw Error('Could not load the map');
  const svg = new DOMParser().parseFromString(
    await response.text(),
    'image/svg+xml'
  ).documentElement;
  if (svg.localName !== 'svg') throw Error('Invalid map');
  map = document.importNode(svg, true);
  baseBox = map.getAttribute('viewBox').split(/\s+/).map(Number);
  const sections = new Map();
  for (const dot of map.querySelectorAll('circle[data-key]')) {
    points.set(dot.dataset.key, dot);
    dot.querySelector('title')?.remove();
    const name = dot.dataset.section;
    if (!sections.has(name)) sections.set(name, []);
    sections.get(name).push(dot);
  }
  const key = el('map-key');
  let highlighted;
  function highlightSection(name) {
    highlighted = name;
    for (const [section, dots] of sections) {
      for (const dot of dots) dot.classList.toggle('dimmed', Boolean(name) && section !== name);
    }
    for (const b of key.querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(b.dataset.sectionName === name));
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
  map.append(overlay);
  map.addEventListener('pointerover', (event) => {
    const dot = event.target.closest('[data-key]');
    if (dot && papers.has(dot.dataset.key) && event.pointerType !== 'touch')
      showTip(dot, papers.get(dot.dataset.key));
  });
  map.addEventListener('pointerout', scheduleDismissal);
  const wasDragged = enablePanning(map);
  map.addEventListener('click', (event) => {
    if (wasDragged()) return;
    let dot = event.target.closest('[data-key]');
    if (!dot && event.pointerType === 'touch') {
      const transform = map.getScreenCTM();
      const tap = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
      let nearest = 12 / transform.a;
      for (const point of points.values()) {
        const distance = Math.hypot(tap.x - point.cx.baseVal.value, tap.y - point.cy.baseVal.value);
        if (distance < nearest) {
          nearest = distance;
          dot = point;
        }
      }
    }
    if (!dot || !papers.has(dot.dataset.key)) return;
    if (currentRows().some((edge) => edge.id === dot.dataset.key)) selectNeighbor(dot.dataset.key);
    else if (dot.dataset.key !== seed.id) startAt(dot.dataset.key);
  });
  el('map').replaceChildren(map);
  map.setAttribute('tabindex', '0');
  map.setAttribute('role', 'group');
  map.setAttribute(
    'aria-label',
    'Paper map. Left and right arrows browse neighbors. Enter starts from the selected neighbor.'
  );
  map.addEventListener('keydown', (event) => {
    if (!seed) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      stepNeighbor(event.key === 'ArrowRight' ? 1 : -1);
    } else if (event.key === 'Enter' && neighbor) {
      event.preventDefault();
      startAt(neighbor);
    }
  });
}
function plot(rows) {
  if (!map) return;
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
  positionLabels();
}
function previewPaper(id) {
  if (!overlay) return;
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
function positionLabels() {
  const frame = el('map').getBoundingClientRect();
  const taken = [];
  const pins = [seed.id, neighbor].map((key) => points.get(key)?.getBoundingClientRect());
  const landmarks = [...map.querySelectorAll('text')];
  const landmarkBoxes = landmarks.map((label) => label.getBoundingClientRect());
  const markers = [...overlay.querySelectorAll('[data-key]')].map((marker) =>
    marker.getBoundingClientRect()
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
}
function setView(left, top, w, h) {
  const [x, y, width, height] = baseBox;
  left = Math.max(x, Math.min(left, x + width - w));
  top = Math.max(y, Math.min(top, y + height - h));
  map.setAttribute('viewBox', [left, top, w, h].join(' '));
  positionLabels();
}
function enablePanning(svg) {
  let press,
    dragged = false;
  svg.addEventListener('pointerdown', (event) => {
    dragged = false;
    if (zoom === 1 || !event.isPrimary || event.button !== 0) return;
    const box = svg.viewBox.baseVal;
    press = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: box.x,
      top: box.y,
      w: box.width,
      h: box.height,
      scale: svg.getScreenCTM().a
    };
  });
  svg.addEventListener('pointermove', (event) => {
    if (!press || press.id !== event.pointerId) return;
    const dx = event.clientX - press.x,
      dy = event.clientY - press.y;
    if (!dragged && Math.hypot(dx, dy) < 5) return;
    if (!dragged) svg.setPointerCapture(event.pointerId);
    dragged = true;
    hideTip();
    setView(press.left - dx / press.scale, press.top - dy / press.scale, press.w, press.h);
  });
  const end = () => {
    press = undefined;
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('pointerleave', () => {
    if (!dragged) end();
  });
  return () => dragged;
}
function setZoom(value) {
  if (!map) return;
  zoom = value;
  const [, , w, h] = baseBox;
  const dot = points.get(seed.id);
  const width = w / zoom,
    height = h / zoom;
  setView(dot.cx.baseVal.value - width / 2, dot.cy.baseVal.value - height / 2, width, height);
  map.classList.toggle('zoomed', zoom > 1);
  el('closer').disabled = zoom >= 4;
  el('farther').disabled = zoom <= 1;
  el('reset-map').disabled = zoom <= 1;
  el('reset-map').textContent = zoom + '×';
  el('reset-map').setAttribute('aria-label', zoom + '× — Reset map view');
  hideTip();
}

function save(method, clearAnchor = false) {
  const url = new URL(location.href);
  if (clearAnchor) url.hash = '';
  url.searchParams.delete('layout');
  url.searchParams.delete('q');
  url.searchParams.set('paper', seed.id);
  url.searchParams.set('by', linked ? 'paper' : mode);
  if (neighbor) url.searchParams.set('neighbor', neighbor);
  else url.searchParams.delete('neighbor');
  if (url.href !== location.href) history[method](null, '', url);
}
function chooseSeed(id, by, other) {
  seed = papers.get(id) || papers.get('damrich2026');
  const available = Object.keys(modes).filter((key) => edges(key).length);
  mode = available.includes(by) ? by : available[0];
  // Old links from either layout can still open a particular pair.
  if (other && !edges(mode).some((e) => e.id === other)) {
    mode = available.find((key) => edges(key).some((e) => e.id === other)) || mode;
  }
  linked = papers.has(other) && other !== seed.id && !edges(mode).some((e) => e.id === other);
  if (linked) mode = 'words';
  neighbor = linked || edges(mode).some((e) => e.id === other) ? other : edges(mode)[0]?.id;
  mapOrder = rankOnMap(seed.id);
  el('seed-title').textContent = seed.title;
  showCitation(el('seed-cite'), seed);
  el('seed-link').href = seed.url;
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
  renderNeighbors();
  setZoom(zoom);
}
function startAt(id, fromFinder = false) {
  finder.hide();
  chooseSeed(id, mode);
  save(fromFinder ? 'replaceState' : 'pushState', true);
  if (fromFinder) focusStartingPaper();
}
function focusStartingPaper() {
  const target = matchMedia('(max-width: 860px)').matches && map ? map : el('seed-title');
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'nearest' });
}
function fromURL() {
  const url = new URL(location.href);
  chooseSeed(
    url.searchParams.get('paper'),
    url.searchParams.get('by'),
    url.searchParams.get('neighbor')
  );
  if (url.searchParams.has('q')) finder.open(url.searchParams.get('q'));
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
  const note = edges('checked').find((e) => e.id === p.id)?.record;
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
  return linked ? [{ id: neighbor }, ...edges(mode)] : edges(mode);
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
  el('previous').disabled = i <= 0;
  el('next').disabled = i < 0 || i >= rows.length - 1;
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
        el('all-neighbors').open = false;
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
  el('all-neighbors').querySelector('summary').textContent = 'All ' + rows.length + ' neighbors';
  el('mode-help').textContent = linked
    ? 'This linked pair is followed by the starting paper’s closest matches by wording.'
    : modes[mode][1];
  for (const b of el('modes').children)
    b.setAttribute('aria-pressed', String(!linked && mode === b.dataset.mode));
  plot(rows);
}
function renderNeighbors() {
  const group = el('modes');
  group.replaceChildren();
  for (const [key, [label]] of Object.entries(modes)) {
    if (!edges(key).length) continue;
    const b = button(label, () => {
      mode = key;
      linked = false;
      if (!edges(key).some((e) => e.id === neighbor)) neighbor = edges(key)[0].id;
      save('pushState');
      renderSelection();
    });
    b.dataset.mode = key;
    group.append(b);
  }
  el('all-neighbors').open = false;
  renderSelection();
}

async function showCoverage() {
  const list = el('missing-texts').querySelector('ul');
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
    readJSON('connections.json?v=3'),
    loadMap().catch(() => {
      el('map').append(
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
  finder = createFinder(
    papers,
    (id) => startAt(id, true),
    () => {
      finder.hide();
      if (history.state?.finder) history.back();
      else save('replaceState');
      el('open-search').focus({ preventScroll: true });
    },
    (q) => {
      const url = new URL(location.href);
      url.searchParams.set('q', q);
      history.replaceState(history.state, '', url);
    }
  );
  el('map-title').textContent = papers.size + ' papers';
  el('find-shortcut').textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';
  new ResizeObserver(() => {
    if (seed && map) positionLabels();
  }).observe(el('map'));
  document.fonts.ready.then(() => {
    if (seed && map) positionLabels();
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
  el('open-search').onclick = () => {
    hideTip();
    const url = new URL(location.href);
    url.searchParams.set('q', '');
    history.pushState({ finder: true }, '', url);
    finder.open('');
  };
  el('open-search').disabled = false;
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
  el('previous').onclick = () => stepNeighbor(-1);
  el('next').onclick = () => stepNeighbor(1);
  el('reset-map').onclick = () => setZoom(1);
  el('closer').onclick = () => setZoom(Math.min(zoom * 2, 4));
  el('farther').onclick = () => setZoom(Math.max(zoom / 2, 1));
  el('missing-texts').addEventListener('toggle', () => {
    if (el('missing-texts').open) showCoverage();
  });
  if (location.hash === '#missing-texts') el('methods').open = el('missing-texts').open = true;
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
      if (el('finder').open) el('query').select();
      else el('open-search').click();
    }
  });
  window.addEventListener('scroll', hideTip, { passive: true });
  window.addEventListener('resize', hideTip);
  fromURL();
  el('neighbors-title').hidden = false;
  document.querySelector('.neighbor-sheet').hidden = false;
  document.querySelector('.mobile-comparison').hidden = false;
}
init().catch(() => {
  el('error').hidden = false;
  el('error').textContent =
    'The paper records could not be loaded. Reload the page or follow the bibliography link above.';
  el('seed-title').textContent = 'Paper records unavailable';
});
