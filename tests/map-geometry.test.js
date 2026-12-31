import assert from 'node:assert/strict';
import test from 'node:test';
import { createViewport } from '../site/map-geometry.js';

const a = { id: 'a', x: 25, y: 50 };
const b = { id: 'b', x: 75, y: 50 };

function artwork() {
  const view = createViewport({ points: [a, b], extent: [0, 0, 100, 100], maxZoom: 4 });
  view.resize(600, 200);
  return view;
}

test('a fit adapts to the available space until a manual pan or zoom', () => {
  const view = artwork();
  view.show(['a', 'b'], true);
  assert.equal(view.zoom, 4);
  view.resize(200, 600);
  assert.equal(view.zoom, 1);
  view.resize(600, 200);
  assert.equal(view.zoom, 4);
  view.pan(40, 0);
  const panned = view.snapshot().box;
  view.resize(200, 600);
  assert.deepEqual(view.snapshot().box, panned);
  view.show(['a'], true);
  view.zoomBy(0.5);
  view.resize(600, 200);
  assert.equal(view.zoom, 2);
});

test('revealing a point keeps the current scale and reconsiders visibility on resize', () => {
  const view = artwork();
  view.zoomBy(2, 'a');
  view.show(['b'], false);
  view.resize(200, 600);
  const { zoom, project } = view.snapshot();
  assert.equal(zoom, 2);
  assert.deepEqual(project(b), [176, 300]);
  view.reset();
  view.resize(600, 200);
  assert.deepEqual(view.snapshot().box, [0, 0, 100, 100]);
});

test('the pointer stays anchored as the zoom changes and a pinch midpoint moves', () => {
  const view = artwork();
  const anchor = { x: 60, y: 60 };
  const initial = view.snapshot();
  const from = initial.project(anchor);
  view.zoomAt(2, from);
  assert.deepEqual(view.snapshot().project(anchor), from);
  view.zoomAt(3, from, [304, 100]);
  assert.equal(view.zoom, 4);
  assert.deepEqual(view.snapshot().project(anchor), [304, 100]);
  assert.deepEqual(initial.project(anchor), from);
  view.zoomBy(0.01);
  assert.equal(view.zoom, 1);
});

test('empty, coincident and single-axis layouts have finite, selectable positions', () => {
  const view = createViewport({ points: [], maxZoom: 64 });
  view.resize(240, 148);
  assert.deepEqual(view.nearby([120, 74], 10), []);
  view.setLayout([a]);
  assert.deepEqual(view.snapshot().project(a), [120, 74]);
  view.setLayout([a, { ...a, id: 'other' }]);
  view.show(['a', 'other'], true);
  assert.deepEqual(view.nearby([120, 74], 10), ['a', 'other']);
  view.setLayout([a, b]);
  assert.equal(view.zoom, 1);
  assert.deepEqual(view.snapshot().project(b), [220, 74]);
  view.setLayout([a, { ...b, x: a.x, y: 100 }]);
  assert.deepEqual(view.snapshot().project(a), [120, 24]);
});

test('hits are nearest first, keep ties, and ignore markers outside the visible field', () => {
  const points = [a, { ...a, id: 'other' }, { id: 'middle', x: 27, y: 50 }, b];
  const view = createViewport({ points, extent: [0, 0, 100, 100], maxZoom: 4 });
  view.resize(200, 200);
  assert.deepEqual(view.nearby([53, 100], 3), ['middle', 'a', 'other']);
  view.zoomBy(4, 'b');
  assert.deepEqual(view.nearby([0, 100], 400), ['b']);
});

test('rejected points and unknown selections leave the working layout intact', () => {
  const view = artwork();
  assert.throws(() => view.setLayout([a, a]), /unique/);
  assert.throws(() => view.setLayout([{ ...a, x: NaN }]), /finite/);
  assert.throws(() => view.show(['unknown'], true), /Unknown/);
  assert.throws(() => view.zoomBy(NaN, 'b'), /zoom factor/);
  assert.deepEqual(view.nearby([250, 100], 10), ['a']);
});
