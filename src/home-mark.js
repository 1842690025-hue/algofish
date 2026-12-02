import { HOME_FISH_SHAPES } from './home-fish-shapes.js?v=3';
import { canvasPixelRatio } from './canvas-resolution.js';

const WORD = 'ALGOFISH';
const ALPHABET = ':;t%SX8#@01234567';
const END_GLYPHS = 'X8#@%S01+[]{}';
const ACCENTS = ['#e0892c', '#e03a32', '#b44ae0', '#33c8cc', '#3cb54a', '#6380ff', '#d9c14a'];
const CELL_HEIGHT = 1.42;
const SWIM_SPEED = .8;
const TITLE_SWITCH_MS = 5000;
const FISH_SWITCH_MS = 4000;
const FISH_MORPH_MS = 850;
const END_CODE_COUNT = 6;
const END_CODE_STEP_MS = 240;
const END_CODE_FADE_MS = 160;
const END_CODE_HOLD_MS = 1200;
const END_CODES_READY_MS = FISH_MORPH_MS + (END_CODE_COUNT - 1) * END_CODE_STEP_MS + END_CODE_FADE_MS;
const END_CODE_SWITCH_MS = END_CODES_READY_MS + END_CODE_HOLD_MS;
const TITLE_RETURN_MS = 1750;
const LETTERS = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
};
const GRAYS = Array.from({ length: 64 }, (_, i) => {
  const gray = 50 + i * 2;
  return `rgb(${gray - 5},${gray},${gray + 11})`;
});
const clamp01 = value => Math.min(1, Math.max(0, value));
const ease = value => value * value * (3 - 2 * value);
const mix = (from, to, amount) => from + (to - from) * amount;

function wordCells() {
  const cells = [];
  const center = (WORD.length * 12 - 3) / 2;
  Array.from(WORD).forEach((letter, index) => {
    LETTERS[letter].forEach((line, row) => {
      Array.from(line).forEach((bit, column) => {
        if (bit !== '1') return;
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          cells.push({
            x: index * 12 + column * 2 + dx - center,
            y: (row * 2 + dy - 6.5) * CELL_HEIGHT,
            size: 1, opacity: 1, shade: .60,
          });
        }
      });
    });
  });
  return cells;
}

function endCodeCells() {
  return Array.from({ length: END_CODE_COUNT }, (_, index) => ({
    x: (index - (END_CODE_COUNT - 1) / 2) * 2.35,
    y: 0, size: 1.25, opacity: 1, shade: .60, codeIndex: index,
  }));
}

function fishCells(shape, shapeIndex) {
  const width = 2 * Math.max(...shape.cells.map(cell => Math.abs(cell.x))) + 1;
  const height = 2 * Math.max(...shape.cells.map(cell => Math.abs(cell.y))) + 1;
  const size = Math.min(65 / width, 35 / (height * CELL_HEIGHT));
  const occupied = new Set(shape.cells.map(({ x, y }) => `${x},${y}`));
  const looseCells = [];
  const cells = shape.cells.map((cell, index) => {
    const { x, y } = cell;
    const left = !occupied.has(`${x - 1},${y}`);
    const right = !occupied.has(`${x + 1},${y}`);
    const above = !occupied.has(`${x},${y - 1}`);
    const below = !occupied.has(`${x},${y + 1}`);
    const edge = (left || right || above || below) && cell.glyph !== '*';
    const seed = (index + 1) * 211 + shapeIndex * 197;
    const jitterX = (seed % 19 - 9) * .033;
    const jitterY = (seed % 13 - 6) * .048;

    if (edge && seed % 7 < 2) {
      const outwardX = Number(right) - Number(left);
      const outwardY = Number(below) - Number(above);
      const distance = 1.25 + (seed % 23) * .09;
      const looseX = x + outwardX * distance + jitterY * 3;
      const looseY = y + outwardY * distance + jitterX * 3;
      const clearOfBody = shape.cells.every(other =>
        Math.hypot(looseX - other.x, looseY - other.y) > 1.05);
      if (clearOfBody && Math.abs(looseY * size * CELL_HEIGHT) < 19) {
        looseCells.push({
          x: looseX * size, y: looseY * size * CELL_HEIGHT,
          size: size * (.56 + (seed % 11) * .027), shade: .69,
          opacity: .33 + (seed % 9) * .035, drift: seed % 31,
        });
      }
    }
    const tailward = shape.vertical ? y / (height - 1) : -x / (width - 1);
    const tail = ease(clamp01((tailward - .19) / .31));
    return { ...cell, size, opacity: 1, tail, x: x * size, y: y * size * CELL_HEIGHT };
  });
  return [...cells, ...looseCells];
}

