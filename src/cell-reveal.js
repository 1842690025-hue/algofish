import { createPersonCells, cellMaterial, noise, PERSON_CELL_WIDTH, PERSON_CELL_HEIGHT } from './person-pattern.js';
import { canvasPixelRatio } from './canvas-resolution.js';

export const REVEAL_DURATION = .78;
const SETTLED_FRAME_INTERVAL = 1 / 20;
const PORTRAIT_DURATION = .22;
const PORTRAIT_SIZE = 40;
const PORTRAIT_MAX_DPR = 1.25;
const CELL_GLYPHS = ':;t%SX8#@';
const CELL_COLORS = ['#e0892c', '#e03a32', '#b44ae0', '#33c8cc', '#3cb54a', '#3150e8', '#d9c14a', '#ffffff', '#15171d'];
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const ease = value => { const t = clamp(value, 0, 1); return t * t * (3 - 2 * t); };
const FONT = 'ui-monospace, Menlo, monospace';
const materialCells = createPersonCells();

function portraitDimensions(portrait) {
  if (!portrait) return null;
  // A failed image can report complete=true while still having no pixels.
  if (typeof portrait.naturalWidth === 'number') {
    return portrait.complete && portrait.naturalWidth > 0 && portrait.naturalHeight > 0
      ? { width: portrait.naturalWidth, height: portrait.naturalHeight } : null;
  }
  // Keep the earlier canvas portraits (and ImageBitmaps) usable as well.
  return portrait.width > 0 && portrait.height > 0 ? { width: portrait.width, height: portrait.height } : null;
}

