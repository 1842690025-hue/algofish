import * as THREE from 'three';
import { REFERENCE_FISH, REFERENCE_WIDTH, ACCENTS } from './fish.js?v=10';
import { sampleClassicShape } from './fish-shape.js';
import { MASK_SPAN } from './fish-swim.js';

const FRAMES = 4;
const CELL = 6;
const COLS = 24;
const ROWS = 32;
const ASPECT = ROWS / COLS;

function fishSprite(lane, frame) {
  const sprite = document.createElement('canvas');
  sprite.width = COLS * CELL;
  sprite.height = ROWS * CELL;
  const ctx = sprite.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '5px ui-monospace, monospace';
  const hit = {};
  const phase = frame * (2 * Math.PI / FRAMES);
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const s = 1 - (col + .5) / COLS;
      const offset = (row + .5 - ROWS / 2) / COLS - Math.sin(phase - s * 4.3) * s * s * .055;
      let glyph, shade;
      if (lane) {
        const spriteRow = Math.floor((offset * MASK_SPAN + .5) * REFERENCE_FISH.length);
        glyph = REFERENCE_FISH[spriteRow]?.[Math.floor(s * REFERENCE_WIDTH)];
        if (!glyph || glyph === ' ') continue;
        shade = glyph === ':' || glyph === '.' ? .38 : .72;
      } else {
        if (!sampleClassicShape(s, offset, 0, -Math.sign(offset), phase, 0, hit)) continue;
        glyph = hit.hitGlyph;
        shade = hit.hitShade;
      }
      const level = 45 + Math.round(126 * shade);
      ctx.fillStyle = `rgb(${level},${level + 5},${level + 14})`;
      ctx.fillRect(col * CELL, row * CELL, CELL - 1, CELL - 1);
      const shimmer = (row * COLS + col + frame * 43) % 53;
      ctx.fillStyle = shimmer < 3 ? ACCENTS[(shimmer + frame) % ACCENTS.length] : '#1b1e27';
      ctx.fillText(glyph, (col + .42) * CELL, (row + .45) * CELL, CELL - 1);
    }
  }
  return sprite;
}

/** A fixed number of cached ASCII sprites represents new swimmers at scale. */
export class PopulationFishLayer {
  constructor({ camera, canvas = null, fishLength = 8 * .038 }) {
    this.camera = camera;
    this.fishLength = fishLength;
    this.canvas = canvas ?? document.createElement('canvas');
    this.ownsCanvas = !canvas;
    this.canvas.className = 'population-fish-layer';
    this.canvas.setAttribute('aria-hidden', 'true');
    Object.assign(this.canvas.style, { position: 'fixed', inset: '0', zIndex: '1', pointerEvents: 'none' });
    if (this.ownsCanvas) {
      const existing = document.querySelector('.ascii-fish-layer') ?? document.getElementById('world');
      if (existing) existing.insertAdjacentElement('afterend', this.canvas);
      else document.body.append(this.canvas);
    }
    this.ctx = this.canvas.getContext('2d', { alpha: true });
    this.point = new THREE.Vector3();
    this.hits = [];
    this.hitCount = 0;
    this.hasPaint = false;
    this.sprites = null;
  }

  resize(width, height, ratio = 1) {
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.hasPaint = false;
    this.hitCount = 0;
  }

  render(schools, time = 0) {
    const { ctx, camera, width, height, ratio } = this;
    if (!ctx || !width || !height) return;
    this.hitCount = 0;
    if (this.hasPaint) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.hasPaint = false;
    }
    if (!schools.length) return;
    const view = camera.matrixWorldInverse;
    const inverse = view.elements;
    const projection = camera.projectionMatrix;
    const focal = projection.elements[5] * height * .5;
    const tick = Math.floor(time * FRAMES * .8);
    ctx.imageSmoothingEnabled = false;
    for (const { motion, origin, lane, opacity = 1, target } of schools) {
      if (opacity < .01) continue;
      const { positions, headings } = motion;
      for (let index = 0; index < positions.length; index++) {
        const p = this.point.copy(positions[index]).add(origin).applyMatrix4(view);
        const depth = -p.z;
        if (depth <= camera.near || depth > camera.far) continue;
        const length = this.fishLength * focal / (camera.isOrthographicCamera ? 1 : depth);
        if (length * ratio < .6) continue;
        p.applyMatrix4(projection);
        const x = (p.x + 1) * width * .5;
        const y = (1 - p.y) * height * .5;
        if (x < -length || x > width + length || y < -length || y > height + length) continue;

        const forwardX = Math.cos(headings[index]), forwardY = Math.sin(headings[index]);
        const axisX = inverse[0] * forwardX + inverse[4] * forwardY;
        const axisY = -(inverse[1] * forwardX + inverse[5] * forwardY);
        const axisLength = Math.hypot(axisX, axisY);
        const cos = axisLength > .0001 ? axisX / axisLength : 1;
        const sin = axisLength > .0001 ? axisY / axisLength : 0;
        if (!this.sprites) this.sprites = [0, 1].map(side => Array.from({ length: FRAMES }, (_, frame) => fishSprite(side, frame)));
        const sprite = this.sprites[lane ? 1 : 0][(tick + index) % FRAMES];
        const drawLength = length * Math.max(.4, axisLength);
        const scale = ratio;
        ctx.globalAlpha = opacity;
        ctx.setTransform(cos * scale, sin * scale, -sin * scale, cos * scale, x * scale, y * scale);
        ctx.drawImage(sprite, -drawLength * .5, -length * ASPECT * .5, drawLength, length * ASPECT);
        this.hasPaint = true;

        if (target) {
          const hit = this.hits[this.hitCount] ?? (this.hits[this.hitCount] = {});
          hit.x = x;
          hit.y = y;
          hit.depth = depth;
          hit.radius = Math.max(3, Math.min(12, length * .48));
          hit.target = target;
          this.hitCount++;
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  pickFish(x, y) {
    let picked = null, bestDepth = Infinity;
    for (let i = 0; i < this.hitCount; i++) {
      const hit = this.hits[i];
      if (hit.depth >= bestDepth || (x - hit.x) ** 2 + (y - hit.y) ** 2 > hit.radius ** 2) continue;
      picked = hit.target;
      bestDepth = hit.depth;
    }
    return picked;
  }

  dispose() {
    this.hitCount = 0;
    this.hits.length = 0;
    this.sprites = null;
    if (this.ownsCanvas) this.canvas.remove();
  }
}