const SHAPES = [
  { id: 'word', label: WORD, cells: wordCells(), switchAfter: TITLE_SWITCH_MS },
  ...HOME_FISH_SHAPES.map((shape, index) => ({ ...shape, cells: fishCells(shape, index) })),
  { id: 'end-code', label: '六个代码字符', cells: endCodeCells(), switchAfter: END_CODE_SWITCH_MS },
];

function squaredDistance(a, b) {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
}

function assignTargets(particles, targets) {
  const unassigned = new Set(particles);
  for (const target of targets) {
    let closest, best = Infinity;
    for (const particle of unassigned) {
      const cost = squaredDistance(particle.from, target) + (1 - particle.from.opacity) * 1400;
      if (cost < best) { closest = particle; best = cost; }
    }
    closest.to = target;
    unassigned.delete(closest);
  }
  // Surplus cells merge into the nearest part of the next shape.
  for (const particle of unassigned) {
    let closest, best = Infinity;
    for (const target of targets) {
      const cost = squaredDistance(particle.from, target);
      if (cost < best) { closest = target; best = cost; }
    }
    particle.to = { ...closest, opacity: 0, codeIndex: undefined };
  }
}

function motionFor(shape, time) {
  if (shape.id === 'word') return { time, word: true };
  if (shape.id === 'end-code') return null;
  const swimTime = time * SWIM_SPEED;
  const glide = swimTime * 1.65;
  const stroke = swimTime * (shape.id === 'puffer' ? 8.1 : 6.4);
  const surge = Math.sin(stroke - .65) * .48;
  const turn = Math.cos(glide) * .045;
  return {
    time, stroke, vertical: shape.vertical, cos: Math.cos(turn), sin: Math.sin(turn),
    dx: Math.sin(glide) * (shape.vertical ? 4.3 : 5.6) + (shape.vertical ? 0 : surge),
    dy: Math.sin(glide + .7) * (shape.vertical ? 2.2 : 1.3) - (shape.vertical ? surge : 0),
  };
}

function samplePose(particle, progress, scatter, motion, codeElapsed) {
  const { from, to, pose } = particle;
  const amount = ease(scatter ? clamp01((progress - .28) / .72) : progress);
  const spread = scatter ? ease(clamp01(progress / .28)) * (1 - amount) : 0;
  const sideRoom = clamp01((49 - Math.abs(from.x)) / 15);
  let x = to.x;
  let y = to.y;
  if (motion?.word) {
    y += .40 * Math.sin(x * .15 + motion.time * 1.4);
  } else if (motion) {
    if (to.drift !== undefined) {
      x += Math.sin(motion.time * 2.3 + to.drift) * .92;
      y += Math.cos(motion.time * 2.0 + to.drift) * .72;
    } else {
      // Keep the body rigid and limit the stroke to the trailing fin.
      const stroke = to.tail * to.size * .82 * Math.sin(motion.stroke - to.tail * 1.4);
      if (motion.vertical) x += stroke;
      else y += stroke * CELL_HEIGHT;
    }
    const turnedX = x * motion.cos - y * motion.sin;
    y = x * motion.sin + y * motion.cos + motion.dy;
    x = turnedX + motion.dx;
  }
  pose.x = mix(from.x, x, amount) + particle.scatterX * spread * sideRoom;
  pose.y = mix(from.y, y, amount) + particle.scatterY * spread;
  pose.size = mix(from.size, to.size, amount);
  pose.shade = mix(from.shade, to.shade, amount);
  const isEndCode = to.codeIndex !== undefined;
  const codeAmount = isEndCode
    ? ease(clamp01((codeElapsed - FISH_MORPH_MS - to.codeIndex * END_CODE_STEP_MS) / END_CODE_FADE_MS))
    : 0;
  pose.codeOpacity = mix(from.codeOpacity ?? 0, to.opacity * codeAmount, amount);
  pose.tileOpacity = mix(from.tileOpacity ?? from.opacity, isEndCode ? 0 : to.opacity, amount);
  pose.opacity = pose.codeOpacity + pose.tileOpacity;
  pose.glyph = amount > .65 ? to.glyph : from.glyph;
  return pose;
}

