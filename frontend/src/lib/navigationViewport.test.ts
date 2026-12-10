import assert from 'node:assert/strict'
import test from 'node:test'
import { zoomIdentity } from 'd3'
import {
  centeredTransform,
  fitTransform,
  initialTransform,
  minimapGeometry,
  minimapPointToWorld,
  panTransform,
  shouldShowMinimap,
  viewportRectInMinimap,
} from './navigationViewport.js'

test('fit transform centres the layout and caps the scale', () => {
  const fitted = fitTransform({ width: 1000, height: 500 }, 500, 500)

  assert.ok(Math.abs(fitted.k - 0.49) < 1e-9)
  assert.ok(Math.abs(fitted.x - 5) < 1e-9)
  assert.ok(Math.abs(fitted.y - 127.5) < 1e-9)

  const invalid = fitTransform({ width: 1000, height: 500 }, 0, 0)
  assert.deepEqual([invalid.k, invalid.x, invalid.y], [1, 0, 0])
})

test('fit transform scales very large layouts until their full bounds fit', () => {
  const fitted = fitTransform({ width: 20000, height: 1000 }, 500, 500)

  assert.ok(fitted.k < 0.05)
  assert.ok(fitted.x >= 0)
  assert.ok(fitted.x + 20000 * fitted.k <= 500)
  assert.ok(fitted.y >= 0)
  assert.ok(fitted.y + 1000 * fitted.k <= 500)
})

test('initial transform keeps graphs that already fit readable', () => {
  const small = initialTransform({ width: 100, height: 100 }, 500, 500)
  assert.equal(small.k, 1.25)

  const large = initialTransform({ width: 1000, height: 500 }, 500, 500)
  assert.ok(Math.abs(large.k - 0.637) < 1e-9)
  assert.ok(large.k < 1)
})

test('minimap is only suggested when the layout overflows the viewport', () => {
  assert.equal(shouldShowMinimap({ width: 1000, height: 400 }, { width: 500, height: 500 }), true)
  assert.equal(shouldShowMinimap({ width: 300, height: 300 }, { width: 500, height: 500 }), false)
  assert.equal(shouldShowMinimap({ width: 0, height: 300 }, { width: 500, height: 500 }), false)
})

test('minimap geometry preserves the layout aspect ratio', () => {
  const geometry = minimapGeometry({ width: 1000, height: 500 }, 200, 100)

  assert.ok(Math.abs(geometry.scale - 0.2) < 1e-9)
  assert.equal(geometry.width, 200)
  assert.equal(geometry.height, 100)

  const tall = minimapGeometry({ width: 100, height: 1000 }, 200, 100)
  assert.ok(Math.abs(tall.scale - 0.1) < 1e-9)
  assert.ok(Math.abs(tall.width - 10) < 1e-9)
  assert.equal(tall.height, 100)
})

test('viewport rectangle maps the visible world area into minimap space', () => {
  const geometry = minimapGeometry({ width: 1000, height: 1000 }, 100, 100)
  const identityRect = viewportRectInMinimap(
    zoomIdentity,
    { width: 500, height: 400 },
    { width: 1000, height: 1000 },
    geometry,
  )

  assert.deepEqual(identityRect, {
    x: 0,
    y: 0,
    width: 50,
    height: 40,
    coversLayout: false,
  })

  const zoomed = zoomIdentity.translate(-100, -50).scale(2)
  const zoomedRect = viewportRectInMinimap(
    zoomed,
    { width: 500, height: 400 },
    { width: 1000, height: 1000 },
    geometry,
  )

  assert.ok(zoomedRect)
  assert.ok(Math.abs(zoomedRect.x - 5) < 1e-9)
  assert.ok(Math.abs(zoomedRect.y - 2.5) < 1e-9)
  assert.ok(Math.abs(zoomedRect.width - 25) < 1e-9)
  assert.ok(Math.abs(zoomedRect.height - 20) < 1e-9)
})

test('viewport rectangle reports when it covers the whole layout and when it is offscreen', () => {
  const geometry = minimapGeometry({ width: 1000, height: 1000 }, 100, 100)
  const covering = viewportRectInMinimap(
    zoomIdentity.translate(100, 100).scale(0.5),
    { width: 1000, height: 1000 },
    { width: 1000, height: 1000 },
    geometry,
  )
  assert.equal(covering?.coversLayout, true)
  assert.deepEqual(
    [covering?.x, covering?.y, covering?.width, covering?.height],
    [0, 0, 100, 100],
  )

  const offscreen = viewportRectInMinimap(
    zoomIdentity.translate(100000, 0),
    { width: 500, height: 400 },
    { width: 1000, height: 1000 },
    geometry,
  )
  assert.equal(offscreen, null)
})

test('minimap point conversion clamps to the layout bounds', () => {
  const geometry = minimapGeometry({ width: 1000, height: 1000 }, 100, 100)

  assert.deepEqual(minimapPointToWorld({ x: 50, y: 50 }, geometry, { width: 1000, height: 1000 }), {
    x: 500,
    y: 500,
  })
  assert.deepEqual(minimapPointToWorld({ x: -20, y: 200 }, geometry, { width: 1000, height: 1000 }), {
    x: 0,
    y: 1000,
  })
})

test('centred and panned transforms keep world points and scale stable', () => {
  const centred = centeredTransform({ x: 500, y: 250 }, 0.5, { width: 500, height: 500 })
  assert.deepEqual([centred.k, centred.x, centred.y], [0.5, 0, 125])

  const panned = panTransform(zoomIdentity.translate(10, 20).scale(2), 30, -5)
  assert.deepEqual([panned.k, panned.x, panned.y], [2, 40, 15])
})
