import { createViewport } from './map-geometry.js';
/** @import {Layout, Position} from './map-geometry.js' */

/** @typedef {ReturnType<typeof createViewport>} Viewport */
/** @typedef {ReturnType<Viewport['snapshot']>} MapFrame */
/** @typedef {{ids: string[], at: Position, target: Element}} MapHit */
/** @typedef {MapHit | {ids: [], target?: undefined}} MapHover */
/**
 * @typedef {object} ViewControls
 * @property {HTMLElement} panHost
 * @property {(frame: MapFrame) => void} draw
 * @property {(hit: MapHit) => void} onPick
 * @property {(hit: MapHover) => void} [onHover]
 * @property {() => void} [onPan] Manual pan or gesture, before redrawing.
 * @property {number} [gestureStep] Enable wheel and pinch zoom with this wheel step limit.
 */
/**
 * @typedef {object} PointView
 * @property {number} zoom
 * @property {() => void} redraw
 * @property {Viewport['reset']} reset
 * @property {Viewport['setLayout']} setLayout
 * @property {Viewport['zoomBy']} zoomBy
 * @property {Viewport['zoomAt']} zoomAt
 * @property {(ids: readonly string[]) => void} fit
 * @property {(ids: readonly string[]) => void} reveal
 * @property {() => void} destroy
 */

/**
 * Draw immediately when visible. Selection belongs to the caller. Destroy before remounting.
 * @param {HTMLElement | SVGElement} host
 * @param {Layout & ViewControls} options
 * @returns {Readonly<PointView>}
 */
