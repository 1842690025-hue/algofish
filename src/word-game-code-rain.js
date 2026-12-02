import { canvasPixelRatio } from './canvas-resolution.js';

const GLYPHS = ':;t%SX8#@01+-=/<>{}[]';
const PILE_INK = ['#1f2b3c', '#27364a', '#35465d', '#45566d', '#5a6a81'];
const RAIN_INK = ['#283447', '#334259', '#40526a', '#526680', '#687d99'];
const FILL_MS = 2550;
const HOLD_MS = 260;
const PAINT_MS = 1000 / 30;

function grain(column, row, seed = 0) {
  let value = Math.imul(column + 1, 0x27d4eb2d) ^ Math.imul(row + 1, 0x165667b1) ^ seed;
  value = Math.imul(value ^ value >>> 15, 0x85ebca6b);
  return ((value ^ value >>> 13) >>> 0) / 4294967296;
}

export function mountCodeRain(canvas, { reducedMotion = false, accumulate = true } = {}) {
  const context = canvas.getContext('2d');
  if (!context) return null;
  const texture = accumulate ? document.createElement('canvas') : null;
  const textureContext = texture?.getContext('2d', { alpha: false });
  if (texture && !textureContext) return null;

  let width, height, cellWidth, cellHeight, rows, rowOffset, font;
  let columns = [];
  let disposed = false, frame = null, previous, lastPaint = -Infinity;
  let flood = null;

  function styleGlyphs(ctx) {
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
  }

  function makeTexture() {
    textureContext.fillStyle = '#080f1a';
    textureContext.fillRect(0, 0, width, height);
    styleGlyphs(textureContext);
    for (let column = 0; column < columns.length; column++) {
      const x = (column + .5) * cellWidth;
      for (let row = 0; row < rows; row++) {
        const tone = grain(column, row);
        const y = rowOffset + (row + .5) * cellHeight;
        if (tone > .90) {
          textureContext.fillStyle = '#131e2e';
          textureContext.fillRect(x - cellWidth * .44, y - cellHeight * .45, cellWidth * .88, cellHeight * .90);
        }
        textureContext.fillStyle = PILE_INK[Math.floor(tone * PILE_INK.length)];
        const glyph = GLYPHS[Math.floor(grain(row, column, 923) * GLYPHS.length)];
        textureContext.fillText(glyph, x, y);
      }
    }
  }

  function resize() {
    const oldColumns = columns, oldHeight = height, oldRows = rows;
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    const fontSize = Math.min(15, Math.max(10, width / 124));
    const columnCount = Math.max(1, Math.ceil(width / (fontSize * .84)));
    cellWidth = width / columnCount;
    cellHeight = Math.min(height, Math.ceil(fontSize * 1.24));
    rows = Math.ceil(height / cellHeight);
    rowOffset = height - rows * cellHeight;
    font = `600 ${fontSize.toFixed(1)}px ui-monospace, Menlo, Consolas, monospace`;
    columns = Array.from({ length: columnCount }, (_, index) => {
      const old = oldColumns[Math.floor(index * oldColumns.length / columnCount)];
      const cap = accumulate ? Math.max(1, Math.round(rows * (.205 + .09 * grain(index, 3)))) : 0;
      let level = Math.floor(grain(index, 4) * Math.min(cap, 3));
      if (reducedMotion) level = cap;
      if (old) level = Math.min(cap, Math.round(old.level * rows / oldRows));
      return {
        cap, level,
        head: old ? old.head * height / oldHeight : height * (grain(index, 1) * 1.3 - .65),
        speed: old?.speed ?? 140 + 280 * grain(index, 2),
        tail: old?.tail ?? 3 + Math.floor(9 * grain(index, 6)),
        seed: old?.seed ?? index * 71,
      };
    });
    const ratio = canvasPixelRatio(width, height);
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    const xScale = canvas.width / width, yScale = canvas.height / height;
    context.setTransform(xScale, 0, 0, yScale, 0, 0);
    if (texture) {
      texture.width = canvas.width;
      texture.height = canvas.height;
      textureContext.setTransform(xScale, 0, 0, yScale, 0, 0);
      makeTexture();
    }
    paint();
  }

  function skyline(column, index, progress) {
    if (!flood) return height - column.level * cellHeight;
    if (progress >= 1) return 0;
    const lag = grain(index, 5) * .16;
    const rise = Math.max(0, (progress - lag) / (1 - lag)) ** 1.27;
    const level = Math.floor(column.level + (rows - column.level) * rise);
    return Math.max(0, height - level * cellHeight);
  }

  function paint() {
    const progress = flood ? Math.min(1, flood.elapsed / FILL_MS) : 0;
    context.clearRect(0, 0, width, height);
    if (progress === 1) {
      context.drawImage(texture, 0, 0, width, height);
      flood.onProgress?.(1, flood.elapsed);
      return;
    }
    styleGlyphs(context);
    columns.forEach((column, index) => {
      const x = (index + .5) * cellWidth;
      const landing = skyline(column, index, progress);
      const headRow = Math.floor((column.head - rowOffset) / cellHeight);
      for (let offset = 0; offset < column.tail; offset++) {
        const row = headRow - offset;
        const y = rowOffset + (row + .5) * cellHeight;
        if (y < 0 || y >= landing) continue;
        const light = Math.round((1 - offset / column.tail) * (2 + progress * 2));
        context.fillStyle = RAIN_INK[light];
        const glyph = GLYPHS[Math.floor(grain(index, row, column.seed) * GLYPHS.length)];
        context.fillText(glyph, x, y);
      }
    });
    if (!texture) return;
    context.save();
    context.beginPath();
    let piledHeight = 0;
    columns.forEach((column, index) => {
      const y = skyline(column, index, progress);
      const pileHeight = height - y;
      piledHeight += pileHeight;
      context.rect(index * cellWidth, y, cellWidth, pileHeight);
    });
    context.clip();
    context.drawImage(texture, 0, 0, width, height);
    context.restore();
    flood?.onProgress?.(piledHeight / (columns.length * height), flood.elapsed);
  }

  function advance(delta) {
    const progress = flood ? Math.min(1, flood.elapsed / FILL_MS) : 0;
    for (let index = 0; index < columns.length; index++) {
      const column = columns[index];
      column.head += column.speed * (1 + 2.4 * progress) * delta / 1000;
      if (column.head < skyline(column, index, progress) + cellHeight * .35) continue;
      column.seed += 113;
      if (!flood && column.level < column.cap) {
        column.level = Math.min(column.cap, column.level + (grain(index, 7, column.seed) < .27 ? 2 : 1));
      }
      column.head = -cellHeight * (1 + 15 * grain(index, 8, column.seed));
    }
  }

  function tick(now) {
    frame = null;
    if (disposed || document.hidden) return;
    const delta = Math.min(50, now - (previous ?? now));
    previous = now;
    if (flood) flood.elapsed += delta;
    advance(delta);
    const covered = flood && flood.elapsed >= FILL_MS + HOLD_MS;
    if (covered || now - lastPaint >= PAINT_MS - 1) {
      paint();
      lastPaint = now;
    }
    if (covered) {
      flood.onCovered?.();
      return;
    }
    frame = requestAnimationFrame(tick);
  }

  function syncVisibility() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    previous = undefined;
    if (!disposed && !document.hidden && (!reducedMotion || flood) && (!flood || flood.elapsed < FILL_MS + HOLD_MS)) {
      frame = requestAnimationFrame(tick);
    }
  }

  resize();
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', syncVisibility);
  syncVisibility();
  return {
    flood(onCovered, onProgress) {
      if (!texture || disposed || flood) return;
      // Landing stops as the next phase starts, so the current column heights
      // serve as its starting skyline, including after a resize.
      flood = { elapsed: reducedMotion ? FILL_MS : 0, onCovered, onProgress };
      syncVisibility();
    },
    dispose() {
      disposed = true;
      syncVisibility();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', syncVisibility);
    },
  };
}