/** Real fish tiles travel into a loose, clickable cloud; no human is drawn. */
export class CellReveal {
  constructor({ onRevealStart = () => {}, onReveal = () => {}, onAvatar = () => {}, portraitForCell = () => null, canRevealCell = () => true } = {}) {
    this.onRevealStart = onRevealStart;
    this.onReveal = onReveal;
    this.onAvatar = onAvatar;
    this.portraitForCell = portraitForCell;
    this.canRevealCell = canRevealCell;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'cell-reveal-layer';
    this.canvas.setAttribute('aria-label', '可逐块打开头像的字符方块');
    Object.assign(this.canvas.style, {
      position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: '2',
      display: 'none', pointerEvents: 'none', touchAction: 'none',
    });
    document.body.append(this.canvas);
    this.ctx = this.canvas.getContext('2d', { alpha: true });
    // Portraits stay above the animated cells without being repainted for each
    // shimmer frame. Input still goes through the original canvas.
    this.portraitCanvas = document.createElement('canvas');
    this.portraitCanvas.className = 'cell-reveal-portraits';
    this.portraitCanvas.setAttribute('aria-hidden', 'true');
    Object.assign(this.portraitCanvas.style, {
      position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: '2',
      display: 'none', pointerEvents: 'none',
    });
    document.body.append(this.portraitCanvas);
    this.portraitCtx = this.portraitCanvas.getContext('2d', { alpha: true });
    this.particles = [];
    this.revealed = new Map();
    this.pendingPortraits = new Set();
    this.hits = [];
    this.portraitHits = [];
    this.portraitsDirty = false;
    this.portraitGeneration = 0;
    this.glyphAtlas = null;
    this._elapsed = 0; this._clock = 0; this.active = false; this.disposed = false;
    this.hoverKey = null; this.pressed = null;
    this.listeners = [];
    const listen = (type, handler) => {
      this.canvas.addEventListener(type, handler);
      this.listeners.push([type, handler]);
    };
    listen('pointerdown', event => {
      event.stopPropagation(); event.preventDefault();
      if (event.button !== 0 || !this.ready) return;
      const hit = this.hitAt(event.clientX, event.clientY);
      this.pressed = hit ? { key: hit.key, x: event.clientX, y: event.clientY } : null;
      this.canvas.setPointerCapture?.(event.pointerId);
    });
    listen('pointerup', event => {
      event.stopPropagation(); event.preventDefault();
      const pressed = this.pressed; this.pressed = null;
      if (this.canvas.hasPointerCapture?.(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
      if (!this.ready || !pressed || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 7) return;
      const hit = this.hitAt(event.clientX, event.clientY);
      if (hit?.key !== pressed.key) return;
      const previous = this.revealed.get(hit.key);
      if (previous) {
        if (previous.loaded && portraitDimensions(previous.portrait)) this.onAvatar(hit.key, event);
        else if (this.activatePortrait(hit.key, previous)) this.draw();
      } else {
        this.revealPortrait(hit.key, event);
      }
    });
    listen('pointermove', event => {
      event.stopPropagation();
      this.setHoverKey(this.ready ? this.hitAt(event.clientX, event.clientY)?.key ?? null : null);
      this.canvas.style.cursor = this.hoverKey === null ? 'default' : 'pointer';
    });
    listen('pointerleave', () => { this.setHoverKey(null); this.canvas.style.cursor = 'default'; });
    listen('pointercancel', event => { event.stopPropagation(); this.pressed = null; });
    listen('click', event => { event.stopPropagation(); event.preventDefault(); });
    listen('dblclick', event => { event.stopPropagation(); event.preventDefault(); });
    listen('contextmenu', event => { event.stopPropagation(); event.preventDefault(); });
    this.resize(window.innerWidth, window.innerHeight, canvasPixelRatio(window.innerWidth, window.innerHeight));
  }

  get elapsed() { return this._elapsed; }
  get ready() { return this.active && this._elapsed >= REVEAL_DURATION; }
  get transitioning() {
    if (!this.active || this.disposed || this.reducedMotion) return false;
    if (!this.ready) return true;
    for (const entry of this.revealed.values()) {
      if (entry.loaded && entry.age < PORTRAIT_DURATION) return true;
    }
    return false;
  }

  revealPortrait(key, event) {
    if (this.pendingPortraits.has(key)) return;
    const generation = this.portraitGeneration;
    const show = portrait => {
      if (!portrait || this.disposed || generation !== this.portraitGeneration) return;
      const entry = { portrait, age: 0, loaded: false, notified: false };
      this.revealed.set(key, entry);
      this.onRevealStart(event);
      if (this.activatePortrait(key, entry)) this.draw();
    };
    const portrait = this.portraitForCell(key);
    if (typeof portrait?.then !== 'function') {
      show(portrait);
      return;
    }
    this.pendingPortraits.add(key);
    void portrait.then(show, () => {}).finally(() => {
      if (generation === this.portraitGeneration) this.pendingPortraits.delete(key);
    });
  }

  setHoverKey(key) {
    if (key === this.hoverKey) return;
    const redraw = this.revealed.get(this.hoverKey)?.loaded || this.revealed.get(key)?.loaded;
    this.hoverKey = key;
    if (redraw) this.drawPortraits();
  }

  activatePortrait(key, entry) {
    if (entry.loaded || !portraitDimensions(entry.portrait)) return false;
    entry.loaded = true; entry.age = 0;
    this.portraitsDirty = true;
    if (!entry.notified) { entry.notified = true; this.onReveal(key); }
    return true;
  }

  start({ snapshot, sources = [], sourceWidth, sourceHeight, dpr = 1, seed = 0, reducedMotion = false } = {}) {
    if (this.disposed) return;
    this.snapshot = snapshot;
    this.sourceWidth = Math.max(1, Number(sourceWidth) || this.width);
    this.sourceHeight = Math.max(1, Number(sourceHeight) || this.height);
    this.sourceDpr = Math.max(0.5, Number(dpr) || 1);
    this.seed = Number(seed) || 0;
    this.reducedMotion = !!reducedMotion;
    const ordered = sources.map(source => ({ ...source })).sort((a, b) => a.y - b.y || a.x - b.x);
    this.maxSourceCellHeight = ordered.reduce((height, source) => Math.max(height, source.h), 0);
    this.clearGlyphAtlas();
    const count = Math.max(ordered.length, materialCells.length);
    const fallback = { x: this.sourceWidth / 2, y: this.sourceHeight / 2, w: 1, h: 1 };
    const fishBounds = ordered.reduce((bounds, source) => ({
      left: Math.min(bounds.left, source.x - source.w / 2), right: Math.max(bounds.right, source.x + source.w / 2),
      top: Math.min(bounds.top, source.y - source.h / 2), bottom: Math.max(bounds.bottom, source.y + source.h / 2),
    }), { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity });
    const sourceCenterX = ordered.length ? (fishBounds.left + fishBounds.right) / 2 : fallback.x;
    const sourceCenterY = ordered.length ? (fishBounds.top + fishBounds.bottom) / 2 : fallback.y;
    const sourceSpanX = ordered.length ? Math.max(1, fishBounds.right - fishBounds.left) : 1;
    const sourceSpanY = ordered.length ? Math.max(1, fishBounds.bottom - fishBounds.top) : 1;
    this.particles = Array.from({ length: count }, (_, i) => {
      const source = ordered[Math.min(ordered.length - 1, Math.floor(i * ordered.length / count))] ?? fallback;
      const x = (source.x - sourceCenterX) / sourceSpanX;
      const y = (source.y - sourceCenterY) / sourceSpanY;
      // Neighbouring pieces of the actual fish pull away together. The body
      // stays denser while fins, head and tail leave uneven, branching edges.
      let driftX, driftY;
      if (x < -0.22) { driftX = -0.1; driftY = y < 0 ? -0.075 : 0.12; }
      else if (y < -0.19) { driftX = x < 0 ? -0.045 : 0.07; driftY = -0.15; }
      else if (y > 0.19) { driftX = x < 0 ? -0.065 : 0.09; driftY = 0.145; }
      else if (x > 0.22) { driftX = 0.1; driftY = -0.025; }
      else if (y + x * 0.28 < 0) { driftX = 0.035; driftY = -0.055; }
      else { driftX = -0.025; driftY = 0.055; }
      const looseness = 0.08 + Math.abs(y) * 0.13 + (x < -0.22 ? 0.035 : 0);
      return {
        key: i,
        source,
        material: materialCells[Math.min(materialCells.length - 1, Math.floor(i * materialCells.length / count))],
        delay: noise(i + 16) * 0.156,
        x: x * 0.64 + driftX + (noise(i * 3 + this.seed + 81) - 0.5) * looseness,
        y: y * 0.72 + driftY + (noise(i * 5 + this.seed + 173) - 0.5) * looseness * 1.3,
        size: 1.02 + noise(i + this.seed + 317) * 0.8,
      };
    });
    // Fit the extents only, preserving the fish-derived gaps and torn edges.
    // There is no radial distribution or common circular boundary.
    const cloudBounds = this.particles.reduce((bounds, particle) => ({
      left: Math.min(bounds.left, particle.x), right: Math.max(bounds.right, particle.x),
      top: Math.min(bounds.top, particle.y), bottom: Math.max(bounds.bottom, particle.y),
    }), { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity });
    const cloudCenterX = (cloudBounds.left + cloudBounds.right) / 2;
    const cloudCenterY = (cloudBounds.top + cloudBounds.bottom) / 2;
    const cloudWidth = Math.max(0.001, cloudBounds.right - cloudBounds.left);
    const cloudHeight = Math.max(0.001, cloudBounds.bottom - cloudBounds.top);
    for (const particle of this.particles) {
      particle.x = (particle.x - cloudCenterX) / cloudWidth * 0.84;
      particle.y = (particle.y - cloudCenterY) / cloudHeight * 1.05;
    }
    this.clearPortraits(); this.hits = [];
    this.settledBoxes = null;
    this.hoverKey = null; this.pressed = null;
    this._clock = 0; this._elapsed = this.reducedMotion ? REVEAL_DURATION : 0;
    this.active = true;
    this.canvas.style.display = 'block'; this.canvas.style.pointerEvents = 'auto';
    this.portraitCanvas.style.display = 'block';
    this.draw();
  }

  update(delta = 0) {
    if (!this.active || this.disposed) return;
    const dt = Math.max(0, Number(delta) || 0);
    this._clock += dt;
    const wasReady = this.ready;
    this._elapsed = this.reducedMotion ? REVEAL_DURATION : Math.min(REVEAL_DURATION, this._elapsed + dt);
    let portraitLoaded = false;
    for (const [key, entry] of this.revealed) {
      if (entry.loaded) {
        if (!this.reducedMotion && entry.age < PORTRAIT_DURATION) this.portraitsDirty = true;
        entry.age += dt;
      }
      else {
        this.activatePortrait(key, entry);
        if (entry.loaded) portraitLoaded = true;
      }
    }
    if (!wasReady || portraitLoaded || (!this.reducedMotion && this._clock - this.lastPaint >= SETTLED_FRAME_INTERVAL)) {
      this.draw({ portraits: this.portraitsDirty });
    }
  }

  resize(width, height, dpr = 1) {
    if (this.disposed) return;
    this.width = Math.max(1, Number(width) || 1);
    this.height = Math.max(1, Number(height) || 1);
    this.dpr = Math.max(0.5, Number(dpr) || 1);
    this.portraitDpr = Math.min(this.dpr, PORTRAIT_MAX_DPR);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.portraitCanvas.width = Math.round(this.width * this.portraitDpr);
    this.portraitCanvas.height = Math.round(this.height * this.portraitDpr);
    this.clearGlyphAtlas();
    this.settledBoxes = null;
    if (this.active) this.draw();
  }

  position(particle) {
    const scale = Math.min(this.width, this.height) * 0.66;
    // Keep each particle's stagger and travel proportional to the total duration.
    const progress = this._elapsed / REVEAL_DURATION;
    const travel = ease((progress - 0.024 - particle.delay) / 0.82);
    const source = particle.source;
    const sx = source.x / this.sourceWidth * this.width;
    const sy = source.y / this.sourceHeight * this.height;
    const tx = this.width / 2 + particle.x * scale;
    const ty = this.height / 2 + particle.y * scale;
    const turn = Math.sin(travel * Math.PI) * (noise(particle.key + 29) - 0.5) * scale * 0.12;
    return {
      x: sx + (tx - sx) * travel + turn,
      y: sy + (ty - sy) * travel - Math.sin(travel * Math.PI) * scale * 0.025,
      w: source.w * this.width / this.sourceWidth * (1 - travel) + PERSON_CELL_WIDTH * scale * particle.size * travel,
      h: source.h * this.height / this.sourceHeight * (1 - travel) + PERSON_CELL_HEIGHT * scale * particle.size * travel,
      travel,
    };
  }

  drawCell(particle, box) {
    const ctx = this.ctx;
    const material = cellMaterial(particle.material, this._clock);
    const gap = Math.max(0.5, box.w * 0.075);
    ctx.fillStyle = material.background;
    ctx.fillRect(box.x - box.w / 2 + gap / 2, box.y - box.h / 2 + gap / 2, Math.max(0.1, box.w - gap), Math.max(0.1, box.h - gap));
    const atlas = this.glyphAtlas ?? this.createGlyphAtlas();
    const glyph = CELL_GLYPHS.indexOf(material.glyph), color = CELL_COLORS.indexOf(material.color);
    // Rasterize the 81 glyph/ink combinations once instead of asking the font
    // renderer to shape and rasterize every moving cell on every frame.
    const size = atlas.cellSize * box.h * .74 / atlas.fontSize;
    ctx.drawImage(atlas.canvas, glyph * atlas.cellSize, color * atlas.cellSize, atlas.cellSize, atlas.cellSize,
      box.x - size / 2, box.y + box.h * .045 - size / 2, size, size);
  }

  createGlyphAtlas() {
    const sourceHeight = (this.maxSourceCellHeight || 0) * this.height / (this.sourceHeight || this.height);
    const settledHeight = Math.min(this.width, this.height) * .66 * PERSON_CELL_HEIGHT * 1.82;
    const fontSize = Math.ceil(Math.max(64, Math.max(sourceHeight, settledHeight) * .74 * this.dpr));
    const cellSize = Math.ceil(fontSize * 1.5);
    const canvas = document.createElement('canvas');
    canvas.width = CELL_GLYPHS.length * cellSize;
    canvas.height = CELL_COLORS.length * cellSize;
    const ctx = canvas.getContext('2d', { alpha: true });
    ctx.font = `600 ${fontSize}px ${FONT}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    CELL_COLORS.forEach((color, row) => {
      ctx.fillStyle = color;
      for (let column = 0; column < CELL_GLYPHS.length; column++) {
        ctx.fillText(CELL_GLYPHS[column], (column + .5) * cellSize, (row + .5) * cellSize);
      }
    });
    return this.glyphAtlas = { canvas, fontSize, cellSize };
  }

  clearGlyphAtlas() {
    if (this.glyphAtlas) this.glyphAtlas.canvas.width = this.glyphAtlas.canvas.height = 0;
    this.glyphAtlas = null;
  }

  hitBox(key, { x, y, w, h }) {
    return { key, x: x - w / 2, y: y - h / 2, w, h };
  }

  settledPosition(particle, scale) {
    const box = {
      x: this.width / 2 + particle.x * scale, y: this.height / 2 + particle.y * scale,
      w: PERSON_CELL_WIDTH * scale * particle.size, h: PERSON_CELL_HEIGHT * scale * particle.size,
    };
    return { ...box, hit: this.hitBox(particle.key, box) };
  }

  draw({ portraits = true } = {}) {
    if (!this.active || this.disposed) return;
    const ctx = this.ctx;
    const ready = this.ready;
    if (ready && !this.settledBoxes) {
      const scale = Math.min(this.width, this.height) * 0.66;
      this.settledBoxes = this.particles.map(particle => this.settledPosition(particle, scale));
      this.snapshot = null;
    }
    this.lastPaint = this._clock;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    this.hits.length = 0;
    for (const particle of this.particles) {
      if (this.revealed.get(particle.key)?.loaded) continue;
      if (ready) {
        const box = this.settledBoxes[particle.key];
        this.drawCell(particle, box);
        this.hits.push(box.hit);
        continue;
      }
      const box = this.position(particle);
      const material = ease((box.travel - 0.1) / 0.78);
      if (material < 1 && this.snapshot) {
        const source = particle.source;
        ctx.globalAlpha = 1 - material;
        ctx.drawImage(this.snapshot, (source.x - source.w / 2) * this.sourceDpr, (source.y - source.h / 2) * this.sourceDpr,
          source.w * this.sourceDpr, source.h * this.sourceDpr, box.x - box.w / 2, box.y - box.h / 2, box.w, box.h);
      }
      if (material > 0) { ctx.globalAlpha = material; this.drawCell(particle, box); }
    }
    ctx.globalAlpha = 1;
    if (portraits) this.drawPortraits();
  }

  cachedPortrait(entry, dimensions) {
    if (entry.cache) return entry.cache;
    const canvas = document.createElement('canvas');
    // All expansion frames use this small preview. The original remains
    // available to the comment view and is sampled only once for this reveal.
    canvas.width = canvas.height = Math.ceil(PORTRAIT_SIZE * PORTRAIT_MAX_DPR);
    const ctx = canvas.getContext('2d', { alpha: true });
    const crop = Math.min(dimensions.width, dimensions.height);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(entry.portrait, (dimensions.width - crop) / 2, (dimensions.height - crop) / 2,
      crop, crop, 0, 0, canvas.width, canvas.height);
    entry.cache = canvas;
    return canvas;
  }

  drawPortraits() {
    if (!this.active || this.disposed) return;
    const ctx = this.portraitCtx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.portraitCanvas.width, this.portraitCanvas.height);
    ctx.setTransform(this.portraitDpr, 0, 0, this.portraitDpr, 0, 0);
    this.portraitHits.length = 0;
    this.portraitsDirty = false;
    if (!this.ready || !this.settledBoxes) return;
    // The separate layer preserves the original last-painted / first-hit order.
    for (const [key, entry] of this.revealed) {
      const dimensions = entry.loaded ? portraitDimensions(entry.portrait) : null;
      if (!dimensions) continue;
      const box = this.settledBoxes[key];
      const expansion = this.reducedMotion ? 1 : ease(entry.age / PORTRAIT_DURATION);
      const size = Math.max(box.w, box.h) + (PORTRAIT_SIZE - Math.max(box.w, box.h)) * expansion;
      const avatar = { x: box.x, y: box.y, w: size, h: size };
      ctx.globalAlpha = 1;
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low';
      ctx.drawImage(this.cachedPortrait(entry, dimensions), avatar.x - size / 2, avatar.y - size / 2, size, size);
      if (this.hoverKey === key) {
        ctx.strokeStyle = '#f5f5f5'; ctx.lineWidth = 0.75;
        ctx.strokeRect(avatar.x - size / 2 - 1, avatar.y - size / 2 - 1, size + 2, size + 2);
      }
      this.portraitHits.push(this.hitBox(key, avatar));
    }
    ctx.globalAlpha = 1;
  }

  hitAt(x, y) {
    for (const hits of [this.portraitHits, this.hits]) {
      for (let i = hits.length - 1; i >= 0; i--) {
        const hit = hits[i];
        if (x >= hit.x && x <= hit.x + hit.w && y >= hit.y && y <= hit.y + hit.h
          && this.canRevealCell(hit.key)) return hit;
      }
    }
    return null;
  }

  clearPortraits() {
    for (const entry of this.revealed.values()) {
      if (entry.cache) entry.cache.width = entry.cache.height = 0;
    }
    this.revealed.clear(); this.pendingPortraits.clear(); this.portraitHits.length = 0;
    this.portraitGeneration++;
    this.portraitsDirty = false;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.active = false;
    for (const [type, handler] of this.listeners) this.canvas.removeEventListener(type, handler);
    this.listeners = []; this.canvas.remove(); this.portraitCanvas.remove();
    this.canvas.width = this.canvas.height = this.portraitCanvas.width = this.portraitCanvas.height = 0;
    this.clearPortraits();
    this.clearGlyphAtlas();
    this.particles = []; this.hits = []; this.snapshot = null; this.settledBoxes = null;
  }
}

export default CellReveal;
