import { TOPICS } from '../topics.js?v=10';

const CHINESE_START_MS = 2500;
const TRANSITION_MS = 2200;
const CHINESE_DURATION_MS = 3500;
export const OPENING_DURATION_MS = CHINESE_START_MS + TRANSITION_MS + CHINESE_DURATION_MS;

const characters = [...new Set(TOPICS.flatMap(topic => Array.from(
  topic.title + topic.streams.flat().join(''),
)))];

function hash(value) {
  let bits = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  bits = Math.imul(bits ^ (bits >>> 15), 0x846ca68b);
  return (bits ^ (bits >>> 16)) >>> 0;
}

export function openingGlyph(glyph, index, columns, visibleMs) {
  const progress = (visibleMs - CHINESE_START_MS) / TRANSITION_MS;
  if (progress <= 0) return glyph;

  // Neighboring characters in a column begin to change around the same time.
  const lane = index % columns;
  const threshold = (hash(lane + 19) * 0.72 + hash(index + 573) * 0.28) / 0x100000000;
  if (progress < threshold) return glyph;
  const tick = Math.floor(visibleMs / 500);
  return characters[hash(index + Math.imul(tick, 0x9e3779b1)) % characters.length];
}

export function openingGlyphScale(visibleMs) {
  const progress = Math.max(0, Math.min(1, (visibleMs - CHINESE_START_MS - TRANSITION_MS) / CHINESE_DURATION_MS));
  return 1 + 0.68 * progress * progress * (3 - 2 * progress);
}
