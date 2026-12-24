import test from 'node:test';
import assert from 'node:assert/strict';
import { CellReveal, REVEAL_DURATION } from '../src/cell-reveal.js';
import { cellMaterial } from '../src/person-pattern.js';

function mockCanvas() {
  const calls = [];
  const listeners = new Map();
  const context = Object.fromEntries(['setTransform', 'clearRect', 'fillRect', 'fillText', 'drawImage', 'strokeRect']
    .map(name => [name, (...args) => calls.push({ name, args, fillStyle: context.fillStyle })]));
  return {
    width: 0, height: 0, style: {}, calls, listeners, context,
    setAttribute() {},
    getContext: () => context,
    addEventListener: (type, handler) => listeners.set(type, handler),
    removeEventListener: type => listeners.delete(type),
    remove() { this.removed = true; },
  };
}

function setup(options = {}, { reducedMotion = false, sourceCount = 1, settle = true } = {}) {
  const canvases = [], attached = [];
  globalThis.window = { innerWidth: 1200, innerHeight: 800, devicePixelRatio: 2 };
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      const canvas = mockCanvas();
      canvases.push(canvas);
      return canvas;
    },
    body: { append: canvas => attached.push(canvas) },
  };
  const layer = new CellReveal(options);
  const start = () => layer.start({
    snapshot: mockCanvas(), sourceWidth: 1200, sourceHeight: 800, dpr: 2, reducedMotion,
    sources: Array.from({ length: sourceCount }, (_, i) => ({ x: 500 + i % 30, y: 300 + Math.floor(i / 30), w: 8, h: 12 })),
  });
  start();
  if (!reducedMotion && settle) layer.update(REVEAL_DURATION);
  return { layer, canvases, attached, start };
}

const image = () => ({ complete: true, naturalWidth: 1000, naturalHeight: 800 });
const calls = (canvas, name) => canvas.calls.filter(call => call.name === name);
const lastImage = layer => calls(layer.portraitCanvas, 'drawImage').at(-1).args;

test('keeps all source cells, character resolution and 20 fps shimmer without per-frame font rendering', () => {
  const { layer } = setup();
  assert.equal(layer.particles.length, 932);
  assert.equal(layer.hits.length, 932);
  assert.equal(layer.canvas.width, 2400);
  assert.equal(layer.canvas.height, 1600);
  assert.equal(layer.portraitCanvas.width, 1500);
  assert.equal(layer.portraitCanvas.height, 1000);
  assert.equal(layer.portraitCanvas.style.pointerEvents, 'none');
  const before = calls(layer.canvas, 'fillRect').length;
  assert.equal(calls(layer.canvas, 'fillText').length, 0);
  assert.equal(calls(layer.glyphAtlas.canvas, 'fillText').length, 81);
  layer.update(.02);
  assert.equal(calls(layer.canvas, 'fillRect').length, before);
  layer.update(.031);
  assert.equal(calls(layer.canvas, 'fillRect').length - before, 932);
  assert.equal(calls(layer.canvas, 'fillText').length, 0);
  assert.equal(calls(layer.glyphAtlas.canvas, 'fillText').length, 81);
  layer.dispose();

  const larger = setup({}, { reducedMotion: true, sourceCount: 1000 }).layer;
  assert.equal(larger.particles.length, 1000);
  assert.equal(calls(larger.canvas, 'fillRect').length, 1000);
  assert.equal(calls(larger.canvas, 'fillText').length, 0);
  larger.dispose();
});

test('scatter reuses its glyph atlas instead of generating thousands of text rasters', () => {
  const { layer, canvases } = setup({}, { settle: false, sourceCount: 1000 });
  assert.equal(layer.transitioning, true);
  for (let frame = 0; frame < 50; frame++) layer.update(1 / 60);
  assert.equal(layer.ready, true);
  assert.equal(layer.transitioning, false);
  assert.equal(layer.particles.length, 1000);
  assert.equal(canvases.reduce((count, canvas) => count + calls(canvas, 'fillText').length, 0), 81);
  assert.equal(calls(layer.canvas, 'fillText').length, 0);
  assert.equal(layer.hits.length, 1000);
  layer.dispose();
  assert.equal(layer.transitioning, false);
});

