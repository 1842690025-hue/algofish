import * as THREE from 'three';
import { AsciiFishLayer } from './ascii-fish-layer.js?v=11';
import { createFish, stanceFishOptions } from './fish.js?v=10';
import { canvasPixelRatio } from './canvas-resolution.js';

const WORD_POSITIONS = [[-31, -16], [-5, -27], [24, -17], [28, 11], [3, 24], [-27, 18], [-9, -2]];
const ASSEMBLY_MS = 2750;
const ASSEMBLY_CUES_MS = [260, 970, 1730, 2280];
const FISH_SWIM_MS = 7200;
const DISPERSION_MS = 2700;
const REDUCED_FADE_MS = 750;
const NOTES_IN_MS = 640;
const NOTES_OUT_MS = 1500;
const RESULT_FISH_SCALE = .3;
const clamp01 = value => Math.min(1, Math.max(0, value));
const smooth = value => value * value * (3 - 2 * value);
const mix = (from, to, weight) => from + (to - from) * weight;

function createCodeAssembly(stage, codeTiles) {
  const canvas = document.createElement('canvas');
  canvas.className = 'word-result-assembly';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  const tiles = codeTiles.length ? codeTiles : [{ x: .5, y: .5, glyph: '@', size: 32 }];
  const sprites = new Map();
  const origins = tiles.map(({ x, y, glyph, size, background, color, border }, i) => {
    const lead = i === 0;
    const key = `${lead}:${glyph}`;
    if (!sprites.has(key)) {
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = 144;
      const ink = sprite.getContext('2d');
      ink.scale(3, 3);
      ink.fillStyle = background ?? (lead ? '#101722' : '#161e2b');
      ink.fillRect(0, 0, 48, 48);
      ink.strokeStyle = border ?? (lead ? '#b4bac7' : '#657487');
      ink.strokeRect(1, 1, 46, 46);
      ink.fillStyle = color ?? (lead ? '#f6f7ff' : '#dce4f0');
      ink.font = `${lead ? 600 : 400} ${glyph.length > 1 ? 21 : lead ? 30 : 32}px ui-monospace, Menlo, "PingFang SC", "Microsoft YaHei", monospace`;
      ink.textAlign = 'center';
      ink.textBaseline = 'middle';
      ink.fillText(glyph, 24, 24, 42);
      sprites.set(key, sprite);
    }
    return { x, y, size: size ?? (lead ? 32 : 14), sprite: sprites.get(key) };
  }).sort((a, b) => a.x - b.x || a.y - b.y);
  stage.append(canvas);
  let snapshot, particles, width, height, dpr;

  return {
    resize(capture) {
      ({ snapshot, sourceWidth: width, sourceHeight: height, dpr } = capture);
      canvas.width = snapshot.width;
      canvas.height = snapshot.height;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      const cells = capture.sources.sort((a, b) => a.x - b.x || a.y - b.y);
      const occupied = new Set();
      particles = origins.map((origin, index) => {
        const cellIndex = Math.floor((index + .5) * cells.length / origins.length);
        occupied.add(cellIndex);
        return { origin, cell: cells[cellIndex], original: true };
      });
      cells.forEach((cell, index) => {
        if (occupied.has(index)) return;
        const origin = origins[Math.floor(index * origins.length / cells.length)];
        particles.push({ origin, cell, original: false });
      });
    },
    render(elapsed) {
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < particles.length; i++) {
        const { origin, cell, original } = particles[i];
        const start = 235 + (i * 193 % 400);
        const travel = cell ? smooth(clamp01((elapsed - start) / (ASSEMBLY_MS - start))) : 0;
        const opacity = original ? 1 : smooth(clamp01((travel - .21) / .35));
        if (opacity === 0) continue;
        const arc = Math.sin(travel * Math.PI);
        const x = mix(origin.x * width, cell?.x ?? width / 2, travel);
        const y = mix(origin.y * height, cell?.y ?? height / 2, travel) + ((i * 73 % 111) - 55) * arc;
        const w = mix(origin.size, cell?.w ?? origin.size, travel);
        const h = mix(origin.size, cell?.h ?? origin.size, travel);
        const formed = cell ? smooth(clamp01((travel - .64) / .31)) : 0;
        if (formed < 1) {
          ctx.globalAlpha = opacity * (1 - formed);
          ctx.drawImage(origin.sprite, x - w / 2, y - h / 2, w, h);
        }
        if (formed > 0) {
          ctx.globalAlpha = opacity * formed;
          ctx.drawImage(snapshot, (cell.x - cell.w / 2) * dpr, (cell.y - cell.h / 2) * dpr,
            cell.w * dpr, cell.h * dpr, x - w / 2, y - h / 2, w, h);
        }
      }
      ctx.globalAlpha = 1;
    },
    remove() { canvas.remove(); },
  };
}

