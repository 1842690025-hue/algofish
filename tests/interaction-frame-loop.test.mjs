import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createWorldFrameBudget } from '../src/world-frame-budget.js';

// Exercise the actual orchestration function with drawing/simulation probes.
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const loop = main.slice(main.indexOf('function animate() {'), main.indexOf('\nexport function resetWorld'));
function harness(hz = 60) {
  const calls = { world: 0, camera: 0, foreground: 0, foregroundTime: 0, playerTime: 0, matrices: 0 };
  const c = {
    requestAnimationFrame() {}, document: { hidden: false }, $: () => ({ hidden: true }),
    clock: { elapsedTime: 0, getDelta() { this.elapsedTime += 1 / hz; return 1 / hz; } },
    worldFrameBudget: createWorldFrameBudget(), SCATTER_BACKDROP_INTERVAL: 1 / 12,
    COMPOSER_BACKDROP_INTERVAL: 1 / 24, cellReveal: null, opinionComposerOpen: false,
    state: { frame: 0, mode: 'person', tween: null, reveal: null, shoal: null },
    keys: new Set(), travel: 0, playerFish: null, schools: [], allFish: [], webNodes: [],
    populationEntries: [], reducedMotion: false, hasRegisteredVisitorFish: () => false,
    updatePlayerFish: dt => { calls.playerTime += dt; }, updateAutoOrbit() {},
    controls: { update() { calls.camera++; } },
    scene: { updateMatrixWorld() { calls.matrices++; } }, camera: { updateMatrixWorld() {} },
    wordNetwork: { userData: { updateEndpoints() {}, setSwimTime() {} } },
    renderer: { render() { calls.world++; } }, fishLayer: { render() {} }, populationLayer: { render() {} },
    positionBranchArrows() {}, positionPlayerOpinion() {},
  };
  const reveal = { transitioning: false, update(dt) { calls.foreground++; calls.foregroundTime += dt; } };
  vm.runInNewContext(`${loop}\nthis.tick = animate;`, c);
  return { c, calls, reveal, run: n => { for (let i = 0; i < n; i++) c.tick(); } };
}

for (const hz of [60, 120, 144]) {
  test(`cloud keeps foreground cadence while world renders at 12 fps on ${hz} Hz`, () => {
    const h = harness(hz); h.c.cellReveal = h.reveal; h.run(hz * 2);
    assert.equal(h.calls.foreground, hz * 2);
    assert.ok(h.calls.world >= 24 && h.calls.world <= 25);
    assert.equal(h.calls.camera, h.calls.world);
    assert.equal(h.calls.matrices, h.calls.world);
    assert.ok(Math.abs(h.calls.foregroundTime - 2) < 1e-8);
    assert.ok(h.calls.playerTime > 1.9 && h.calls.playerTime <= 2.001);
  });
}

test('scatter and avatar expansion defer background work without accumulating a catch-up jump', () => {
  const h = harness(); h.c.cellReveal = h.reveal; h.reveal.transitioning = true;
  h.run(60);
  assert.equal(h.calls.world, 0); assert.equal(h.calls.camera, 0);
  assert.equal(h.calls.foreground, 60); assert.equal(h.calls.playerTime, 0);
  h.reveal.transitioning = false; h.run(1);
  assert.equal(h.calls.world, 1); assert.ok(h.calls.playerTime < .02);
  h.c.cellReveal = null; h.run(60);
  assert.equal(h.calls.world, 61);
});

test('composer keeps camera handling at RAF cadence and background at 24 fps', () => {
  const h = harness(); h.c.opinionComposerOpen = true; h.run(120);
  assert.equal(h.calls.camera, 120);
  assert.ok(h.calls.world >= 48 && h.calls.world <= 49);
  assert.ok(Math.abs(h.calls.playerTime - 2) < 1e-8);
});
