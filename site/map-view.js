// Map coordinates run right and down. Pointer distances and margins are in CSS pixels.
// Pass {id, x, y} points. The page owns selection and receives all nearby IDs in
// distance order. An existing SVG supplies its full [left, top, width, height]
// extent and draws with box. A plot with fixed-size glyphs uses project(point).
// Each view lives with its host for the lifetime of the page.
export function createPointView(
  host,
  {
    points,
    extent,
    markerRadius = 0,
    maxZoom,
    panHost,
    draw,
    onPick,
    onHover,
    onPan,
    gestureStep
  }
) {
  let zoom = 1,
    cx,
    cy,
    width,
    height,
    unit,
    bounds,
    byId;
  const limit = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  // Opposite zoom steps can leave a fractional pixel of magnification.
  const boundedZoom = (factor) =>
    zoom * factor < 1.000001 ? 1 : Math.min(maxZoom, zoom * factor);
  function project({ x, y }) {
    return [width / 2 + (x - cx) * unit * zoom, height / 2 + (y - cy) * unit * zoom];
  }
  function redraw() {
    const rect = host.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    if (!width || !height) return;
    const [left, top, w, h] = bounds;
    unit = Math.min((width - (extent ? 0 : 40)) / w, (height - (extent ? 0 : 48)) / h);
    // Keep the paper artwork inside its original frame. An Atlas edge point
    // can move all the way to the center, with no offset at the initial zoom.
    const margin = extent ? 0.5 / zoom : Math.max(0, 1 / zoom - 0.5);
    cx = limit(cx, left + w * margin, left + w * (1 - margin));
    cy = limit(cy, top + h * margin, top + h * (1 - margin));
    const box = [cx - w / (2 * zoom), cy - h / (2 * zoom), w / zoom, h / zoom];
    host.classList.toggle('zoomed', zoom > 1);
    panHost.hidden = zoom === 1;
    draw({ box, project, zoom, width, height });
  }
  function reset() {
    zoom = 1;
    cx = bounds[0] + bounds[2] / 2;
    cy = bounds[1] + bounds[3] / 2;
    redraw();
  }
  function setLayout(next) {
    byId = new Map(next.map((p) => [p.id, p]));
    bounds = extent ?? pointBounds(next);
    reset();
  }
  function zoomBy(factor, id) {
    zoom = boundedZoom(factor);
    if (id !== undefined) ({ x: cx, y: cy } = byId.get(id));
    redraw();
  }
  // Hold the map location under the pointer steady, including a moving pinch midpoint.
  function zoomAt(factor, [x, y], [toX, toY] = [x, y]) {
    const next = boundedZoom(factor);
    cx += ((x - width / 2) / zoom - (toX - width / 2) / next) / unit;
    cy += ((y - height / 2) / zoom - (toY - height / 2) / next) / unit;
    zoom = next;
    redraw();
  }
  function frame(ids, fit) {
    const [x, y, w, h] = pointBounds(ids.map((id) => byId.get(id)));
    // Paper zoom steps are powers of two. A single Atlas point only needs panning.
    if (fit) zoom = maxZoom;
    const inset = () => Math.max(24, markerRadius * unit * zoom);
    while (
      zoom > 1 &&
      (w * unit * zoom > width - 2 * inset() || h * unit * zoom > height - 2 * inset())
    ) {
      zoom = Math.max(1, zoom / 2);
    }
    const halfX = (width / 2 - inset()) / (unit * zoom);
    const halfY = (height / 2 - inset()) / (unit * zoom);
    cx = fit ? x + w / 2 : limit(cx, x + w - halfX, x + halfX);
    cy = fit ? y + h / 2 : limit(cy, y + h - halfY, y + halfY);
    redraw();
  }
  function pan(x, y) {
    onPan?.();
    cx += x / (unit * zoom);
    cy += y / (unit * zoom);
    redraw();
  }
  for (const [name, symbol, x, y] of [
    ['left', '←', -1, 0],
    ['up', '↑', 0, -1],
    ['down', '↓', 0, 1],
    ['right', '→', 1, 0]
  ]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = symbol;
    button.title = 'Pan ' + name;
    button.setAttribute('aria-label', button.title);
    button.onclick = () => pan((x * width) / 4, (y * height) / 4);
    panHost.append(button);
  }
  function local(e) {
    const r = host.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  function hit(e) {
    const at = local(e);
    const radius = e.pointerType === 'touch' ? 17 : 10;
    const hits = [];
    for (const point of byId.values()) {
      const [x, y] = project(point);
      const distance = Math.hypot(x - at[0], y - at[1]);
      if (distance <= radius && x >= 0 && y >= 0 && x <= width && y <= height)
        hits.push({ id: point.id, distance });
    }
    hits.sort((a, b) => a.distance - b.distance);
    return { ids: hits.map((p) => p.id), at, target: e.target };
  }
  let press, dragged, pinch;
  host.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0 || pinch) return;
    dragged = false;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  host.addEventListener('pointermove', (e) => {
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
    if (zoom > 1) {
      host.classList.add('dragging');
      pan(dx, dy);
    }
    press.x = e.clientX;
    press.y = e.clientY;
  });
  function release() {
    press = null;
    host.classList.remove('dragging');
  }
  host.addEventListener('pointerup', release);
  host.addEventListener('pointercancel', release);
  host.addEventListener('pointerleave', () => {
    if (!dragged) release();
    onHover?.({ ids: [] });
  });
  host.addEventListener('click', (e) => {
    if (!dragged && !pinch) onPick(hit(e));
  });
  if (gestureStep) {
    host.addEventListener(
      'wheel',
      (e) => {
        if (!e.deltaY || (zoom === 1 && e.deltaY > 0 && !e.ctrlKey)) return;
        e.preventDefault();
        const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? height : 1);
        onPan?.();
        zoomAt(
          limit(
            Math.exp(-pixels * (e.ctrlKey ? 0.009 : 0.0012)),
            1 / gestureStep,
            gestureStep
          ),
          local(e)
        );
      },
      { passive: false }
    );
    function pinchAt(e) {
      const [[x, y], [u, v]] = Array.from(e.touches, local);
      return {
        at: [(x + u) / 2, (y + v) / 2],
        distance: Math.max(1, Math.hypot(x - u, y - v))
      };
    }
    host.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length !== 2) return;
        release();
        dragged = true;
        pinch = pinchAt(e);
      },
      { passive: true }
    );
    host.addEventListener(
      'touchmove',
      (e) => {
        if (!pinch || e.touches.length !== 2) return;
        if (e.cancelable) e.preventDefault();
        const next = pinchAt(e);
        onPan?.();
        zoomAt(next.distance / pinch.distance, pinch.at, next.at);
        pinch = next;
      },
      { passive: false }
    );
    const end = () => {
      pinch = null;
    };
    host.addEventListener('touchend', end);
    host.addEventListener('touchcancel', end);
  }
  setLayout(points);
  new ResizeObserver(redraw).observe(host);
  return {
    redraw,
    reset,
    setLayout,
    zoomBy,
    zoomAt,
    fit: (ids) => frame(ids, true),
    reveal: (ids) => frame(ids, false),
    get zoom() {
      return zoom;
    }
  };
}

