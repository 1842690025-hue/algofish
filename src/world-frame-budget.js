// Pace background work without losing simulation time between painted frames.
// Foreground pointer/camera/portrait animation keeps its own RAF cadence.
export function createWorldFrameBudget() {
  let accumulatedDelta = 0, remainder = 0, previousInterval = null;
  return {
    reset() {
      accumulatedDelta = 0;
      remainder = 0;
      previousInterval = null;
    },
    advance(elapsed, delta, interval = 0) {
      accumulatedDelta += delta;
      remainder += elapsed;
      const changed = interval !== previousInterval;
      previousInterval = interval;
      if (!changed && interval > 0 && remainder + 1e-9 < interval) return null;
      // Carry the fractional frame so 24 fps does not round down to 20 at 60 Hz.
      remainder = interval > 0
        ? Math.max(0, remainder - Math.floor((remainder + 1e-9) / interval) * interval) : 0;
      const step = accumulatedDelta;
      accumulatedDelta = 0;
      return step;
    },
  };
}
