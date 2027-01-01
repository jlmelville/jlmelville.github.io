# Add a point map

Load [map-view.css](map-view.css) and import the functions you need from
[map-view.js](map-view.js). Keep [map-geometry.js](map-geometry.js) beside it. The modules run
directly in a browser. The page owns the artwork, selected IDs, keyboard navigation and
descriptions. The view owns the transform, pointer gestures and pan buttons. Give each view its own
host and pan container.

## Use an existing SVG

This example uses the SVG's original coordinate system. The Find button makes both points available
by keyboard. A tap near either dot uses the same chooser when the dots overlap.

```html
<link rel="stylesheet" href="./map-view.css" />
<button type="button" id="find">Find a point</button>
<output id="selection"></output>
<svg id="plot" viewBox="0 0 100 100" width="300" height="300" aria-label="Two points">
  <circle cx="48" cy="50" r="2" />
  <circle cx="51" cy="50" r="2" />
</svg>
<div class="map-pan" role="group" aria-label="Pan plot" hidden></div>
<script type="module">
  import { createPointChooser, createPointView } from './map-view.js';

  const plot = document.querySelector('#plot');
  const points = [
    { id: 'A', x: 48, y: 50 },
    { id: 'B', x: 51, y: 50 }
  ];
  function select(id) {
    document.querySelector('#selection').value = id;
    view.fit([id]);
  }
  const open = createPointChooser({
    describe: (id) => ({ name: id, detail: 'Point ' + id }),
    choose: select
  });
  const view = createPointView(plot, {
    points,
    extent: [0, 0, 100, 100],
    markerRadius: 2,
    maxZoom: 4,
    panHost: document.querySelector('.map-pan'),
    draw: ({ box }) => plot.setAttribute('viewBox', box.join(' ')),
    onPick({ ids }) {
      if (ids.length === 1) select(ids[0]);
      if (ids.length > 1) open(ids, 'Nearby points');
    }
  });
  document.querySelector('#find').onclick = () =>
    open(
      points.map((p) => p.id),
      'Find a point'
    );
</script>
```

## Choose a coordinate system

Pass an array of points with unique string IDs and finite `x` and `y` coordinates, increasing right
and down. Replace coordinates with `view.setLayout(points)` when changing projections. An empty
layout has no hits. Coincident points keep their input order, even if all points share a single
location.

- For SVG artwork, pass the original `extent` as `[left, top, width, height]` with positive
  dimensions. Use the default centered SVG scaling and draw with `box`. Set `markerRadius` to the
  outer radius in SVG units to leave space for scaled markers when framing a pair.
- For fixed-size marks, omit `extent`. The view fits the data with padding. In `draw`, use
  `frame.project(point)` to get `[x, y]` in CSS pixels relative to the host. The Atlas negates the
  vertical coordinate of each projection before passing it to the view.

## Drive the view

Supply `maxZoom` (at least 1), `panHost`, `draw(frame)` and `onPick(hit)`. The first draw is
synchronous if the host has a size. Use the supplied frame's `width`, `height`, `zoom`, `box` and
`project` inside the callback. Subsequent draws follow navigation and resizing.

| Operation                   | Effect                                                                                                               |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `fit(ids)`                  | Center the points, halving the maximum zoom until they fit or zoom reaches 1.                                        |
| `reveal(ids)`               | Move only as needed, lowering zoom if necessary.                                                                     |
| `zoomBy(factor, id?)`       | Multiply the zoom about the current center or center on a point.                                                     |
| `zoomAt(factor, from, to?)` | Keep the world point under a local CSS pixel position, optionally moving it to a new position within the pan limits. |
| `reset()`                   | Return to the full layout at 1×.                                                                                     |
| `setLayout(points)`         | Replace the points and reset the view.                                                                               |
| `redraw()`                  | Repaint with the current transform, for example after a color change.                                                |
| `zoom`                      | Read the current zoom factor.                                                                                        |

Use current point IDs for framing and positive finite zoom factors. The last fit or reveal adapts
to resizes until a pan, zoom, reset or layout change. To enable wheel and pinch zoom, supply
`gestureStep` greater than 1. It limits each wheel step. Use `touch-action: none` on a zoomed host
for touch dragging. The view toggles the `zoomed` and `dragging` classes.

`onPick` receives `{ ids, at, target }` with visible nearby IDs in distance order, the local pixel
position and the event target. An empty array means no hit. Optional `onHover` receives the same
information during pointer movement and `{ ids: [] }` on leaving. Optional `onPan` runs before a
manual pan or wheel or pinch gesture.

## Search while exploring

Call `open(ids, heading)` to filter the names and details returned by `describe(id)`. Choosing a
result closes the dialog and calls `choose(id)`. Supply `searchText` alongside `name` and `detail`
to search only stable text when the visible details change with a selection.

For a map-wide search, call `open(ids, heading, { query, onShow })`. The optional `query` restores
the input. Providing `onShow` adds **Show on map** for nonempty queries with results. This closes
the dialog and calls `onShow(matchingIds, query)` in result order. Enter still picks one result.
Omit these options when the same chooser handles a tap on overlapping points.

Keep the applied query and ID set separate from the selected point. Highlight the matches in
`draw`, call `view.fit(matchingIds)` when applying the search and let readers pan freely afterward.
On a projection change, call `setLayout` before fitting the same IDs in the new layout.

`createSearchSummary(host, { edit, fit, clear })` fills an empty container with buttons to reopen
the results, refit the group and clear highlighting. The three callbacks take no arguments. Call
the returned function with `(query, count, label?)` to show the search and its optional source. Use
a count of zero to hide the controls and `view.redraw()` to clear highlights in place.

## Reveal names as readers zoom

The page chooses the names available at each zoom level. In each draw, pass projected points to
`createLabelPlacer({ width, height, points, radius, occupied, font })`. Coordinates and radii are
in local CSS pixels. Each point has `x`, `y` and an optional `radius` overriding the default
(zero). Reserve space for pins with an optional list of `{ left, top, right, bottom }` rectangles
in `occupied`. The default measurement font is `500 13px system-ui`.

Call the returned function with `(point, text)` in priority order. It returns the center `{ x, y }`
and reserves that space, or returns `null` if no position fits. Try a shorter label or omit it for
this frame. Keep names available through Find even when a plot is crowded.

## Clean up

Before reusing a host, call `view.destroy()` to remove its handlers, observer and pan buttons. Call
`open.destroy()` to remove its dialog. The page owns any handlers it attached to its own controls.

See [Paper neighbors](../bibliography/explorer.js) for a scaled SVG and the
[Atlas template](../study/optimizer-atlas/page.html.in) for two linked, fixed-size plots. After
editing the library, [repack the Atlas](../study/optimizer-atlas/README.md#update-the-interface)
and run the [site checks](../README.md#check-a-change).
