const cards = new Map(
  Array.from(document.querySelectorAll('[data-experiment]'), (card) => [
    card.dataset.experiment,
    card
  ])
);
const assets = {
  austen: { dataset: 'austen', module: 'austen', data: 'AUSTEN', map: true },
  forces: { dataset: 'crossover', module: 'crossover', data: 'CROSSOVER' },
  'force-inspector': { dataset: 'forces', module: 'forces', data: 'FORCES', map: true }
};
const attempts = new Map();
// A browser can cache a failed module request. Give a retry a fresh URL.
async function loadModule(name) {
  const attempt = attempts.get(name) || 0;
  try {
    return await import('./' + name + '.js' + (attempt ? '?retry=' + attempt : ''));
  } catch (error) {
    attempts.set(name, attempt + 1);
    throw error;
  }
}
const studies = new Map();
let current = '';

// Follow a passage across the two rankings, even where the lines cross.
const comparison = document.getElementById('figure-austen');
for (const line of comparison.querySelectorAll('line[data-match]')) {
  const group = comparison.querySelectorAll(`[data-match="${line.dataset.match}"]`);
  const highlight = (active) => group.forEach((mark) => mark.classList.toggle('highlight', active));
  for (const mark of group) {
    mark.addEventListener('pointerenter', () => highlight(true));
    mark.addEventListener('pointerleave', () => highlight(false));
  }
}

function loadData(asset) {
  if (window[asset.data]) return Promise.resolve(window[asset.data]);
  return new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.onload = () => resolve(window[asset.data]);
    tag.onerror = () => {
      tag.remove();
      reject(new Error('Could not load ' + asset.dataset));
    };
    tag.src = 'study/' + asset.dataset + '-data.js';
    document.head.append(tag);
  });
}

async function prepare(panel) {
  const frame = panel.querySelector('iframe');
  if (frame) {
    if (!frame.getAttribute('src')) frame.src = frame.dataset.src;
    return;
  }
  const stage = panel.querySelector('.stage');
  const status = document.createElement('div');
  status.className = 'load-state';
  status.setAttribute('role', 'status');
  status.textContent = 'Loading the experiment…';
  stage.before(status);
  stage.hidden = true;
  try {
    const asset = assets[panel.id];
    const [data, experiment, map] = await Promise.all([
      loadData(asset),
      loadModule(asset.module),
      asset.map && loadModule('point-map')
    ]);
    experiment.init(data, map);
    stage.hidden = false;
    status.remove();
  } catch {
    studies.delete(panel.id);
    status.textContent = 'The experiment couldn’t load. ';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = 'Try again';
    retry.onclick = () => {
      status.remove();
      start(panel);
    };
    status.append(retry);
  }
}

function start(panel) {
  if (!studies.has(panel.id)) studies.set(panel.id, prepare(panel));
}

function setOpen(key) {
  current = key;
  for (const [id, card] of cards) {
    const open = id === key;
    const panel = document.getElementById(id);
    panel.hidden = !open;
    card.setAttribute('aria-expanded', String(open));
    const action = document.getElementById('action-' + id);
    action.textContent = open ? 'Close experiment' : action.dataset.action;
    if (open) start(panel);
  }
}

function goTo(element, { focus = false, smooth = false, block = 'start' } = {}) {
  if (!element) return;
  if (focus) element.focus({ preventScroll: true });
  const animate = smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  element.scrollIntoView({ behavior: animate ? 'smooth' : 'instant', block });
}

function show(key, smooth) {
  setOpen(key);
  const panel = document.getElementById(key);
  panel.querySelector('h2').focus({ preventScroll: true });
  goTo(panel, { smooth });
}

function close(key) {
  history.pushState(null, '', document.querySelector('#' + key + ' .back-row a').hash);
  setOpen('');
  goTo(cards.get(key), { focus: true, smooth: true, block: 'nearest' });
}

function readLocation() {
  const id = location.hash.slice(1);
  if (cards.has(id)) {
    show(id, false);
  } else {
    const former = current;
    setOpen('');
    if (id) goTo(document.getElementById(id));
    else if (former) goTo(cards.get(former), { focus: true, block: 'nearest' });
  }
}

document.addEventListener('click', (event) => {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  const closeControl = event.target.closest('[data-close]');
  if (closeControl) {
    event.preventDefault();
    close(closeControl.dataset.close);
    return;
  }
  const link = event.target.closest('a[href^="#"]');
  if (!link) return;
  const key = link.hash.slice(1);
  if (!cards.has(key)) return;
  event.preventDefault();
  if (link === cards.get(key) && current === key) {
    close(key);
  } else {
    if (location.hash !== link.hash) history.pushState(null, '', link.hash);
    show(key, true);
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === ' ' && event.target.matches('[data-experiment]')) {
    event.preventDefault();
    event.target.click();
  }
});

const inspector = document.getElementById('force-inspector');
inspector.addEventListener('toggle', () => {
  if (inspector.open) start(inspector);
});

window.addEventListener('hashchange', readLocation);
readLocation();
