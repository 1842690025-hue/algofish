import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorldFrameBudget } from '../src/world-frame-budget.js';

for (const hz of [60, 120, 144]) {
  test(`24 fps background keeps elapsed motion time on ${hz} Hz displays`, () => {
    const budget = createWorldFrameBudget();
    let frames = 0, simulation = 0;
    for (let i = 0; i < hz * 10; i++) {
      const step = budget.advance(1 / hz, 1 / hz, 1 / 24);
      if (step !== null) { frames++; simulation += step; }
    }
    simulation += budget.advance(0, 0, 0);
    assert.ok(frames >= 240 && frames <= 241, `painted ${frames} frames`);
    assert.ok(Math.abs(simulation - 10) < 1e-8, `advanced ${simulation} seconds`);
  });
}

test('normal exploration remains at the display cadence', () => {
  const budget = createWorldFrameBudget();
  for (let i = 0; i < 120; i++) assert.equal(budget.advance(1 / 120, 1 / 120), 1 / 120);
});

test('closing a modal renders immediately and consumes pending movement', () => {
  const budget = createWorldFrameBudget();
  budget.advance(.01, .01, 1 / 24);
  assert.equal(budget.advance(.01, .01, 1 / 24), null);
  assert.equal(budget.advance(.01, .01, 0), .02);
});

test('visibility reset discards stale elapsed time without a resume jump', () => {
  const budget = createWorldFrameBudget();
  budget.advance(.01, .01, 1 / 24);
  budget.advance(.01, .01, 1 / 24);
  budget.reset();
  assert.equal(budget.advance(.01, .01, 1 / 24), .01);
});

test('a stalled frame preserves the callers bounded simulation delta', () => {
  const budget = createWorldFrameBudget();
  budget.advance(.01, .01, 1 / 24);
  assert.equal(budget.advance(2, .04, 1 / 24), .04);
  assert.equal(budget.advance(.001, .001, 1 / 24), null);
});
