import * as THREE from 'three';
import { REFERENCE_FISH, REFERENCE_WIDTH, ACCENTS, hash3 } from './fish.js?v=10';
import { classicHalfWidth, sampleClassicShape } from './fish-shape.js';
import { canvasPixelRatio } from './canvas-resolution.js';

const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
const SUBSAMPLES = [0.25, 0.3, 0.75, 0.3, 0.25, 0.72, 0.75, 0.72];
const UINT32_MAX = 4294967295;

function outlinePath(points) {
  const arc = [0];
  for (let i = 1; i < points.length; i++) arc.push(arc[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return { points, arc, length: arc[arc.length - 1] };
}
function bodyArc(side) {
  return outlinePath(Array.from({ length: 49 }, (_, i) => {
    const t = i / 48, a = 1 - t;
    return [a * a * a * -0.28 + 3 * a * a * t * -0.02 + 3 * a * t * t * 0.35 + t * t * t * 0.5,
      side * (a * a * a * 0.035 + 3 * a * a * t * 0.31 + 3 * a * t * t * 0.23)];
  }));
}
// Both body arcs run tail-to-nose so words on the lower edge stay readable.
// These are placement guides only: no strokes or filled geometry are drawn.
const WORD_OUTLINE = [bodyArc(-1), bodyArc(1), outlinePath([
  [-0.28, -0.035], [-0.5, -0.21], [-0.43, 0], [-0.5, 0.21], [-0.28, 0.035],
])];
function outlineSample(path, distance) {
  let lo = 1, hi = path.arc.length - 1;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (path.arc[mid] < distance) lo = mid + 1; else hi = mid; }
  const a = path.points[lo - 1], b = path.points[lo];
  const part = clamp((distance - path.arc[lo - 1]) / (path.arc[lo] - path.arc[lo - 1]), 0, 1);
  return [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part, b[0] - a[0], b[1] - a[1]];
}

/** 3D positioning with the original fixed, screen-aligned ASCII cell grid. */
export class AsciiFishLayer {
  constructor({ camera, fish = [], host = null }) {
    this.camera = camera;
    this.fish = fish;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'ascii-fish-layer';
    this.canvas.setAttribute('aria-hidden', 'true');
    Object.assign(this.canvas.style, { position: 'fixed', inset: '0', zIndex: '1', pointerEvents: 'none', display: 'block' });
    const world = document.getElementById('world');
    if (host) host.append(this.canvas);
    else if (world) world.insertAdjacentElement('afterend', this.canvas);
    else document.body.append(this.canvas);
    this.ctx = this.canvas.getContext('2d', { alpha: true });
    this.width = 0; this.height = 0; this.dpr = 1;
    this.cw = 10; this.ch = 15; this.cols = 0; this.rows = 0;
    this.pool = []; this.order = [];
    this.position = new THREE.Vector3();
    this.viewPosition = new THREE.Vector3();
    this.projectedPosition = new THREE.Vector3();
    this.projectedTail = new THREE.Vector3();
    this.projectedSpinePoint = new THREE.Vector3();
    this.hitGlyph = ' '; this.hitShade = 0; this.hitFlag = 0; this.hitS = 0; this.hitV = 0;
    this.disposed = false;
    this.resize(window.innerWidth, window.innerHeight, canvasPixelRatio(window.innerWidth, window.innerHeight));
  }

  resize(width, height, dpr = 1) {
    this.width = Math.max(1, Number(width) || 1);
    this.height = Math.max(1, Number(height) || 1);
    this.dpr = Math.max(0.5, Number(dpr) || 1);
    this.cw = clamp(Math.round(this.width / 124), 8, 13);
    this.ch = Math.round(this.cw * 1.45);
    this.cols = Math.ceil(this.width / this.cw);
    this.rows = Math.ceil(this.height / this.ch);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.asciiFont = `600 ${Math.round(this.ch * 0.74)}px ui-monospace, Menlo, monospace`;
    this.stanceFont = `600 ${Math.min(this.cw - 1, Math.round(this.ch * 0.74))}px "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`;
    ctx.font = this.asciiFont;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.imageSmoothingEnabled = false;
  }

  rasterMetrics(record) {
    const compact = record.data.compactCells;
    const targetColumns = record.length < 8 ? 6 : record.length < 18 ? 10 : record.length < 40 ? 18 : REFERENCE_WIDTH;
    const cw = compact ? Math.min(this.cw, Math.max(0.3 / this.dpr, record.length / targetColumns)) : this.cw;
    const ch = compact ? cw * 1.45 : this.ch;
    const hasStance = record.data.stanceRows.length > 0;
    const pixels = Math.max(0.05, hasStance ? Math.min(cw * 0.9, ch * 0.74) : ch * 0.74);
    return {
      cw, ch,
      cols: compact ? Math.ceil(this.width / cw) : this.cols,
      rows: compact ? Math.ceil(this.height / ch) : this.rows,
      inset: compact ? Math.min(1, cw * 0.18) : 1,
      baseline: compact ? Math.min(1, ch * 0.07) : 1,
      micro: compact && record.length < 12,
      font: compact ? hasStance
        ? `600 ${pixels}px "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`
        : `600 ${pixels}px ui-monospace, Menlo, monospace`
        : hasStance ? this.stanceFont : this.asciiFont,
    };
  }

  project(time, fishList = this.fish) {
    const camera = this.camera;
    const inverse = camera.matrixWorldInverse.elements;
    const focal = camera.projectionMatrix.elements[5] * this.height * 0.5;
    let count = 0;
    for (const fish of fishList) {
      const data = fish.userData.asciiFish;
      if (!data || data.disposed || data.dissolve >= 0.999 || data.opacity <= 0.001 || !fish.visible) continue;
      let visible = true;
      for (let parent = fish.parent; parent; parent = parent.parent) {
        if (!parent.visible) { visible = false; break; }
      }
      if (!visible) continue;
      this.position.setFromMatrixPosition(fish.matrixWorld);
      this.viewPosition.copy(this.position).applyMatrix4(camera.matrixWorldInverse);
      const depth = -this.viewPosition.z;
      if (depth <= camera.near || depth > camera.far) continue;
      this.projectedPosition.copy(this.position).project(camera);
      const matrix = fish.matrixWorld.elements;
      const scale = Math.hypot(matrix[0], matrix[1], matrix[2]);
      const length = data.length * scale * focal / (camera.isOrthographicCamera ? 1 : depth);
      const outlined = data.renderStyle === 'word-outline';
      const aligned = outlined || data.compactCells;
      const hasSpine = !outlined && data.localSpine?.length >= 6;
      const minimumLength = data.compactCells ? 0.5 / this.dpr : outlined ? 3 : this.cw * 1.4;
      if (!Number.isFinite(length) || length < minimumLength) continue;
      const cx = (this.projectedPosition.x * 0.5 + 0.5) * this.width;
      const cy = (-this.projectedPosition.y * 0.5 + 0.5) * this.height;
      let record = this.pool[count];
      if (!record) record = this.pool[count] = {};
      record.spineCount = 0;
      const axisX = (inverse[0] * matrix[0] + inverse[4] * matrix[1] + inverse[8] * matrix[2]) / scale;
      const axisY = (inverse[1] * matrix[0] + inverse[5] * matrix[1] + inverse[9] * matrix[2]) / scale;
      let outlineLength = length;
      let angle = aligned ? Math.atan2(-axisY, axisX)
        : clamp(Math.atan2(-axisY, Math.max(0.08, Math.abs(axisX))) * 0.3, -0.34, 0.34);
      if (aligned && !hasSpine) {
        // Use the same projected tail as the attached 3D vessel, including
        // foreshortening when the viewer rotates around a swimming fish.
        this.projectedTail.set(-data.length * .5, 0, 0).applyMatrix4(fish.matrixWorld).project(camera);
        const tailX = (this.projectedTail.x * .5 + .5) * this.width;
        const tailY = (-this.projectedTail.y * .5 + .5) * this.height;
        outlineLength = Math.hypot(cx - tailX, cy - tailY) * 2;
        if (!Number.isFinite(outlineLength) || outlineLength < minimumLength) continue;
        angle = Math.atan2(cy - tailY, cx - tailX);
      }
      record.fish = fish; record.data = data; record.cx = cx; record.cy = cy; record.depth = depth;
      record.length = outlineLength; record.spineLength = outlineLength / data.maskSpan;
      record.cos = Math.cos(angle); record.sin = Math.sin(angle); record.headSign = aligned ? 1 : axisX < 0 ? -1 : 1;
      record.time = data.updated ? data.time : time;
      record.dim = 0.7 + 0.3 * clamp(1 - depth / 600, 0.15, 1);
      const bounds = record.bounds || (record.bounds = {});
      if (hasSpine) {
        const nodes = Math.floor(data.localSpine.length / 3);
        if (record.spine?.length !== nodes * 2) {
          record.spine = new Float32Array(nodes * 2);
          record.arc = new Float32Array(nodes);
          record.segmentInvLength2 = new Float32Array(nodes - 1);
        }
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        let total = 0, valid = true;
        for (let node = 0; node < nodes; node++) {
          const projected = this.projectedSpinePoint.fromArray(data.localSpine, node * 3)
            .applyMatrix4(fish.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
          // Do not turn a segment crossing the camera plane into an enormous
          // screen-space bounding box or a non-finite nearest-segment result.
          if (projected.z >= -camera.near || projected.z < -camera.far) { valid = false; break; }
          projected.applyMatrix4(camera.projectionMatrix);
          const x = (projected.x * 0.5 + 0.5) * this.width;
          const y = (-projected.y * 0.5 + 0.5) * this.height;
          if (!Number.isFinite(x) || !Number.isFinite(y)) { valid = false; break; }
          record.spine[node * 2] = x; record.spine[node * 2 + 1] = y;
          if (node) {
            const dx = x - record.spine[(node - 1) * 2], dy = y - record.spine[(node - 1) * 2 + 1];
            const length2 = dx * dx + dy * dy;
            total += Math.sqrt(length2);
            record.segmentInvLength2[node - 1] = length2 > 1e-12 ? 1 / length2 : 0;
          }
          record.arc[node] = total;
          minX = Math.min(minX, x); minY = Math.min(minY, y);
          maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
        }
        if (!valid || total * data.maskSpan < minimumLength) continue;
        record.spineCount = nodes;
        record.spineLength = total;
        record.length = total * data.maskSpan;
        const finReach = total * data.widthScale * (data.silhouette === 'classic' ? 0.38 : 0.55);
        bounds.minX = minX - finReach; bounds.maxX = maxX + finReach;
        bounds.minY = minY - finReach; bounds.maxY = maxY + finReach;
      } else {
        const halfWidth = record.length * 0.5, halfHeight = record.spineLength * data.widthScale * 0.53;
        const reachX = Math.abs(record.cos) * halfWidth + Math.abs(record.sin) * halfHeight;
        const reachY = Math.abs(record.sin) * halfWidth + Math.abs(record.cos) * halfHeight;
        bounds.minX = cx - reachX; bounds.maxX = cx + reachX;
        bounds.minY = cy - reachY; bounds.maxY = cy + reachY;
      }
      if (bounds.maxX + this.cw < 0 || bounds.maxY + this.ch < 0 || bounds.minX - this.cw > this.width || bounds.minY - this.ch > this.height) continue;
      this.order[count] = record;
      count += 1;
    }
    this.order.length = count;
    this.order.sort((a, b) => b.depth - a.depth);
  }

  pickFish(px, py) {
    for (let i = this.order.length - 1; i >= 0; i--) {
      const record = this.order[i];
      if (record.data.opacity < .2 || record.data.dissolve > .1) continue;
      const padding = Math.max(12, this.cw, this.ch), bounds = record.bounds;
      if (px < bounds.minX - padding || px > bounds.maxX + padding || py < bounds.minY - padding || py > bounds.maxY + padding) continue;
      if (record.data.compactCells && record.length < 12) {
        // A small input tolerance makes the true subpixel fish selectable;
        // it does not change their projected or painted dimensions.
        const radius = Math.max(3 / this.dpr, Math.min(6, record.length * 0.7));
        if ((px - record.cx) ** 2 + (py - record.cy) ** 2 <= radius * radius) return record.fish;
      }
      for (const [dx, dy] of [[0, 0], [-5, 0], [5, 0], [0, -5], [0, 5]]) {
        if (this.sample(record, px + dx, py + dy)) return record.fish;
      }
    }
    return null;
  }

  sample(record, px, py) {
    const data = record.data;
    let s, templateS, v, normalX, normalY;
    if (record.spineCount > 1) {
      const spine = record.spine;
      let best = Infinity, bestParameter = 0, bestSign = 1, bestNx = 0, bestNy = 1;
      for (let node = 0; node < record.spineCount - 1; node++) {
        const inverseLength2 = record.segmentInvLength2[node];
        if (!inverseLength2) continue;
        const ax = spine[node * 2], ay = spine[node * 2 + 1];
        const tx = spine[node * 2 + 2] - ax, ty = spine[node * 2 + 3] - ay;
        const part = clamp(((px - ax) * tx + (py - ay) * ty) * inverseLength2, 0, 1);
        const dx = px - (ax + tx * part), dy = py - (ay + ty * part);
        const distance2 = dx * dx + dy * dy;
        if (distance2 < best) {
          best = distance2;
          // Keep the same body parameter as swimPoint() and tailAnchor.
          // Projected arc length controls raster density/width, not anatomy.
          bestParameter = (node + part) / (record.spineCount - 1);
          // Match the reference's signed offset from the head-to-tail spine.
          bestSign = tx * dy - ty * dx >= 0 ? 1 : -1;
          const inverseLength = Math.sqrt(inverseLength2);
          bestNx = -ty * inverseLength * bestSign;
          bestNy = tx * inverseLength * bestSign;
        }
      }
      if (!Number.isFinite(best)) return false;
      s = bestParameter;
      templateS = (s - data.maskStart) / data.maskSpan;
      v = Math.sqrt(best) * bestSign / data.widthScale;
      normalX = bestNx; normalY = bestNy;
    } else {
      const dx = px - record.cx, dy = py - record.cy;
      const along = (dx * record.cos + dy * record.sin) * record.headSign;
      const acrossScreen = -dx * record.sin + dy * record.cos;
      templateS = 0.5 - along / record.length;
      s = data.maskStart + templateS * data.maskSpan;
      const bend = Math.sin(record.time * 1.8 - s * 4.2 + data.seed * 0.17) * record.length * 0.02 * s * s;
      v = (bend - acrossScreen) / data.widthScale;
      const sign = v > 0 ? -1 : 1;
      normalX = -record.sin * sign; normalY = record.cos * sign;
    }
    if (data.silhouette === 'classic') {
      this.hitS = s; this.hitV = v;
      return sampleClassicShape(s, v / record.spineLength, normalX, normalY, data.phase, data.swimTurn, this);
    }
    if (templateS < 0 || templateS >= 1) return false;
    const col = Math.floor(templateS * REFERENCE_WIDTH);
    const row = Math.floor((v / record.spineLength + 0.5) * REFERENCE_FISH.length);
    const glyph = REFERENCE_FISH[row]?.[col] ?? ' ';
    if (glyph === ' ') return false;
    const a = Math.abs(v), w = classicHalfWidth(s) * record.spineLength;
    const across = clamp(a / (w || 1), 0, 1);
    const facing = (normalX * -0.6 + normalY * -0.8) * across;
    this.hitGlyph = glyph; this.hitS = s; this.hitV = v;
    this.hitShade = clamp(0.58 - across * across * 0.42 + facing * 0.26, 0, 1);
    this.hitFlag = a > w ? 3 : 1;
    if (s > 0.33 && s < 0.47 && across < 0.3) { this.hitFlag = 4; this.hitShade = 1; }
    return true;
  }

  draw(record) {
    if (record.data.renderStyle === 'word-outline') { this.drawWordOutline(record); return; }
    const { ctx } = this;
    const data = record.data;
    const { cw, ch, cols, rows, inset, baseline, micro, font } = this.rasterMetrics(record);
    const bounds = record.bounds;
    const c0 = Math.max(0, Math.floor((bounds.minX - cw) / cw));
    const c1 = Math.min(cols - 1, Math.ceil((bounds.maxX + cw) / cw));
    const r0 = Math.max(0, Math.floor((bounds.minY - ch) / ch));
    const r1 = Math.min(rows - 1, Math.ceil((bounds.maxY + ch) / ch));
    const [tr, tg, tb] = data.tint;
    const time = record.time;
    const hasStance = data.stanceRows.length > 0;
    const classic = data.silhouette === 'classic';
    const sampleCount = micro && !classic ? 1 : 1 + SUBSAMPLES.length / 2;
    ctx.font = font;
    // Read left to right on screen even when the fish turns around. The mask,
    // cell grid, shading, dissolve, and staggered colour flashes stay original.
    const firstRow = Math.floor((bounds.minY - ch) / ch);
    for (let row = r0; row <= r1; row += 1) {
      const wordRow = hasStance ? data.stanceRows[(row - firstRow + data.seed) % data.stanceRows.length] : null;
      let wordColumn = 0;
      for (let col = c0; col <= c1; col += 1) {
        const x = col * cw, y = row * ch;
        let hits = 0, glyph, s, v, shade, flag;
        for (let i = 0; i < sampleCount; i++) {
          const u = i === 0 ? 0.5 : SUBSAMPLES[2 * (i - 1)];
          const w = i === 0 ? 0.5 : SUBSAMPLES[2 * (i - 1) + 1];
          if (!this.sample(record, x + u * cw, y + w * ch)) {
            // The thinner silhouette can cross a cell without touching its center.
            if (i === 0 && !classic) break;
            continue;
          }
          if (hits++ === 0) {
            glyph = this.hitGlyph; s = this.hitS; v = this.hitV;
            shade = this.hitShade; flag = this.hitFlag;
          }
          if (micro) break;
        }
        if (!hits) continue;
        if (wordRow) glyph = wordRow[wordColumn++ % wordRow.length];
        const coverage = micro ? 1 : hits / 5;
        if (coverage < 0.6) { flag = 2; shade = coverage; }
        else shade = clamp(shade + (micro ? 0 : (hash3(col, row, Math.floor(time * 6)) - 0.5) * 0.06), 0, 1);
        const key = (hash3(Math.round(s * 52), Math.round(v / (cw * 0.9)), data.seed) * UINT32_MAX) >>> 0;
        const tick = Math.floor(time * 2.4 + (key % 997) / 97), roll = hash3(key, tick, 7);
        let tileX = x, tileY = y, opacity = data.opacity;
        if (data.dissolve > 0) {
          const stagger = hash3(key, 31, data.seed) * 0.14;
          const amount = clamp((data.dissolve - stagger) / (1 - stagger), 0, 1);
          const spread = amount * amount * (3 - 2 * amount);
          const angle = hash3(key, 47, data.seed) * Math.PI * 2;
          const travel = (24 + hash3(key, 71, data.seed) * 75 + Math.min(record.length * 0.2, 130)) * spread;
          tileX += Math.cos(angle) * travel;
          tileY += Math.sin(angle) * travel - spread * 12;
          opacity *= Math.pow(1 - amount, 0.85);
        }
        if (opacity <= 0.003) continue;
        ctx.globalAlpha = opacity;
        if (flag === 2) {
          const g = (70 + shade * 80) * record.dim;
          ctx.fillStyle = roll < 0.07 ? ACCENTS[key % ACCENTS.length]
            : `rgb(${Math.round(g * tr)},${Math.round(g * tg)},${Math.min(255, Math.round(g * tb + 6))})`;
          if (hasStance) ctx.fillText(glyph, tileX + cw * 0.5, tileY + ch * 0.5 + baseline, cw - inset);
          else ctx.fillText(glyph, tileX + cw * 0.5, tileY + ch * 0.5 + baseline);
          continue;
        }
        let level = flag === 5 ? 12 : flag === 4 ? 226 : flag === 3 ? 40 + shade * 120 : 46 + shade * 160;
        level *= record.dim;
        ctx.fillStyle = `rgb(${Math.min(255, Math.round(level * tr))},${Math.min(255, Math.round(level * tg))},${Math.min(255, Math.round(level * tb + 4))})`;
        ctx.fillRect(tileX + inset, tileY + inset, cw - inset, ch - inset);
        const ink = data.readableWords && level < 128 ? '#e1e7ed' : shade > 0.55 ? '#0e0f13' : '#1b1d24';
        ctx.fillStyle = flag === 5 ? '#9aa0ad' : roll < 0.09 ? ACCENTS[key % ACCENTS.length] : roll < 0.13 ? '#ffffff' : ink;
        if (hasStance) ctx.fillText(glyph, tileX + cw * 0.5, tileY + ch * 0.5 + baseline, cw - inset);
        else ctx.fillText(glyph, tileX + cw * 0.5, tileY + ch * 0.5 + baseline);
      }
    }
  }

  drawWordOutline(record) {
    const { ctx } = this, data = record.data;
    const words = data.stanceWords.length ? data.stanceWords : ['观点'];
    const fontSize = clamp(record.length * 0.035, 0.36, 22);
    const spacing = fontSize * 1.04;
    const reverse = record.cos < 0;
    ctx.font = `500 ${fontSize}px "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`;
    ctx.fillStyle = '#f3f5f7';
    let serial = 0;
    WORD_OUTLINE.forEach((path, pathIndex) => {
      const pixelLength = path.length * record.length;
      let cursor = spacing * 0.55, wordIndex = pathIndex * 3;
      while (cursor < pixelLength - spacing * 0.45 && serial < 360) {
        const characters = Array.from(words[wordIndex++ % words.length]);
        // Never chop a term in half at the end of a contour segment.
        if (cursor + (characters.length - 0.5) * spacing > pixelLength) break;
        for (const glyph of characters) {
          const fraction = cursor / pixelLength;
          const [x, y, tx, ty] = outlineSample(path, (reverse ? 1 - fraction : fraction) * path.length);
          const bend = Math.sin(record.time * 3.6 - (x + 0.5) * 5 + data.seed * 0.31) * 0.03 * Math.pow(0.5 - x, 2);
          const dy = y + bend;
          let px = record.cx + (x * record.cos - dy * record.sin) * record.length;
          let py = record.cy + (x * record.sin + dy * record.cos) * record.length;
          const direction = reverse ? -1 : 1;
          let angle = Math.atan2((tx * record.sin + ty * record.cos) * direction, (tx * record.cos - ty * record.sin) * direction);
          if (angle > Math.PI / 2) angle -= Math.PI;
          else if (angle < -Math.PI / 2) angle += Math.PI;
          let opacity = data.opacity * record.dim;
          if (data.dissolve > 0) {
            const stagger = hash3(serial, 31, data.seed) * 0.14;
            const amount = clamp((data.dissolve - stagger) / (1 - stagger), 0, 1);
            const spread = amount * amount * (3 - 2 * amount);
            const scatter = hash3(serial, 47, data.seed) * Math.PI * 2;
            const travel = (14 + hash3(serial, 71, data.seed) * 45) * spread;
            px += Math.cos(scatter) * travel; py += Math.sin(scatter) * travel;
            opacity *= Math.pow(1 - amount, 0.85);
          }
          if (opacity > 0.003) {
            ctx.save(); ctx.translate(px, py); ctx.rotate(angle);
            ctx.globalAlpha = opacity;
            ctx.fillText(glyph, 0, 0, fontSize);
            ctx.restore();
          }
          cursor += spacing; serial++;
        }
        cursor += spacing * 0.45;
      }
    });
  }

  /**
   * Capture only this fish, using the very same draw() call as the live layer.
   * Source rectangles use CSS pixels; snapshot dimensions use physical pixels.
   * Update scene/camera world matrices before calling this method.
   */
  captureFish(fish, time = 0) {
    const sourceWidth = this.width, sourceHeight = this.height, dpr = this.dpr;
    const snapshot = document.createElement('canvas');
    snapshot.width = Math.round(sourceWidth * dpr);
    snapshot.height = Math.round(sourceHeight * dpr);
    const sources = [];
    const result = { snapshot, sources, sourceWidth, sourceHeight, dpr };
    const data = fish?.userData?.asciiFish;
    const captureContext = snapshot.getContext('2d', { alpha: true });
    if (this.disposed || !data || !captureContext) return result;

    this.project(Number(time) || 0, [fish]);
    const record = this.order[0];
    if (!record) return result;

    const { cw, ch, baseline } = this.rasterMetrics(record);
    const outlined = data.renderStyle === 'word-outline';
    const outlineFontSize = outlined ? clamp(record.length * 0.035, 0.36, 22) : 0;

    function addSource(left, top, width, height) {
      const x0 = Math.max(0, left), y0 = Math.max(0, top);
      const x1 = Math.min(sourceWidth, left + width), y1 = Math.min(sourceHeight, top + height);
      if (x1 <= x0 || y1 <= y0) return;
      sources.push({ x: (x0 + x1) * 0.5, y: (y0 + y1) * 0.5, w: x1 - x0, h: y1 - y0 });
    }

    captureContext.setTransform(dpr, 0, 0, dpr, 0, 0);
    captureContext.font = this.asciiFont;
    captureContext.textAlign = 'center';
    captureContext.textBaseline = 'middle';
    captureContext.imageSmoothingEnabled = false;
    captureContext.globalAlpha = 1;

    // Observe actual glyph draws instead of duplicating the sample()/coverage/
    // dissolve rules. Each grid cell emits exactly one fillText(), including
    // edge cells without a filled rectangle. The proxy forwards native calls
    // with the real context as `this`, and changes no fish data or live canvas.
    const captureProxy = new Proxy(captureContext, {
      get(target, property) {
        if (property === 'fillText') return (...args) => {
          target.fillText(...args);
          const [, x, y] = args;
          if (!outlined) {
            addSource(x - cw * 0.5, y - ch * 0.5 - baseline, cw, ch);
          } else {
            // Also tolerate the alternative outline renderer: retain each
            // rotated glyph's square footprint in screen coordinates.
            const transform = target.getTransform();
            const px = (transform.a * x + transform.c * y + transform.e) / dpr;
            const py = (transform.b * x + transform.d * y + transform.f) / dpr;
            const width = (Math.abs(transform.a) + Math.abs(transform.c)) * outlineFontSize / dpr;
            const height = (Math.abs(transform.b) + Math.abs(transform.d)) * outlineFontSize / dpr;
            addSource(px - width * 0.5, py - height * 0.5, width, height);
          }
        };
        const value = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
      set(target, property, value) { return Reflect.set(target, property, value, target); },
    });

    const previousContext = this.ctx;
    const previousHit = [this.hitGlyph, this.hitShade, this.hitFlag, this.hitS, this.hitV];
    try {
      this.ctx = captureProxy;
      this.draw(record);
    } finally {
      this.ctx = previousContext;
      [this.hitGlyph, this.hitShade, this.hitFlag, this.hitS, this.hitV] = previousHit;
    }
    return result;
  }

  render(time = 0) {
    if (this.disposed || !this.width || !this.height) return;
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.project(Number(time) || 0);
    for (const record of this.order) this.draw(record);
    ctx.globalAlpha = 1;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.remove(); this.order.length = 0; this.pool.length = 0;
  }
}

export default AsciiFishLayer;
