import { generateFrame } from './engine.js';
import { canvasPixelRatio } from '../canvas-resolution.js';

function makePalette(shadow, highlight) {
  return Array.from({ length: 64 }, (_, index) => {
    const strength = (index / 63) ** 0.72;
    const color = shadow.map((channel, i) => Math.round(channel + (highlight[i] - channel) * strength));
    return `rgb(${color.join(',')})`;
  });
}

const white = makePalette([24, 24, 24], [255, 255, 255]);
const red = makePalette([55, 9, 18], [255, 80, 96]);
const blue = makePalette([15, 29, 66], [92, 153, 255]);

const RAIN_REVEAL_MS = 1650;
const TILE_FADE_START_MS = 550;
const TILE_FADE_END_MS = 2500;

function easedProgress(elapsed, duration) {
  const part = Math.min(1, Math.max(0, elapsed / duration));
  return part * part * (3 - 2 * part);
}

function paletteForCell(index) {
  // Keep the sparse accent cells stable as the rain moves through them.
  const bucket = (Math.imul(index + 1, 0x9e3779b1) >>> 16) % 100;
  if (bucket < 3) return red;
  if (bucket < 6) return blue;
  return white;
}

export function mountRain(canvas, {
  playing = true, onFrame = null, glyphForCell = null, replacementScaleAt = null, brightnessLift = 0,
  leadingTiles = null,
} = {}) {
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Could not initialize the ASCII rain canvas.');
  const liftedLevels = brightnessLift ? Array.from({ length: 64 }, (_, index) => {
    const room = Math.max(0, 0.86 - index / 63);
    return Math.round(index * (1 + brightnessLift * room));
  }) : null;

  let width, height, fontSize, cellWidth, cellHeight, columns, rows;
  let isPlaying = Boolean(playing);
  let animationFrame = null;
  let elapsed = 0;
  let visibleElapsedMs = 0;
  let previousFrame;
  let previousPlayingFrame;
  let previousPaint = -Infinity;
  let disposed = false;

  function paint() {
    const { chars, levels } = generateFrame('rain', columns, rows, elapsed);
    const rainOpacity = leadingTiles ? easedProgress(visibleElapsedMs, RAIN_REVEAL_MS) : 1;
    const scale = replacementScaleAt?.(visibleElapsedMs) ?? 1;
    const fontFamily = "'SFMono-Regular', Consolas, monospace";
    const baseFont = `${fontSize}px ${fontFamily}`;
    const replacementWidth = cellWidth * scale;
    const depthGrowth = (scale - 1) * 0.36;
    // Spread the rows smoothly toward the bottom and match the font to the
    // local row spacing. The underlying rain trails keep their original phase.
    const replacementRows = scale === 1 ? null : Array.from({ length: rows }, (_, row) => {
      const y = (row + 0.5) * cellHeight;
      const depth = y / Math.max(1, height);
      return {
        y: y * (scale + depthGrowth * depth),
        font: `${(fontSize * (scale + 2 * depthGrowth * depth)).toFixed(2)}px ${fontFamily}`,
      };
    });
    let currentFont = baseFont;
    context.fillStyle = rainOpacity === 1 ? '#09090d'
      : `rgb(${2 + rainOpacity * 7}, ${4 + rainOpacity * 5}, ${8 + rainOpacity * 5})`;
    context.fillRect(0, 0, width, height);
    context.globalAlpha = rainOpacity;
    context.font = baseFont;
    context.textAlign = 'center';
    context.textBaseline = 'middle';

    for (let index = 0; index < chars.length; index++) {
      const originalGlyph = chars[index];
      if (originalGlyph === ' ') continue;
      const glyph = glyphForCell?.(originalGlyph, index, columns, visibleElapsedMs) ?? originalGlyph;
      const replaced = glyph !== originalGlyph;
      const row = Math.floor(index / columns);
      const projected = replaced ? replacementRows?.[row] : null;
      const font = projected?.font ?? baseFont;
      if (font !== currentFont) {
        context.font = font;
        currentFont = font;
      }
      const level = Math.round(levels[index] * 63);
      context.fillStyle = paletteForCell(index)[liftedLevels?.[level] ?? level];
      const baseX = (index % columns + 0.5) * cellWidth;
      const x = projected ? width / 2 + (baseX - width / 2) * scale : baseX;
      const y = projected?.y ?? (row + 0.5) * cellHeight;
      if (replaced) context.fillText(glyph, x, y, replacementWidth);
      else context.fillText(glyph, x, y);
    }
    context.globalAlpha = 1;
    if (leadingTiles && visibleElapsedMs < TILE_FADE_END_MS) {
      const opacity = 1 - easedProgress(visibleElapsedMs - TILE_FADE_START_MS, TILE_FADE_END_MS - TILE_FADE_START_MS);
      leadingTiles.render(context, width, height, leadingTiles.handoffMs + visibleElapsedMs, opacity);
    } else {
      leadingTiles = null;
    }
  }

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const pixelRatio = canvasPixelRatio(width, height);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    fontSize = Math.max(11, width / 160, height / 85);
    cellWidth = fontSize * 0.61;
    cellHeight = fontSize * 1.11;
    columns = Math.max(1, Math.ceil(width / cellWidth));
    rows = Math.max(1, Math.ceil(height / cellHeight));
    paint();
  }

  function scheduleFrame() {
    if (animationFrame === null && !disposed && !document.hidden && (isPlaying || onFrame || glyphForCell)) {
      animationFrame = requestAnimationFrame(tick);
    }
  }

  function stopFrames() {
    if (animationFrame !== null) cancelAnimationFrame(animationFrame);
    animationFrame = null;
    previousFrame = undefined;
    previousPlayingFrame = undefined;
  }

  function tick(now) {
    animationFrame = null;
    if (disposed || document.hidden) {
      stopFrames();
      return;
    }
    if (previousFrame !== undefined) visibleElapsedMs += now - previousFrame;
    previousFrame = now;

    if (isPlaying) {
      if (previousPlayingFrame !== undefined) elapsed += (now - previousPlayingFrame) / 1000;
      previousPlayingFrame = now;
    }
    // A stationary frame can change its glyphs without advancing the rain.
    if ((isPlaying || glyphForCell) && now - previousPaint >= 1000 / 30 - 1) {
      paint();
      previousPaint = now;
    }

    // The intro clock also advances when reduced motion leaves the rain still.
    onFrame?.(visibleElapsedMs);
    scheduleFrame();
  }

  function onVisibilityChange() {
    stopFrames();
    scheduleFrame();
  }

  resize();
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('resize', resize);
  scheduleFrame();

  return {
    setPlaying(nextPlaying) {
      const next = Boolean(nextPlaying);
      if (disposed || next === isPlaying) return;
      isPlaying = next;
      previousPlayingFrame = undefined;
      if (isPlaying || onFrame || glyphForCell) scheduleFrame();
      else stopFrames();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stopFrames();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('resize', resize);
    },
  };
}