export function createPointView(host, options) {
  const { panHost, draw, onPick, onHover, onPan, gestureStep } = options;
  if (gestureStep !== undefined && (!Number.isFinite(gestureStep) || gestureStep <= 1))
    throw new RangeError('gestureStep must be greater than 1');
  const viewport = createViewport(options);
  const controller = new AbortController();
  const { signal } = controller;
  const wasHidden = panHost.hidden;
  function redraw() {
    if (signal.aborted) return;
    const { width, height } = host.getBoundingClientRect();
    if (!width || !height) return;
    viewport.resize(width, height);
    host.classList.toggle('zoomed', viewport.zoom > 1);
    panHost.hidden = viewport.zoom === 1;
    draw(viewport.snapshot());
  }

  /** @param {number} dx @param {number} dy */
  function pan(dx, dy) {
    onPan?.();
    viewport.pan(dx, dy);
    redraw();
  }
  const directions = /** @type {const} */ ([
    ['left', '←', -1, 0],
    ['up', '↑', 0, -1],
    ['down', '↓', 0, 1],
    ['right', '→', 1, 0]
  ]);
  const buttons = directions.map(([name, symbol, x, y]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = symbol;
    button.title = 'Pan ' + name;
    button.setAttribute('aria-label', button.title);
    button.addEventListener(
      'click',
      () => {
        const { width, height } = host.getBoundingClientRect();
        pan((x * width) / 4, (y * height) / 4);
      },
      { signal }
    );
    panHost.append(button);
    return button;
  });

  /** @param {MouseEvent | Touch} e @returns {Position} */
  function local(e) {
    const r = host.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  /** @param {MouseEvent} e @returns {MapHit} */
  function hit(e) {
    const at = local(e);
    const radius = 'pointerType' in e && e.pointerType === 'touch' ? 17 : 10;
    const target = e.target instanceof Element ? e.target : host;
    return { ids: viewport.nearby(at, radius), at, target };
  }
  /** @type {{id: number, x: number, y: number} | null} */
  let press = null;
  /** @type {{at: Position, distance: number} | null} */
  let pinch = null;
  let dragged = false;
  // HTML and SVG hosts share these input events, but declare different overloads.
  /**
   * @template {keyof GlobalEventHandlersEventMap} K
   * @param {K} type
   * @param {(e: GlobalEventHandlersEventMap[K]) => void} handle
   * @param {AddEventListenerOptions} [config]
   */
  function listen(type, handle, config) {
    host.addEventListener(type, /** @type {EventListener} */ (handle), { ...config, signal });
  }
  listen('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0 || pinch) return;
    dragged = false;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  listen('pointermove', (e) => {
    if (pinch || !e.isPrimary) return;
    if (!press) {
      if (e.pointerType !== 'touch') onHover?.(hit(e));
      return;
    }
    if (e.pointerId !== press.id) return;
    const dx = press.x - e.clientX,
      dy = press.y - e.clientY;
    if (!dragged && Math.hypot(dx, dy) < 5) return;
    if (!dragged) host.setPointerCapture(e.pointerId);
    dragged = true;
    if (viewport.zoom > 1) {
      host.classList.add('dragging');
      pan(dx, dy);
    }
    press.x = e.clientX;
    press.y = e.clientY;
  });
  function release() {
    if (press && host.hasPointerCapture(press.id)) host.releasePointerCapture(press.id);
    press = null;
    host.classList.remove('dragging');
  }
  listen('pointerup', release);
  listen('pointercancel', release);
  listen('pointerleave', () => {
    if (!dragged) release();
    onHover?.({ ids: [] });
  });
  listen('click', (e) => {
    if (!dragged && !pinch) onPick(hit(e));
  });
  if (gestureStep) {
    listen(
      'wheel',
      (e) => {
        if (!e.deltaY || (viewport.zoom === 1 && e.deltaY > 0 && !e.ctrlKey)) return;
        e.preventDefault();
        const line = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? host.clientHeight : 1;
        const factor = Math.exp(-e.deltaY * line * (e.ctrlKey ? 0.009 : 0.0012));
        onPan?.();
        viewport.zoomAt(Math.max(1 / gestureStep, Math.min(gestureStep, factor)), local(e));
        redraw();
      },
      { passive: false }
    );
    /** @param {TouchEvent} e @returns {{at: Position, distance: number}} */
    function pinchAt(e) {
      const [[x, y], [u, v]] = Array.from(e.touches, local);
      return {
        at: [(x + u) / 2, (y + v) / 2],
        distance: Math.max(1, Math.hypot(x - u, y - v))
      };
    }
    listen(
      'touchstart',
      (e) => {
        if (e.touches.length !== 2) return;
        release();
        dragged = true;
        pinch = pinchAt(e);
      },
      { passive: true }
    );
    listen(
      'touchmove',
      (e) => {
        if (!pinch || e.touches.length !== 2) return;
        if (e.cancelable) e.preventDefault();
        const next = pinchAt(e);
        onPan?.();
        viewport.zoomAt(next.distance / pinch.distance, pinch.at, next.at);
        redraw();
        pinch = next;
      },
      { passive: false }
    );
    const end = () => {
      pinch = null;
    };
    listen('touchend', end);
    listen('touchcancel', end);
  }
  const observer = new ResizeObserver(redraw);
  redraw();
  observer.observe(host);
  return {
    redraw,
    reset() {
      viewport.reset();
      redraw();
    },
    setLayout(points) {
      viewport.setLayout(points);
      redraw();
    },
    zoomBy(factor, id) {
      viewport.zoomBy(factor, id);
      redraw();
    },
    zoomAt(factor, from, to) {
      viewport.zoomAt(factor, from, to);
      redraw();
    },
    fit(ids) {
      viewport.show(ids, true);
      redraw();
    },
    reveal(ids) {
      viewport.show(ids, false);
      redraw();
    },
    get zoom() {
      return viewport.zoom;
    },
    destroy() {
      if (signal.aborted) return;
      controller.abort();
      observer.disconnect();
      release();
      host.classList.remove('zoomed');
      for (const button of buttons) button.remove();
      panHost.hidden = wasHidden;
    }
  };
}

/**
 * Create a searchable dialog. Ties retain the caller's order.
 * @param {object} options
 * @param {(id: string) => {name: string, detail: string}} options.describe
 * @param {(id: string) => void} options.choose
 */
export function createPointChooser({ describe, choose }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'map-chooser';
  const header = document.createElement('header');
  const title = document.createElement('h2');
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '×';
  close.setAttribute('aria-label', 'Close');
  close.onclick = () => dialog.close();
  header.append(title, close);
  const input = document.createElement('input');
  input.type = 'search';
  input.setAttribute('aria-label', 'Filter choices');
  input.placeholder = 'Filter by name';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const results = document.createElement('div');
  results.className = 'map-results';
  dialog.append(header, input, status, results);
  document.body.append(dialog);

  /** @param {string} id */
  function choice(id) {
    const { name, detail } = describe(id);
    const item = document.createElement('button');
    item.type = 'button';
    item.textContent = name;
    const info = document.createElement('span');
    info.textContent = detail;
    item.append(info);
    item.onclick = () => {
      dialog.close();
      choose(id);
    };
    return { item, name: name.toLowerCase(), text: (name + ' ' + detail).toLowerCase() };
  }
  /** @type {ReturnType<typeof choice>[]} */
  let choices = [];
  function filter() {
    const query = input.value.trim().toLowerCase();
    const terms = query.split(/\s+/);
    const matches = choices.filter((c) => terms.every((term) => c.text.includes(term)));
    // An exact BFGS match takes priority over L-BFGS even if L-BFGS is closer.
    /** @param {string} name */
    const priority = (name) => (name === query ? 0 : name.startsWith(query) ? 1 : 2);
    matches.sort((a, b) => priority(a.name) - priority(b.name));
    results.replaceChildren(...matches.map((c) => c.item));
    status.textContent = matches.length
      ? matches.length + ' of ' + choices.length
      : 'No matches';
    results.scrollTop = 0;
  }
  input.oninput = filter;
  input.onkeydown = (e) => {
    const first = results.querySelector('button');
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      first?.focus();
    }
    if (e.key === 'Enter') first?.click();
  };
  /** @param {readonly string[]} ids @param {string} heading */
  function open(ids, heading) {
    if (!dialog.isConnected) return;
    dialog.setAttribute('aria-label', heading);
    title.textContent = heading;
    input.value = '';
    choices = ids.map(choice);
    filter();
    dialog.showModal();
    input.focus();
  }
  open.destroy = () => {
    dialog.close();
    dialog.remove();
    results.replaceChildren();
    choices = [];
  };
  return open;
}
