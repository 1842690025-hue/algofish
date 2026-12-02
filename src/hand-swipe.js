const SWIPE_WINDOW_MS = 900;
const MIN_SWIPE_MS = 85;
const MIN_VERTICAL_DISTANCE = .20;
const MIN_VERTICAL_RATIO = 1.15;
const MAX_SAMPLE_GAP_MS = 180;
const REARM_MS = 150;
const REARM_DISTANCE = .035;

export function createHandSwipeDetector({ minVerticalDistance = MIN_VERTICAL_DISTANCE } = {}) {
  const samples = [];
  const rearmDistance = Math.min(REARM_DISTANCE, minVerticalDistance / 4);
  let lastSample;
  let restAnchor;

  function reset() {
    samples.length = 0;
    lastSample = undefined;
    restAnchor = undefined;
  }

  function update(point, time) {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y) || !Number.isFinite(time)) {
      reset();
      return null;
    }
    if (lastSample && time <= lastSample.time) return null;
    if (lastSample && time - lastSample.time > MAX_SAMPLE_GAP_MS) reset();
    const current = { x: point.x, y: point.y, time };
    lastSample = current;

    if (restAnchor) {
      // One stroke selects once. A brief pause clears the stroke and its return motion.
      if (Math.abs(current.y - restAnchor.y) > rearmDistance) restAnchor = current;
      if (time - restAnchor.time >= REARM_MS) {
        restAnchor = undefined;
        samples.push(current);
      }
      return null;
    }

    while (samples.length && time - samples[0].time > SWIPE_WINDOW_MS) samples.shift();
    let previousY = current.y;
    let travelled = 0, largestStep = 0;
    for (let index = samples.length - 1; index >= 0; index--) {
      const start = samples[index];
      const step = Math.abs(previousY - start.y);
      travelled += step;
      largestStep = Math.max(largestStep, step);
      previousY = start.y;
      const elapsed = time - start.time;
      const vertical = current.y - start.y;
      const distance = Math.abs(vertical);
      const horizontal = Math.abs(current.x - start.x);
      if (elapsed < MIN_SWIPE_MS || distance < minVerticalDistance ||
          distance < MIN_VERTICAL_RATIO * horizontal ||
          distance < .75 * travelled || largestStep > .72 * distance) continue;

      restAnchor = current;
      samples.length = 0;
      return vertical < 0 ? 'up' : 'down';
    }
    samples.push(current);
    return null;
  }

  return { update, reset };
}