test('atlas rendering preserves every cell material glyph, ink, background and center', () => {
  const { layer } = setup();
  layer.update(2.37);
  layer.canvas.calls.length = 0;
  layer.draw();
  const atlas = layer.glyphAtlas;
  const sprites = calls(layer.canvas, 'drawImage');
  const backgrounds = calls(layer.canvas, 'fillRect');
  const atlasGlyphs = calls(atlas.canvas, 'fillText');
  assert.equal(sprites.length, 932);
  for (let i = 0; i < layer.particles.length; i++) {
    const material = cellMaterial(layer.particles[i].material, layer._clock);
    const args = sprites[i].args, box = layer.settledBoxes[i];
    const glyph = atlasGlyphs[args[2] / atlas.cellSize * 9 + args[1] / atlas.cellSize];
    assert.equal(glyph.args[0], material.glyph);
    assert.equal(glyph.fillStyle, material.color);
    assert.equal(backgrounds[i].fillStyle, material.background);
    assert.ok(Math.abs(args[5] + args[7] / 2 - box.x) < 1e-10);
    assert.ok(Math.abs(args[6] + args[8] / 2 - (box.y + box.h * .045)) < 1e-10);
  }
  layer.dispose();
});

test('uses one small original-image crop for every frame of the 0.22 second expansion', () => {
  const portrait = image();
  const { layer } = setup({ portraitForCell: () => portrait });
  const box = layer.settledBoxes[0];
  layer.revealPortrait(0);
  let args = lastImage(layer);
  const cached = args[0];
  assert.notEqual(cached, portrait);
  assert.equal(cached.width, 50);
  assert.equal(cached.height, 50);
  assert.deepEqual(calls(cached, 'drawImage')[0].args, [portrait, 100, 0, 800, 800, 0, 0, 50, 50]);
  assert.equal(args[3], Math.max(box.w, box.h));
  assert.equal(args[1] + args[3] / 2, box.x);
  assert.equal(args[2] + args[4] / 2, box.y);
  assert.equal(layer.transitioning, true);

  layer.update(.11);
  args = lastImage(layer);
  assert.equal(args[0], cached);
  const halfSize = (Math.max(box.w, box.h) + 40) / 2;
  assert.ok(Math.abs(args[3] - halfSize) < 1e-10);
  layer.update(.11);
  args = lastImage(layer);
  assert.equal(args[0], cached);
  assert.equal(layer.transitioning, false);
  assert.equal(cached.context.imageSmoothingQuality, 'high');
  assert.deepEqual(args.slice(1), [box.x - 20, box.y - 20, 40, 40]);
  assert.equal(layer.revealed.get(0).portrait, portrait, 'original image remains available');

  const avatarPaints = calls(layer.portraitCanvas, 'drawImage').length;
  const characterPaints = calls(layer.canvas, 'fillRect').length;
  for (let i = 0; i < 10; i++) layer.update(.06);
  assert.equal(calls(layer.portraitCanvas, 'drawImage').length, avatarPaints);
  assert.equal(calls(cached, 'drawImage').length, 1);
  assert.equal(calls(layer.canvas, 'fillRect').length - characterPaints, 10 * 931);
  assert.equal(calls(layer.canvas, 'fillText').length, 0);
  layer.dispose();
});

test('avatar hover repaints only portraits and preserves the original outline', () => {
  const { layer } = setup({ portraitForCell: image }, { reducedMotion: true });
  layer.revealPortrait(0);
  const basePaints = layer.canvas.calls.length;
  const box = layer.settledBoxes[0];
  layer.setHoverKey(0);
  assert.equal(layer.canvas.calls.length, basePaints);
  assert.deepEqual(calls(layer.portraitCanvas, 'strokeRect').at(-1).args, [box.x - 21, box.y - 21, 42, 42]);
  assert.equal(layer.portraitCtx.lineWidth, .75);
  assert.equal(layer.portraitCtx.strokeStyle, '#f5f5f5');
  const portraitPaints = layer.portraitCanvas.calls.length;
  layer.setHoverKey(0);
  assert.equal(layer.portraitCanvas.calls.length, portraitPaints);
  layer.setHoverKey(null);
  assert.equal(layer.canvas.calls.length, basePaints);
  assert.equal(calls(layer.revealed.get(0).cache, 'drawImage').length, 1);
  layer.dispose();
});