function createCodeDispersion({ snapshot, sources, sourceWidth, sourceHeight, dpr }) {
  const laneCount = 24;
  const pieces = sources.map((cell, index) => {
    const lane = index * 17 % laneCount;
    return {
      cell,
      delay: index * 73 % 311,
      turnAt: 1540 + index * 37 % 269,
      crestX: .1 + .8 * (lane + .5) / laneCount,
      crestY: .025 + .08 * (index * 59 % 163) / 162,
      fallSpeed: 78 + lane * 37 % 79,
    };
  });

  return {
    handoffMs: DISPERSION_MS,
    render(ctx, width, height, elapsedMs, opacity = 1) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha *= opacity;
      for (const { cell, delay, turnAt, crestX, crestY, fallSpeed } of pieces) {
        const climb = smooth(clamp01((elapsedMs - delay) / (turnAt - delay)));
        const fallSeconds = Math.max(0, elapsedMs - turnAt) / 1000;
        // The climb finishes at rest. Ease into a constant downward speed from the same point.
        const accelerationSeconds = .32;
        const accelerationTime = Math.min(fallSeconds, accelerationSeconds);
        const fallDistance = fallSpeed * (
          fallSeconds - accelerationTime + accelerationTime ** 2 / (2 * accelerationSeconds)
        );
        const x = mix(cell.x / sourceWidth, crestX, climb) * width;
        const y = mix(cell.y / sourceHeight, crestY, climb) * height + fallDistance;
        ctx.drawImage(snapshot, (cell.x - cell.w / 2) * dpr, (cell.y - cell.h / 2) * dpr,
          cell.w * dpr, cell.h * dpr, x - cell.w / 2, y - cell.h / 2, cell.w, cell.h);
      }
      ctx.restore();
    },
  };
}

