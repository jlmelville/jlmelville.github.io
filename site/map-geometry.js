// World coordinates increase right and down. Positions in the viewport are CSS pixels.
/** @typedef {Readonly<{id: string, x: number, y: number}>} MapPoint */
/** @typedef {readonly [x: number, y: number]} Position */
/** @typedef {readonly [left: number, top: number, width: number, height: number]} Extent */
/**
 * @typedef {object} Layout
 * @property {readonly MapPoint[]} points
 * @property {number} maxZoom
 * @property {Extent} [extent] Original SVG viewBox. Omit for fixed-size marks.
 * @property {number} [markerRadius] Outer radius in SVG units.
 */

/** @param {number} n @param {number} lo @param {number} hi */
function limit(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

/** @param {readonly MapPoint[]} points @returns {Extent} */
function pointBounds(points) {
  if (!points.length) return [0, 0, 1, 1];
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const { x, y } of points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return [left, top, right - left, bottom - top];
}

/**
 * Own the transform and the last framing request independently of drawing and input.
 * @param {Layout} layout
 */
export function createViewport({ points, extent, markerRadius = 0, maxZoom }) {
  if (!Number.isFinite(maxZoom) || maxZoom < 1) throw new RangeError('Invalid maxZoom');
  if (!Number.isFinite(markerRadius) || markerRadius < 0)
    throw new RangeError('Invalid markerRadius');
  if (
    extent &&
    (extent.length !== 4 ||
      !extent.every(Number.isFinite) ||
      extent[2] <= 0 ||
      extent[3] <= 0)
  ) {
    throw new RangeError('Expected a finite extent with positive width and height');
  }
  /** @type {Map<string, MapPoint>} */
  let byId;
  /** @type {Extent} */
  let bounds;
  /** @type {{box: Extent, fit: boolean} | undefined} */
  let framing;
  let zoom = 1,
    cx = 0,
    cy = 0,
    width = 0,
    height = 0,
    unit = 1;

  /** @param {string} id */
  function point(id) {
    const p = byId.get(id);
    if (!p) throw new RangeError('Unknown map point: ' + id);
    return p;
  }

  function constrain() {
    const [left, top, w, h] = bounds;
    // Keep scaled artwork in its frame. Fixed-size marks can pan to the center.
    const margin = extent ? 0.5 / zoom : Math.max(0, 1 / zoom - 0.5);
    cx = limit(cx, left + w * margin, left + w * (1 - margin));
    cy = limit(cy, top + h * margin, top + h * (1 - margin));
  }

  function frame() {
    if (!framing || !width || !height) return;
    const {
      box: [x, y, w, h],
      fit
    } = framing;
    if (fit) zoom = maxZoom;
    const inset = () => Math.max(24, markerRadius * unit * zoom);
    while (
      zoom > 1 &&
      (w * unit * zoom > width - 2 * inset() || h * unit * zoom > height - 2 * inset())
    ) {
      zoom = Math.max(1, zoom / 2);
    }
    const halfX = Math.max(0, width / 2 - inset()) / (unit * zoom);
    const halfY = Math.max(0, height / 2 - inset()) / (unit * zoom);
    cx = fit ? x + w / 2 : limit(cx, x + w - halfX, x + halfX);
    cy = fit ? y + h / 2 : limit(cy, y + h - halfY, y + halfY);
    constrain();
  }

  function measure() {
    const [, , w, h] = bounds;
    // Ignore a collapsed axis when scaling a line. A single location stays centered.
    const sx = w ? Math.max(1, width - (extent ? 0 : 40)) / w : Infinity;
    const sy = h ? Math.max(1, height - (extent ? 0 : 48)) / h : Infinity;
    unit = w || h ? Math.min(sx, sy) : 1;
  }

  /** @param {number} w @param {number} h */
  function resize(w, h) {
    if (width === w && height === h) return;
    width = w;
    height = h;
    measure();
    frame();
  }

  function reset() {
    framing = undefined;
    zoom = 1;
    cx = bounds[0] + bounds[2] / 2;
    cy = bounds[1] + bounds[3] / 2;
  }

  /** @param {readonly MapPoint[]} next */
  function setLayout(next) {
    /** @type {Map<string, MapPoint>} */
    const index = new Map();
    for (const p of next) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || index.has(p.id)) {
        throw new RangeError('Points need finite coordinates and unique IDs');
      }
      index.set(p.id, p);
    }
    byId = index;
    bounds = extent ?? pointBounds(next);
    measure();
    reset();
  }

  /** @param {readonly string[]} ids @param {boolean} fit */
  function show(ids, fit) {
    if (!ids.length) return;
    framing = { box: pointBounds(ids.map(point)), fit };
    frame();
  }

  /** @param {number} factor */
  function boundedZoom(factor) {
    if (!Number.isFinite(factor) || factor <= 0) throw new RangeError('Invalid zoom factor');
    // Opposite zoom steps can leave a fractional pixel of magnification.
    return zoom * factor < 1.000001 ? 1 : Math.min(maxZoom, zoom * factor);
  }

  /** @param {number} factor @param {string} [id] */
  function zoomBy(factor, id) {
    const next = boundedZoom(factor);
    if (id !== undefined) ({ x: cx, y: cy } = point(id));
    framing = undefined;
    zoom = next;
    constrain();
  }

  /**
   * Keep the world point under the pointer, including a moving pinch midpoint.
   * @param {number} factor
   * @param {Position} from
   * @param {Position} [to]
   */
  function zoomAt(factor, from, to = from) {
    const next = boundedZoom(factor);
    framing = undefined;
    cx += ((from[0] - width / 2) / zoom - (to[0] - width / 2) / next) / unit;
    cy += ((from[1] - height / 2) / zoom - (to[1] - height / 2) / next) / unit;
    zoom = next;
    constrain();
  }

  /** @param {number} dx @param {number} dy */
  function pan(dx, dy) {
    framing = undefined;
    cx += dx / (unit * zoom);
    cy += dy / (unit * zoom);
    constrain();
  }

  // A saved frame must keep its own transform after navigation.
  function projector() {
    const scale = unit * zoom;
    const x0 = cx,
      y0 = cy,
      midX = width / 2,
      midY = height / 2;
    /** @param {{x: number, y: number}} p @returns {Position} */
    return ({ x, y }) => [midX + (x - x0) * scale, midY + (y - y0) * scale];
  }

  /** @param {Position} at @param {number} radius */
  function nearby(at, radius) {
    const project = projector();
    const hits = [];
    for (const p of byId.values()) {
      const [x, y] = project(p);
      const distance = Math.hypot(x - at[0], y - at[1]);
      if (distance <= radius && x >= 0 && y >= 0 && x <= width && y <= height)
        hits.push({ id: p.id, distance });
    }
    hits.sort((a, b) => a.distance - b.distance);
    return hits.map((p) => p.id);
  }

  function snapshot() {
    const w = bounds[2] / zoom,
      h = bounds[3] / zoom;
    /** @type {Extent} */
    const box = [cx - w / 2, cy - h / 2, w, h];
    return { box, project: projector(), zoom, width, height };
  }

  setLayout(points);
  return {
    resize,
    reset,
    setLayout,
    zoomBy,
    zoomAt,
    pan,
    show,
    nearby,
    snapshot,
    get zoom() {
      return zoom;
    }
  };
}