export function mountHomeMark(button, onEntryReady) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  button.append(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    button.textContent = WORD;
    button.disabled = true;
    onEntryReady?.();
    return () => {};
  }
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const firstShape = SHAPES[0];
  const count = Math.max(...SHAPES.map(shape => shape.cells.length));
  const particles = Array.from({ length: count }, (_, index) => {
    const first = firstShape.cells[index]
      ?? { ...firstShape.cells[index % firstShape.cells.length], opacity: 0 };
    const angle = index * 2.399963;
    return {
      index, from: first, to: first, pose: {},
      scatterX: Math.cos(angle) * (4 + index % 11),
      scatterY: Math.sin(angle) * (3 + index % 9),
    };
  });
  let width = 0, height = 0, unit = 1;
  let shapeIndex = 0, elapsed = 0, nextSwitch = TITLE_SWITCH_MS, lastTick, lastPaint = -Infinity, frame = 0;
  let morphStart = 0, morphDuration = 0, scatter = false;
  let entryReady = false;

  const progressAt = () => !morphDuration || reduceMotion.matches
    ? 1 : clamp01((elapsed - morphStart) / morphDuration);
  const codeElapsedAt = () => reduceMotion.matches ? Infinity : elapsed - morphStart;
  function updateLabel() {
    button.setAttribute('aria-label', `${SHAPES[shapeIndex].label}，切换下一个图案`);
  }
  function paint() {
    const progress = progressAt();
    const codeElapsed = codeElapsedAt();
    const still = reduceMotion.matches;
    const time = still ? 0 : elapsed / 1000;
    const motion = still ? null : motionFor(SHAPES[shapeIndex], time);
    ctx.clearRect(0, 0, width, height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let fontSize = 0;
    for (const particle of particles) {
      const pose = samplePose(particle, progress, scatter, motion, codeElapsed);
      if (pose.opacity < .018) continue;
      const cellWidth = unit * pose.size;
      const cellHeight = cellWidth * CELL_HEIGHT;
      const x = width / 2 + pose.x * unit;
      const y = height / 2 + pose.y * unit;
      if (pose.codeOpacity >= .018) {
        const phase = time * (2.5 + particle.index % 4 * .35) + particle.index * .31;
        const tick = Math.floor(phase);
        const glow = still ? 1 : .52 + .48 * Math.sin(Math.PI * (phase - tick)) ** 2;
        ctx.globalAlpha = pose.codeOpacity;
        ctx.fillStyle = '#343d49';
        ctx.fillRect(x - cellWidth * .5, y - cellHeight * .5, cellWidth, cellHeight);
        const size = Math.max(7, Math.round(cellWidth * 1.24));
        if (size !== fontSize) {
          fontSize = size;
          ctx.font = `600 ${size}px ui-monospace, Menlo, Consolas, monospace`;
        }
        ctx.globalAlpha = pose.codeOpacity * glow;
        ctx.fillStyle = (particle.index + tick) % 7 === 0
          ? ACCENTS[tick % ACCENTS.length] : '#e0e7f2';
        const glyph = END_GLYPHS[(particle.index + tick * 5) % END_GLYPHS.length];
        ctx.fillText(glyph, x, y + cellHeight * .035, cellWidth * .94);
      }
      if (pose.tileOpacity < .018) continue;
      const tick = Math.floor((time * 1000 + particle.index * 29) / 310);
      const scan = .10 * Math.sin(pose.x * .18 - time * 2.2);
      const gray = Math.round(clamp01(.28 + .66 * pose.shade + scan) * 63);
      ctx.globalAlpha = pose.tileOpacity;
      ctx.fillStyle = GRAYS[gray];
      ctx.fillRect(x - cellWidth * .45, y - cellHeight * .45, cellWidth * .90, cellHeight * .90);
      const size = Math.max(3, Math.round(cellWidth * 1.92) / 2);
      if (size !== fontSize) {
        fontSize = size;
        ctx.font = `600 ${size}px ui-monospace, Menlo, Consolas, monospace`;
      }
      const roll = ((particle.index * 37 + tick * 23) % 101);
      ctx.fillStyle = pose.glyph === '*' ? '#ead47b' : roll < 7
        ? ACCENTS[(particle.index + tick) % ACCENTS.length] : roll < 11 ? '#f2f5fb' : '#11151c';
      const glyph = pose.glyph ?? ALPHABET[(particle.index * 7 + tick * 3) % ALPHABET.length];
      ctx.fillText(glyph, x, y + cellHeight * .035, cellWidth * .89);
    }
    ctx.globalAlpha = 1;
    if (!entryReady && SHAPES[shapeIndex].id === 'end-code' && codeElapsed >= END_CODES_READY_MS) {
      entryReady = true;
      onEntryReady?.();
    }
  }
  function advance() {
    const progress = progressAt();
    const codeElapsed = codeElapsedAt();
    const currentShape = SHAPES[shapeIndex];
    if (!entryReady && currentShape.id === 'end-code') {
      if (codeElapsed < END_CODES_READY_MS) return;
      paint();
    }
    const motion = reduceMotion.matches ? null : motionFor(currentShape, elapsed / 1000);
    for (const particle of particles) {
      particle.from = { ...samplePose(particle, progress, scatter, motion, codeElapsed) };
    }
    scatter = shapeIndex === 0;
    shapeIndex = (shapeIndex + 1) % SHAPES.length;
    const shape = SHAPES[shapeIndex];
    assignTargets(particles, shape.cells);
    morphStart = elapsed;
    morphDuration = scatter ? 1200 : shape.id === 'word' ? TITLE_RETURN_MS : FISH_MORPH_MS;
    nextSwitch = elapsed + (shape.switchAfter ?? FISH_SWITCH_MS);
    updateLabel();
    paint();
  }
  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    const dpr = canvasPixelRatio(width, height);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    unit = Math.min(width / 100, height / 47);
    paint();
  }
  function tick(now) {
    elapsed += now - (lastTick ?? now);
    lastTick = now;
    if (elapsed >= nextSwitch) advance();
    if (!reduceMotion.matches && now - lastPaint >= 1000 / 30 - 1) {
      paint();
      lastPaint = now;
    }
    frame = requestAnimationFrame(tick);
  }
  function syncVisibility() {
    cancelAnimationFrame(frame);
    lastTick = undefined;
    if (!document.hidden) frame = requestAnimationFrame(tick);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(button);
  button.addEventListener('click', advance);
  document.addEventListener('visibilitychange', syncVisibility);
  reduceMotion.addEventListener('change', paint);
  updateLabel();
  resize();
  syncVisibility();
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    button.removeEventListener('click', advance);
    document.removeEventListener('visibilitychange', syncVisibility);
    reduceMotion.removeEventListener('change', paint);
  };
}