export async function showWordGameResult(host, { topicId, lane, words, picks, codeTiles = [], onRainReveal, audio }) {
  const [name, englishName, temperature] = lane
    ? ['热带鱼', 'Tropical Fish', '25°C–28°C']
    : ['冷水鱼', 'Cold Water Fish', '18°C–22°C'];
  const stage = document.createElement('div');
  stage.className = 'word-result';
  stage.dataset.topic = topicId;
  stage.dataset.lane = lane ? 'warm' : 'cold';
  stage.setAttribute('role', 'status');
  stage.setAttribute('aria-label', name);
  const grid = document.createElement('div');
  grid.className = 'word-result-grid';
  grid.setAttribute('aria-hidden', 'true');
  const notes = document.createElement('div');
  notes.className = 'word-result-notes';
  notes.hidden = true;
  notes.innerHTML = `
    <div class="word-result-caption word-result-caption--left">
      <p class="word-result-note-title">寻找合适的生存环境</p>
      <p class="word-result-note-en" lang="en">PURSUING THE RIGHT<br>ENVIRONMENT.</p>
    </div>
    <div class="word-result-caption word-result-caption--right">
      <p class="word-result-note-title">${name}</p>
      <p class="word-result-note-en" lang="en">${englishName}</p>
      <p class="word-result-temperature">${temperature}</p>
    </div>`;
  stage.append(grid, notes);
  const labels = picks.map(({ word, lane: wordLane }, index) => {
    const label = document.createElement('span');
    label.className = 'word-result-pick';
    label.dataset.lane = wordLane ? 'warm' : 'cold';
    label.textContent = word;
    const [x, y] = WORD_POSITIONS[index];
    label.style.left = `${50 + x}%`;
    label.style.top = `${50 + y}%`;
    stage.append(label);
    return { label, x, y };
  });
  host.append(stage);

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 100);
  camera.position.z = 20;
  camera.updateMatrixWorld();
  const fish = createFish({ ...stanceFishOptions(lane, words), seed: 923 + lane, readableWords: true });
  const fishAt = swim => {
    const progress = smooth(clamp01(swim * 1000 / FISH_SWIM_MS));
    fish.position.set(camera.right * .35 * progress, Math.sin(progress * Math.PI) * camera.top * .085, 0);
    fish.rotation.z = Math.sin(swim * 1.26) * .055;
    fish.userData.update(swim);
    fish.updateMatrixWorld(true);
  };
  let layer, assembly, dispersion, width, height;
  const handoff = reducedMotion ? 1300 : ASSEMBLY_MS;
  const swimEnd = handoff + FISH_SWIM_MS;
  const resultEnd = swimEnd + (reducedMotion ? REDUCED_FADE_MS : DISPERSION_MS);
  let elapsed = 0, noteOpacity = 0;
  function paintDispersion() {
    layer.ctx.clearRect(0, 0, width, height);
    dispersion.render(layer.ctx, width, height, Math.min(elapsed - swimEnd, dispersion.handoffMs));
  }
  function resize() {
    width = Math.max(1, stage.clientWidth);
    height = Math.max(1, stage.clientHeight);
    const length = Math.min(width * .76, height * .87 * fish.userData.asciiFish.maskSpan, 640) * RESULT_FISH_SCALE;
    const halfHeight = height * 4 / length;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.left = -halfHeight * width / height;
    camera.right = -camera.left;
    camera.updateProjectionMatrix();
    layer.resize(width, height, canvasPixelRatio(width, height));
    if (assembly) {
      fishAt(0);
      assembly.resize(layer.captureFish(fish, 0));
      assembly.render(reducedMotion ? 0 : elapsed);
    }
    if (dispersion) paintDispersion();
  }
  try {
    layer = new AsciiFishLayer({ camera, fish: [fish], host: stage });
    layer.canvas.style.visibility = 'hidden';
    assembly = createCodeAssembly(stage, codeTiles);
    stage.dataset.phase = 'assembly';
    resize();
    window.addEventListener('resize', resize);
    await new Promise((resolve, reject) => {
      const assemblyCues = reducedMotion ? [0] : ASSEMBLY_CUES_MS;
      let nextAssemblyCue = 0;
      let previous;
      const draw = timestamp => {
        try {
          // Count visible frames so a backgrounded tab doesn't skip the reveal.
          if (!document.hidden && previous !== undefined) elapsed += Math.min(50, timestamp - previous);
          previous = timestamp;
          const fadeIn = smooth(clamp01((elapsed - handoff) / NOTES_IN_MS));
          const fadeOut = smooth(clamp01((elapsed - swimEnd) / (reducedMotion ? REDUCED_FADE_MS : NOTES_OUT_MS)));
          const opacity = fadeIn * (1 - fadeOut);
          if (opacity !== noteOpacity) {
            noteOpacity = opacity;
            stage.style.setProperty('--result-note-opacity', String(opacity));
            notes.hidden = opacity === 0;
          }
          const assemble = reducedMotion ? Number(elapsed >= handoff) : smooth(clamp01((elapsed - 980) / 1550));
          for (const { label, x, y } of labels) {
            label.style.opacity = reducedMotion ? String(1 - assemble) : String(clamp01(elapsed / 240) * (1 - assemble ** 2));
            label.style.transform = reducedMotion ? 'translate(-50%, -50%)'
              : `translate(calc(-50% + ${-x * assemble * width / 100}px), calc(-50% + ${-y * assemble * height / 100}px)) scale(${1 - .62 * assemble})`;
          }
          if (elapsed < handoff) {
            if (!document.hidden && elapsed >= assemblyCues[nextAssemblyCue]) {
              nextAssemblyCue++;
              audio?.pulse('assemble');
            }
            if (!reducedMotion) assembly.render(elapsed);
          } else if (elapsed < swimEnd) {
            const swim = reducedMotion || assembly ? 0 : (elapsed - handoff) / 1000;
            fishAt(swim);
            layer.render(swim);
            if (assembly) {
              assembly.remove();
              assembly = null;
              layer.canvas.style.visibility = 'visible';
              stage.dataset.phase = 'fish';
              audio?.pulse('fish-formed');
            }
          } else {
            if (stage.dataset.phase !== 'dispersion') {
              stage.dataset.phase = 'dispersion';
              audio?.pulse('fish-dissolve');
              if (reducedMotion) {
                onRainReveal?.();
              } else {
                const swim = FISH_SWIM_MS / 1000;
                fishAt(swim);
                dispersion = createCodeDispersion(layer.captureFish(fish, swim));
                layer.canvas.classList.add('word-result-dispersion');
              }
            }
            if (dispersion) {
              paintDispersion();
            } else {
              const opacity = 1 - smooth(clamp01((elapsed - swimEnd) / REDUCED_FADE_MS));
              stage.style.backgroundColor = `rgba(2, 4, 8, ${opacity})`;
              layer.canvas.style.opacity = String(opacity);
            }
          }
          if (elapsed >= resultEnd) {
            if (dispersion) onRainReveal?.(dispersion);
            resolve();
          } else requestAnimationFrame(draw);
        } catch (error) {
          reject(error);
        }
      };
      requestAnimationFrame(draw);
    });
  } finally {
    window.removeEventListener('resize', resize);
    layer?.dispose();
    stage.remove();
  }
}