function pointBounds(points) {
  const x = points.map((p) => p.x),
    y = points.map((p) => p.y);
  const left = Math.min(...x),
    top = Math.min(...y);
  return [left, top, Math.max(...x) - left, Math.max(...y) - top];
}

// Use the same keyboard-accessible list for coincident marks and named searches.
export function createPointChooser({ describe, choose }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'map-chooser';
  dialog.innerHTML = `
    <header><h2></h2><button type="button" aria-label="Close">×</button></header>
    <input type="search" aria-label="Filter choices" placeholder="Filter by name" />
    <p role="status"></p><div class="map-results"></div>`;
  const input = dialog.querySelector('input'),
    results = dialog.querySelector('.map-results');
  dialog.querySelector('button').onclick = () => dialog.close();
  document.body.append(dialog);
  let choices;
  function filter() {
    const query = input.value.trim().toLowerCase();
    const terms = query.split(/\s+/);
    // A search for BFGS should offer BFGS before L-BFGS, even if L-BFGS is closer.
    const matches = choices.filter((c) => terms.every((term) => c.text.includes(term)));
    const priority = (c) => (c.name === query ? 0 : c.name.startsWith(query) ? 1 : 2);
    matches.sort((a, b) => priority(a) - priority(b));
    results.replaceChildren(...matches.map((c) => c.item));
    dialog.querySelector('p').textContent = matches.length
      ? matches.length + ' of ' + choices.length
      : 'No matches';
    results.scrollTop = 0;
  }
  input.oninput = filter;
  input.onkeydown = (e) => {
    const first = results.firstElementChild;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      first?.focus();
    }
    if (e.key === 'Enter') first?.click();
  };
  return (ids, title) => {
    dialog.setAttribute('aria-label', title);
    dialog.querySelector('h2').textContent = title;
    input.value = '';
    choices = ids.map((id) => {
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
    });
    filter();
    dialog.showModal();
    input.focus();
  };
}
