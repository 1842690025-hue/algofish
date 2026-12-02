const MAX_RATIO = 3;
const MAX_PIXELS = 3840 * 2160;
const MAX_EDGE = 4096;

// Match the display while keeping full-window buffers manageable.
export function canvasPixelRatio(width, height, {
  nativeRatio = window.devicePixelRatio || 1,
  maxEdge = MAX_EDGE,
} = {}) {
  const pixels = Math.max(1, width * height);
  const edge = Math.max(1, width, height);
  return Math.min(nativeRatio, MAX_RATIO, Math.sqrt(MAX_PIXELS / pixels), maxEdge / edge);
}
