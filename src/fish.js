import * as THREE from 'three';
import { SPINE_NODES, MASK_START, MASK_SPAN, fillSwimSpine, swimPoint } from './fish-swim.js';

// Original MIT-licensed ascii-sharks reference; see vendor/ASCII-FISH-LICENSE.txt.
export const REFERENCE_FISH = [
  '                   .::t:',
  '               ..:tt',
  '            ..:tSS',
  '       ::tt::tXS:',
  '    tSt:tXt::tXt:',
  ' :tXXt::SXt::SXt:      ..',
  ':::SX::::XX:::XXt..::::::',
  ' .:Xt::::XS::tXX:ttX:::::',
  '   tt:::tXtt:S8S::tt:::::',
  '    ::::SXtt:XX:::  ::::.',
  '     .t::t::tXt:::    ::.',
  '     :     :SX::::       .',
  '            SX:::',
  '      .      SS::',
  '       .       S:',
  '                t:.',
];
export const REFERENCE_WIDTH = Math.max(...REFERENCE_FISH.map(row => row.length));
export const ACCENTS = ['#e0892c', '#e03a32', '#b44ae0', '#33c8cc', '#3cb54a', '#3150e8', '#d9c14a'];

export function stanceFishOptions(lane, stanceWords) {
  return {
    family: lane ? 0 : 2,
    silhouette: lane ? 'reference' : 'classic',
    temperature: lane ? 'warm' : 'cold',
    detail: .8,
    compactCells: true,
    stanceWords,
  };
}

export function hash3(x, y, z) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function numericSeed(value) {
  if (typeof value === 'number') return value >>> 0;
  let result = 2166136261;
  for (const character of String(value)) result = Math.imul(result ^ character.charCodeAt(0), 16777619);
  return result >>> 0;
}

/** A +X-facing 3D anchor, painted as screen-grid cells by AsciiFishLayer. */
export function createFish({ family = 0, silhouette = 'reference', seed = 1, size = 1, accent = '#8ac7e7', detail = 1, stanceWords = [], temperature = null, renderStyle = 'ascii', compactCells = false, readableWords = false } = {}) {
  const families = ['shark', 'ray', 'school'];
  const index = typeof family === 'string' ? Math.max(0, families.indexOf(family.toLowerCase()))
    : ((Math.round(Number(family) || 0) % 3) + 3) % 3;
  const classic = silhouette === 'classic';
  const widthScale = classic ? 1 : [1, 1.04, 0.95][index];
  const maskStart = classic ? 0 : MASK_START, maskSpan = classic ? 1 : MASK_SPAN;
  const tailS = maskStart + maskSpan;
  const words = Array.isArray(stanceWords) ? stanceWords.map(word => String(word).trim()).filter(Boolean) : [];
  const water = words.length && (temperature === 'cold' || temperature === 'warm') ? temperature : null;
  // Every row starts with a complete supplied term, then repeats the same-side
  // vocabulary in its original order. Letters never shuffle with the shimmer.
  const stanceRows = words.map((_, row) => Array.from(words.slice(row).concat(words.slice(0, row)).join('·') + '·'));
  const data = {
    family: index, silhouette, seed: numericSeed(seed), time: 0, updated: false, length: 8, widthScale, maskStart, maskSpan,
    phase: 0, swimStrength: 1, swimTurn: 0, localSpine: new Float32Array(SPINE_NODES * 3),
    opacity: 0.94, dissolve: 0, viewportHeight: 900, disposed: false, accent, detail,
    stanceWords: words, stanceRows, temperature: water, renderStyle, compactCells: !!compactCells, readableWords,
    tint: compactCells ? [0.92, 0.97, 1.05] : water === 'cold' ? [0.72, 0.93, 1.25] : water === 'warm' ? [1.22, 0.79, 0.77]
      : [[0.92, 0.97, 1.05], [1.02, 0.95, 0.84], [0.78, 0.9, 1.2]][index],
  };
  const group = new THREE.Group();
  group.name = `ascii-${families[index]}`;
  group.scale.setScalar(Math.max(0.0001, Number(size) || 1));
  const tailAnchor = new THREE.Object3D();
  tailAnchor.name = 'fish-tail-anchor'; group.add(tailAnchor);
  let lastTime = null, lastHeading = group.rotation.z;
  fillSwimSpine(data.localSpine, data, 0);
  swimPoint(tailS, data, 0, 0, tailAnchor.position);
  Object.assign(group.userData, {
    family: families[index], seed, length: 8, stanceWords: words, temperature: water, renderStyle, compactCells: !!compactCells,
    localBounds: new THREE.Box3(new THREE.Vector3(-4, -4 / maskSpan * widthScale, -0.1), new THREE.Vector3(4, 4 / maskSpan * widthScale, 0.1)),
    points: null, pointCount: 0, asciiFish: data, localSpine: data.localSpine, tailAnchor,
    update(time) {
      if (data.disposed) return;
      const now = Number(time) || 0;
      const dt = lastTime === null ? 0 : now - lastTime;
      if (dt > 0 && dt < 0.5) {
        const change = Math.atan2(Math.sin(group.rotation.z - lastHeading), Math.cos(group.rotation.z - lastHeading));
        const rate = THREE.MathUtils.clamp(change / dt, -1.6, 1.6);
        data.swimTurn += (rate - data.swimTurn) * (1 - Math.exp(-dt * 4));
      } else if (lastTime === null || dt < 0 || dt >= 0.5) data.swimTurn = 0;
      data.time = now; data.updated = true;
      fillSwimSpine(data.localSpine, data, now, data.swimTurn);
      swimPoint(tailS, data, now, data.swimTurn, tailAnchor.position);
      lastTime = now; lastHeading = group.rotation.z;
    },
    setDissolve(progress) { data.dissolve = THREE.MathUtils.clamp(Number(progress) || 0, 0, 1); },
    setOpacity(opacity) { data.opacity = THREE.MathUtils.clamp(Number(opacity) || 0, 0, 1); },
    setViewportHeight(height) { data.viewportHeight = Math.max(1, Number(height) || 900); },
    dispose() { data.disposed = true; },
  });
  return group;
}

export default createFish;