test('waiting or failed images retain their cells and activate only once after decoding', () => {
  const portrait = { complete: true, naturalWidth: 0, naturalHeight: 0 };
  let notified = 0;
  const { layer } = setup({ portraitForCell: () => portrait, onReveal: () => notified++ }, { reducedMotion: true });
  const basePaints = layer.canvas.calls.length;
  layer.revealPortrait(0);
  layer.update(.1);
  assert.equal(notified, 0);
  assert.equal(layer.canvas.calls.length, basePaints);
  assert.equal(layer.hits.length, 932);
  assert.equal(layer.portraitHits.length, 0);
  assert.equal(layer.transitioning, false, 'image waiting must not freeze the background');
  portrait.naturalWidth = portrait.naturalHeight = 256;
  layer.update(.01);
  assert.equal(notified, 1);
  assert.equal(layer.hits.length, 931);
  assert.equal(layer.portraitHits.length, 1);
  layer.update(.1);
  assert.equal(notified, 1);
  layer.dispose();
});

test('portraits win overlapping hit tests in their original drawing order', () => {
  const { layer } = setup({ portraitForCell: image }, { reducedMotion: true });
  layer.settledBoxes[1] = { ...layer.settledBoxes[0] };
  layer.revealPortrait(0);
  layer.revealPortrait(1);
  const { x, y } = layer.settledBoxes[0];
  assert.equal(layer.hitAt(x, y).key, 1);
  layer.canRevealCell = key => key !== 1;
  assert.equal(layer.hitAt(x, y).key, 0);
  layer.dispose();
});

test('resize keeps full character DPR while reusing the 50 px avatar preview at bounded overlay DPR', () => {
  const portrait = image();
  const { layer } = setup({ portraitForCell: () => portrait }, { reducedMotion: true });
  layer.revealPortrait(0);
  const entry = layer.revealed.get(0), firstCache = entry.cache;
  const firstGlyphAtlas = layer.glyphAtlas.canvas;
  layer.resize(1200, 800, 2);
  assert.equal(entry.cache, firstCache);
  assert.equal(firstGlyphAtlas.width, 0);
  assert.notEqual(layer.glyphAtlas.canvas, firstGlyphAtlas);
  layer.resize(900, 700, 2);
  assert.equal(entry.cache, firstCache);
  layer.resize(900, 700, 3);
  assert.equal(layer.canvas.width, 2700);
  assert.equal(layer.canvas.height, 2100);
  assert.equal(layer.portraitCanvas.width, 1125);
  assert.equal(layer.portraitCanvas.height, 875);
  assert.equal(entry.cache, firstCache);
  assert.equal(entry.cache.width, 50);
  assert.equal(calls(entry.cache, 'drawImage').length, 1);
  assert.equal(calls(entry.cache, 'drawImage')[0].args[0], portrait);
  const box = layer.settledBoxes[0];
  assert.deepEqual(lastImage(layer).slice(1), [box.x - 20, box.y - 20, 40, 40]);
  layer.dispose();
});

test('dispose releases both layers, bitmap caches, hit targets and event handlers', () => {
  const { layer, attached } = setup({ portraitForCell: image }, { reducedMotion: true });
  layer.revealPortrait(0);
  const cache = layer.revealed.get(0).cache;
  const glyphCache = layer.glyphAtlas.canvas;
  assert.equal(attached.length, 2);
  layer.dispose();
  layer.dispose();
  assert.ok(attached.every(canvas => canvas.removed && !canvas.width && !canvas.height));
  assert.equal(cache.width, 0);
  assert.equal(glyphCache.width, 0);
  assert.equal(layer.canvas.listeners.size, 0);
  assert.equal(layer.revealed.size, 0);
  assert.equal(layer.portraitHits.length, 0);
  const count = layer.portraitCanvas.calls.length;
  layer.update(1);
  layer.setHoverKey(0);
  assert.equal(layer.portraitCanvas.calls.length, count);
});

test('late portrait promises cannot repopulate a restarted or disposed reveal', async () => {
  let resolvePortrait, notifications = 0;
  const pending = new Promise(resolve => { resolvePortrait = resolve; });
  const { layer, start } = setup({ portraitForCell: () => pending, onReveal: () => notifications++ }, { reducedMotion: true });
  layer.revealPortrait(0);
  assert.equal(layer.pendingPortraits.size, 1);
  start();
  assert.equal(layer.pendingPortraits.size, 0);
  resolvePortrait(image());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(layer.revealed.size, 0);
  assert.equal(notifications, 0);
  layer.dispose();
});
