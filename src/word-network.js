import * as THREE from 'three';

const FONT = '500 52px "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
const FONT_PIXELS = 52;
const ATLAS_WIDTH = 2048;
const MAX_ATLAS_PIXELS = 4096 ** 2;
const CELL_HEIGHT = 76;
const PADDING = 12;
const DEFAULT_COLOR = new THREE.Color('#d9dde3').toArray();
const SCATTERED_GLYPHS = '01X8@#%+=:;<>[]{}';
const SCATTERED_COLOR = new THREE.Color('#a8b7c9').toArray();
const SCATTERED_COUNT = 252;
const SCATTERED_SWIM_MARGIN = 14;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function randomGenerator(seed) {
  let value = Number(seed) >>> 0;
  return () => {
    value += 0x6D2B79F5;
    let t = Math.imul(value ^ (value >>> 15), value | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function point(value) {
  if (value?.isVector3) return value.clone();
  if (Array.isArray(value)) return new THREE.Vector3(...value);
  return new THREE.Vector3(value?.x || 0, value?.y || 0, value?.z || 0);
}

function makeAtlas(words, maxTextureSize, anisotropy) {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d');
  ctx.font = FONT;
  const entries = new Map();
  let x = PADDING, y = PADDING;
  for (const word of words) {
    const width = Math.min(ATLAS_WIDTH - PADDING * 2, Math.ceil(ctx.measureText(word).width) + PADDING * 2);
    if (x + width > ATLAS_WIDTH - PADDING) { x = PADDING; y += CELL_HEIGHT; }
    entries.set(word, { x, y, width, height: CELL_HEIGHT });
    x += width + 2;
  }
  const atlasHeight = THREE.MathUtils.ceilPowerOfTwo(y + CELL_HEIGHT + PADDING);
  const textureLimit = Math.max(1, Number(maxTextureSize) || ATLAS_WIDTH);
  let scale = 2;
  while (Math.max(ATLAS_WIDTH, atlasHeight) * scale > textureLimit
    || ATLAS_WIDTH * atlasHeight * scale ** 2 > MAX_ATLAS_PIXELS) {
    scale *= .5;
  }
  canvas.width = ATLAS_WIDTH * scale;
  canvas.height = atlasHeight * scale;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.font = FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(225,234,255,0.16)';
  ctx.shadowBlur = 2 * scale;
  for (const [word, entry] of entries) {
    ctx.fillText(word, entry.x + entry.width * 0.5, entry.y + entry.height * 0.5 + 1);
    entry.uv = [entry.x / ATLAS_WIDTH, 1 - (entry.y + entry.height) / atlasHeight,
      entry.width / ATLAS_WIDTH, entry.height / atlasHeight];
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = clamp(Number(anisotropy) || 1, 1, 8);
  texture.needsUpdate = true;
  return { texture, entries, width: canvas.width, height: canvas.height };
}

const vertexShader = /* glsl */ `
  attribute vec3 aCenter;
  attribute vec3 aRight;
  attribute vec3 aUp;
  attribute vec2 aSize;
  attribute vec4 aRect;
  attribute float aAlpha;
  attribute float aBrightness;
  attribute vec3 aColor;
  #ifdef SCATTERED_SWIM
    attribute float aSwimPhase;
    attribute float aBranchId;
    uniform float uSwimTime;
    uniform float uHoveredBranch;
  #endif
  varying vec2 vUv;
  varying vec4 vRect;
  varying float vAlpha;
  varying float vBrightness;
  varying vec3 vColor;
  #include <fog_pars_vertex>
  void main() {
    vec3 p = aCenter + aRight * position.x * aSize.x + aUp * position.y * aSize.y;
    #ifdef SCATTERED_SWIM
      if (aSwimPhase > 0.0) {
        float variation = fract(aSwimPhase * 1.73);
        float swim = aSwimPhase + uSwimTime * mix(0.35, 0.68, variation);
        p += vec3(
          sin(swim) * mix(5.0, 12.0, variation),
          sin(swim * 1.25 + aSwimPhase) * 2.8 + sin(swim * 5.0) * 0.55,
          cos(swim * 0.83 + aSwimPhase) * 5.0
        );
      }
    #endif
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    vUv = uv; vRect = aRect; vAlpha = aAlpha; vBrightness = aBrightness; vColor = aColor;
    #ifdef SCATTERED_SWIM
      if (aBranchId > 0.0 && aBranchId == uHoveredBranch) {
        vAlpha = mix(vAlpha, 1.0, 0.2);
        vBrightness *= 1.15;
        vColor = mix(vColor, vec3(1.0), 0.045);
      }
    #endif
    #include <fog_vertex>
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec4 vRect;
  varying float vAlpha;
  varying float vBrightness;
  varying vec3 vColor;
  #include <fog_pars_fragment>
  void main() {
    vec2 uv = vUv;
    if (!gl_FrontFacing) uv.x = 1.0 - uv.x;
    float ink = pow(texture2D(uAtlas, vRect.xy + uv * vRect.zw).a, 0.64);
    float opacity = clamp(uOpacity * vAlpha, 0.0, 1.0);
    float alpha = ink * (1.0 - pow(1.0 - opacity, 3.1));
    if (alpha < 0.008) discard;
    vec3 color = vColor * vBrightness;
    float brightest = max(color.r, max(color.g, color.b));
    color *= min(1.32, 1.0 / max(0.001, brightest));
    gl_FragColor = vec4(color, alpha);
    #include <fog_fragment>
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function makeBatch(items, atlas, opacity, scatteredCount = 0) {
  if (!items.length) return null;
  const plane = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = plane.index.clone();
  geometry.setAttribute('position', plane.getAttribute('position').clone());
  geometry.setAttribute('uv', plane.getAttribute('uv').clone());
  plane.dispose();
  const centers = [], rights = [], ups = [], sizes = [], rects = [], alphas = [], brightness = [], colors = [];
  const bounds = new THREE.Box3();
  const temporary = new THREE.Vector3();
  let maxSize = 0;
  for (const item of items) {
    const entry = atlas.entries.get(item.word);
    centers.push(...item.position); rights.push(...item.right); ups.push(...item.up);
    const width = item.fontSize * entry.width / FONT_PIXELS;
    const height = item.fontSize * entry.height / FONT_PIXELS;
    sizes.push(width, height); rects.push(...entry.uv);
    alphas.push(item.alpha); brightness.push(item.brightness); colors.push(...item.color);
    bounds.expandByPoint(temporary.fromArray(item.position));
    maxSize = Math.max(maxSize, width, height);
  }
  for (const [name, values, dimension] of [
    ['aCenter', centers, 3], ['aRight', rights, 3], ['aUp', ups, 3], ['aSize', sizes, 2],
    ['aRect', rects, 4], ['aAlpha', alphas, 1], ['aBrightness', brightness, 1],
    ['aColor', colors, 3],
  ]) geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(values), dimension));
  geometry.instanceCount = items.length;
  geometry.boundingBox = bounds.expandByScalar(maxSize * 0.6);
  if (scatteredCount) {
    const phases = new Float32Array(items.length);
    for (let i = 0; i < scatteredCount; i++) phases[i] = .01 + (i * 2.399963) % (Math.PI * 2);
    geometry.setAttribute('aSwimPhase', new THREE.InstancedBufferAttribute(phases, 1));
    geometry.setAttribute('aBranchId', new THREE.InstancedBufferAttribute(
      Float32Array.from(items, item => item.branchId ?? 0), 1,
    ));
    geometry.boundingBox.expandByScalar(SCATTERED_SWIM_MARGIN);
  }
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new THREE.Sphere());
  const material = new THREE.ShaderMaterial({
    defines: scatteredCount ? { SCATTERED_SWIM: 1 } : {},
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uAtlas: { value: atlas.texture }, uOpacity: { value: opacity } },
    vertexShader, fragmentShader, transparent: true, depthWrite: false, depthTest: true,
    side: THREE.DoubleSide, blending: THREE.NormalBlending, fog: true, toneMapped: false,
  });
  if (scatteredCount) {
    material.uniforms.uSwimTime = { value: 0 };
    material.uniforms.uHoveredBranch = { value: 0 };
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'instanced-word-fibres';
  return mesh;
}

/**
 * addPath() only queues instances. Call userData.finalize() once after all
 * paths/pages have been added. All text shares one atlas; paths use one batch,
 * and each independently faded page uses one further batch.
 */
export function createWordNetwork({ topics = [], seed = 14291, maxTextureSize = ATLAS_WIDTH, anisotropy = 1 } = {}) {
  const network = new THREE.Group();
  network.name = 'word-network';
  const list = Array.isArray(topics) ? topics : Object.values(topics);
  const wordSet = new Set();
  const branchItems = [];
  const dynamicPaths = [];
  const pages = [];
  const random = randomGenerator(seed);
  let pathCount = 0, defaultPathCount = 0, streamPathCount = 0;
  let atlas = null, branchMesh = null, opacity = 0.72, disposed = false;
  let branchBaseBounds = null;
  const networkInverse = new THREE.Matrix4();
  const startTarget = new THREE.Vector3(), endTarget = new THREE.Vector3();
  const startDelta = new THREE.Vector3(), endDelta = new THREE.Vector3(), deltaDifference = new THREE.Vector3();
  const baseDirection = new THREE.Vector3(), movedDirection = new THREE.Vector3(), movedUp = new THREE.Vector3(), movedCenter = new THREE.Vector3();
  const directionRotation = new THREE.Quaternion();

  function resolveTopic(value) {
    if (typeof value === 'number') return list[((Math.round(value) % list.length) + list.length) % list.length] || {};
    if (typeof value === 'string') return list.find(t => t.id === value || t.title === value) || { title: value, streams: [[value], [value]] };
    return value || list[0] || {};
  }
  function streamsOf(topic) {
    const streams = Array.isArray(topic.streams) ? topic.streams : [];
    return [streams[0] || [], streams[1] || streams[0] || []];
  }
  function register(word) {
    const value = String(word || '').trim();
    if (value) wordSet.add(value);
    return value;
  }
  for (const topic of list) {
    register(topic.title);
    for (const stream of streamsOf(topic)) for (const word of stream) register(word);
  }
  function append(items, word, position, right, up, fontSize, alpha, brightness, color = DEFAULT_COLOR, branchId) {
    const value = register(word);
    if (!value) return;
    items.push({ word: value, position: position.toArray(), right: right.toArray(), up: up.toArray(), fontSize, alpha, brightness, color, branchId });
  }

  const scatter = randomGenerator(seed ^ 0x9e3779b9);
  const scatterCenter = new THREE.Vector3();
  const scatterRight = new THREE.Vector3(), scatterUp = new THREE.Vector3();
  for (let i = 0; i < SCATTERED_COUNT; i++) {
    const glyph = SCATTERED_GLYPHS[Math.floor(scatter() * SCATTERED_GLYPHS.length)];
    scatterCenter.set((scatter() - .5) * 210, (scatter() - .5) * 115, -26 + (scatter() - .5) * 155);
    const roll = (scatter() - .5) * .9, yaw = (scatter() - .5) * 1.2;
    scatterRight.set(Math.cos(roll) * Math.cos(yaw), Math.sin(roll), -Math.cos(roll) * Math.sin(yaw));
    scatterUp.set(-Math.sin(roll) * Math.cos(yaw), Math.cos(roll), Math.sin(roll) * Math.sin(yaw));
    append(branchItems, glyph, scatterCenter, scatterRight, scatterUp,
      .34 + .34 * scatter() ** 2, .37 + .28 * scatter(), .64 + .18 * scatter(), SCATTERED_COLOR);
  }

  function chooseWord(topic, index, r) {
    const streams = streamsOf(topic);
    const words = streams[index % 2].length ? streams[index % 2] : streams[(index + 1) % 2];
    const pairIndex = Math.floor(index / 2);
    return words[pairIndex < words.length ? pairIndex : Math.floor(r() * words.length)] || topic.title || '';
  }

  function appendPath(items, values, topic, options, r, serial) {
    if (!Array.isArray(values) || values.length < 2) return;
    const points = values.map(point);
    const arc = new Float32Array(points.length);
    for (let i = 1; i < points.length; i += 1) arc[i] = arc[i - 1] + points[i].distanceTo(points[i - 1]);
    const total = arc[arc.length - 1];
    if (total < 0.1) return;
    const density = clamp(Number(options.density) || 1, 0.12, 3);
    const scale = clamp(Number(options.scale) || 1, 0.2, 2);
    const streamIndex = options.streamIndex === 0 || options.streamIndex === 1 ? options.streamIndex : null;
    const streamWords = streamIndex === null ? null : (Array.isArray(topic.streams?.[streamIndex]) ? topic.streams[streamIndex] : []);
    // A dedicated vessel never substitutes words from the other viewpoint.
    if (streamWords && !streamWords.length) return;
    const tubeRadius = clamp(Number.isFinite(Number(options.tubeRadius)) ? Number(options.tubeRadius) : 0.25 * scale, 0, 2);
    const color = typeof options.color === 'string' && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(options.color)
      ? new THREE.Color(options.color).toArray() : DEFAULT_COLOR;
    const center = new THREE.Vector3(), tangent = new THREE.Vector3(), normal = new THREE.Vector3(), up = new THREE.Vector3();
    const reference = new THREE.Vector3();
    const dynamic = options.startAnchor?.isObject3D || options.endAnchor?.isObject3D ? {
      start: items.length, count: 0, total,
      startPoint: points[0].clone(), endPoint: points[points.length - 1].clone(),
      startAnchor: options.startAnchor?.isObject3D ? options.startAnchor : null,
      endAnchor: options.endAnchor?.isObject3D ? options.endAnchor : null,
      startOffset: point(options.startOffset), endOffset: point(options.endOffset),
      progress: [], lastStartDelta: new THREE.Vector3(), lastEndDelta: new THREE.Vector3(), dirty: true,
    } : null;
    let distance = r() * Math.min(0.7, total * 0.2), segment = 0, index = 0;
    while (distance < total && index < (streamWords ? 360 : 180)) {
      while (segment < points.length - 2 && arc[segment + 1] < distance) segment += 1;
      const part = (distance - arc[segment]) / Math.max(0.0001, arc[segment + 1] - arc[segment]);
      center.lerpVectors(points[segment], points[segment + 1], clamp(part, 0, 1));
      tangent.subVectors(points[segment + 1], points[segment]).normalize();
      if (tangent.lengthSq() < 0.5) { distance += 0.5; continue; }
      reference.set(0, Math.abs(tangent.y) < 0.9 ? 1 : 0, Math.abs(tangent.y) < 0.9 ? 0 : 1);
      normal.crossVectors(tangent, reference).normalize();
      up.crossVectors(normal, tangent).normalize();
      if (streamWords) {
        const radialAngle = r() * Math.PI * 2;
        const radius = tubeRadius * Math.sqrt(r());
        center.addScaledVector(normal, Math.cos(radialAngle) * radius).addScaledVector(up, Math.sin(radialAngle) * radius);
        const roll = (r() - 0.5) * 2.5;
        up.multiplyScalar(Math.cos(roll)).addScaledVector(normal, Math.sin(roll)).normalize();
      } else {
        const roll = (r() - 0.5) * 2.5;
        up.multiplyScalar(Math.cos(roll)).addScaledVector(normal, Math.sin(roll)).normalize();
        center.addScaledVector(up, (r() - 0.5) * 0.65 * scale).addScaledVector(normal, (r() - 0.5) * 0.9 * scale);
      }
      const isTitle = !streamWords && total > 16 && index > 0 && (index + serial) % 19 === 0;
      const word = streamWords ? streamWords[index % streamWords.length] : isTitle ? topic.title : chooseWord(topic, index + serial, r);
      const vesselWidth = streamWords ? 0.94 + 0.12 * Math.sin(Math.PI * distance / total) ** 2 : 1;
      const fontSize = (isTitle ? 0.8 : 0.38 + r() * 0.18) * scale * vesselWidth;
      const alpha = streamWords ? 0.92 + r() * 0.08 : 0.6 + r() * 0.35;
      const brightness = streamWords ? 0.9 + r() * 0.15 : 0.53 + r() * 0.4;
      const itemCount = items.length;
      append(items, word, center, tangent, up, fontSize, alpha, brightness, color, options.branchId);
      if (dynamic && items.length > itemCount) dynamic.progress.push(distance / total);
      const letters = Math.max(1, Array.from(word || '').length);
      distance += (fontSize * (letters * 0.9 + 0.9) + 0.5) * (0.88 + r() * 0.38) / density;
      index += 1;
    }
    if (dynamic && dynamic.progress.length) {
      dynamic.count = items.length - dynamic.start;
      dynamic.progress = new Float32Array(dynamic.progress);
      dynamicPaths.push(dynamic);
    }
  }

  function clearMesh(mesh) {
    if (!mesh) return;
    mesh.parent?.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose();
  }

  Object.assign(network.userData, {
    addPath(points, topicIndex, options = {}) {
      if (disposed) return network;
      const dedicatedStream = options.streamIndex === 0 || options.streamIndex === 1;
      const serial = dedicatedStream ? streamPathCount++ : defaultPathCount++;
      const pathRandom = dedicatedStream ? randomGenerator(seed + 104729 + serial * 7919) : random;
      appendPath(branchItems, points, resolveTopic(topicIndex), options, pathRandom, serial);
      pathCount++;
      return network;
    },
    addPage({ position, topic, width = 17, height = 8.5, seed: pageSeed = 1 } = {}) {
      const value = resolveTopic(topic);
      const page = new THREE.Group();
      page.name = 'word-page'; page.position.copy(point(position));
      const state = { page, items: [], mesh: null, opacity: 0.8, disposed: false };
      const w = Math.max(4, Number(width) || 17), h = Math.max(3, Number(height) || 8.5);
      const center = new THREE.Vector3();

      // A complete webpage silhouette made entirely from the supplied words.
      // The page has its own layout generator; no branch randomness is spent.
      const layoutRandom = randomGenerator(pageSeed + 901);
      const streams = streamsOf(value);
      let textIndex = 0;
      const pageLeft = -w * 0.47, pageRight = w * 0.47;
      const pageTop = h * 0.45, pageBottom = -h * 0.45;
      const horizontal = new THREE.Vector3(1, 0, 0), vertical = new THREE.Vector3(0, 1, 0);
      const pageRotation = new THREE.Quaternion(), pageEuler = new THREE.Euler();
      function nextPageWord(consume = true) {
        const lane = textIndex % 2;
        const words = streams[lane].length ? streams[lane] : streams[1 - lane];
        const word = words[Math.floor(textIndex / 2) % words.length] || value.title;
        if (consume) textIndex++;
        return word;
      }
      function pageWord(word, left, y, size, alpha = 0.84, brightness = 0.86, angle = 0, depth = 0) {
        const visibleWidth = Array.from(word).length * size;
        const x = left + visibleWidth * 0.5;
        pageRotation.setFromEuler(pageEuler.set(depth * 0.12, -depth * 0.16, angle));
        horizontal.set(1, 0, 0).applyQuaternion(pageRotation);
        vertical.set(0, 1, 0).applyQuaternion(pageRotation);
        append(state.items, word, center.set(x, y, Math.sin(x / w * Math.PI) * 0.08 + depth), horizontal, vertical,
          size, alpha, brightness);
        return visibleWidth;
      }
      function textRow(left, y, width, size, gap = 0.17, alpha = 0.79, tilt = 0, loose = true) {
        let x = left, guard = 0;
        const phase = layoutRandom() * Math.PI * 2;
        while (guard++ < 80) {
          const word = nextPageWord(false);
          const wordSize = size * (loose ? 0.74 + layoutRandom() * 0.55 : 0.95 + layoutRandom() * 0.1);
          const wordWidth = Array.from(word).length * wordSize;
          if (x + wordWidth > left + width) break;
          nextPageWord();
          const progress = (x - left) / width;
          const wordY = y + (loose ? Math.sin(progress * 4 + phase) * 0.13 + (layoutRandom() - 0.5) * 0.2 : 0);
          const accentTilt = loose && layoutRandom() < 0.12 ? (layoutRandom() < 0.5 ? -1 : 1) * 0.48 : 0;
          const angle = loose ? tilt + (layoutRandom() - 0.5) * 0.32 + accentTilt : tilt;
          pageWord(word, x, wordY, wordSize, alpha * (0.78 + layoutRandom() * 0.22),
            0.73 + layoutRandom() * 0.22, angle, loose ? (layoutRandom() - 0.5) * 0.36 : 0);
          x += wordWidth + gap * (loose ? 0.35 + layoutRandom() * 2.2 : 1);
          if (loose && layoutRandom() < 0.15) x += 0.22 + layoutRandom() * 0.5;
        }
      }
      // The outline stays page-like; its contents loosen into unequal fragments.
      // Every fragment is drawn only from this page's one resolved topic.
      textRow(pageLeft + 0.24, pageTop, w * 0.91, 0.17, 0.13, 0.64, 0, false);
      pageWord(value.title, pageLeft + 0.51, pageTop - 0.67, 0.5, 0.98, 1, -0.035);
      textRow(-w * 0.065, pageTop - 0.58, w * 0.47, 0.235, 0.41, 0.85, 0.035);
      textRow(pageLeft + 0.57, pageTop - 1.36, w * 0.83, 0.235, 0.42, 0.86, -0.035);

      const contentTop = pageTop - 2.05;
      const sideLeft = pageLeft + 0.46, sideWidth = w * 0.14;
      const mainLeft = -w * 0.245, mainWidth = w * 0.455;
      const rightLeft = w * 0.265, rightWidth = w * 0.165;
      const contentBottom = pageBottom + 0.78;

      // A ragged sidebar, with small gaps rather than a uniform menu grid.
      for (let y = contentTop - 0.12; y > contentBottom; y -= 0.43 + layoutRandom() * 0.24) {
        textRow(sideLeft + layoutRandom() * 0.28, y, sideWidth * (0.75 + layoutRandom() * 0.2),
          0.24 + layoutRandom() * 0.04, 0.13, 0.79, (layoutRandom() - 0.5) * 0.2);
      }
      // An offset article fragment; the topic itself appears once as the masthead.
      pageWord(nextPageWord(), mainLeft + 0.24, contentTop - 0.05, 0.36, 0.94, 0.96, 0.075);
      for (let row = 0; row < 3; row++) {
        const inset = layoutRandom() * 0.5;
        textRow(mainLeft + inset, contentTop - 0.67 - row * 0.52, mainWidth * (0.69 + layoutRandom() * 0.26) - inset,
          0.275 + layoutRandom() * 0.025, 0.13, 0.88, -0.055 + row * 0.055);
      }
      // Two drifting text islands still suggest articles without tidy columns.
      const articleTop = contentTop - 2.48;
      const articleWidth = (mainWidth - 0.54) * 0.5;
      for (let column = 0; column < 2; column++) {
        const left = mainLeft + column * (articleWidth + 0.54) + (layoutRandom() - 0.5) * 0.3;
        const top = articleTop + (column ? 0.28 : -0.04);
        pageWord(nextPageWord(), left + 0.12, top, 0.34, 0.94, 0.95, column ? -0.14 : 0.11);
        for (let row = 0; row < 4; row++) {
          const y = top - 0.54 - row * 0.43;
          if (y > contentBottom) textRow(left + layoutRandom() * 0.3, y, articleWidth * (0.7 + layoutRandom() * 0.28),
            0.25, 0.1, 0.82, column ? -0.075 : 0.075);
        }
      }
      // A sparse, slightly turned feature alongside a denser lower cluster.
      pageWord(nextPageWord(), rightLeft + 0.12, contentTop + 0.08, 0.34, 0.92, 0.95, -0.16);
      for (let row = 0; row < 3; row++) {
        textRow(rightLeft + layoutRandom() * 0.22, contentTop - 0.55 - row * 0.43,
          rightWidth * (0.7 + layoutRandom() * 0.28), 0.235, 0.1, 0.83, 0.1);
      }
      pageWord(nextPageWord(), rightLeft + 0.37, contentTop - 2.29, 0.32, 0.92, 0.94, 0.19);
      for (let y = contentTop - 2.89; y > contentBottom; y -= 0.38 + layoutRandom() * 0.15) {
        textRow(rightLeft + layoutRandom() * 0.2, y, rightWidth * (0.74 + layoutRandom() * 0.24), 0.24, 0.1, 0.82, -0.08);
      }

      // Small words form the page boundary and footer, never a drawn frame.
      textRow(pageLeft + 0.24, pageBottom + 0.08, w * 0.91, 0.17, 0.13, 0.64, 0, false);
      textRow(pageLeft + 0.44, pageBottom + 0.46, w * 0.87, 0.2, 0.34, 0.7);
      const edgeRight = new THREE.Vector3(0, 1, 0), edgeUp = new THREE.Vector3(-1, 0, 0);
      for (const edgeX of [pageLeft, pageRight]) {
        for (let y = pageBottom + 0.7; y < pageTop - 0.4; y += 0.82) {
          append(state.items, nextPageWord(), center.set(edgeX, y, 0), edgeRight, edgeUp, 0.16, 0.58, 0.7);
        }
      }
      Object.assign(page.userData, {
        title: value.title, topic: value,
        setOpacity(next) {
          state.opacity = clamp(Number(next) || 0, 0, 1);
          if (state.mesh) state.mesh.material.uniforms.uOpacity.value = state.opacity;
        },
        dispose() { state.disposed = true; clearMesh(state.mesh); state.mesh = null; },
      });
      pages.push(state);
      return page;
    },
    finalize() {
      if (disposed) return network;
      clearMesh(branchMesh); branchMesh = null;
      for (const state of pages) { clearMesh(state.mesh); state.mesh = null; }
      atlas?.texture.dispose();
      atlas = makeAtlas(wordSet, maxTextureSize, anisotropy);
      branchMesh = makeBatch(branchItems, atlas, opacity, SCATTERED_COUNT);
      if (branchMesh) {
        network.add(branchMesh);
        branchBaseBounds = branchMesh.geometry.boundingBox.clone();
        if (dynamicPaths.length) {
          for (const name of ['aCenter', 'aRight', 'aUp']) branchMesh.geometry.getAttribute(name).setUsage(THREE.DynamicDrawUsage);
          for (const path of dynamicPaths) {
            path.dirty = true;
            path.translationOnly = true;
          }
        }
      }
      for (const state of pages) {
        if (state.disposed) continue;
        state.mesh = makeBatch(state.items, atlas, state.opacity);
        if (state.mesh) state.page.add(state.mesh);
      }
      network.userData.stats = {
        paths: pathCount, words: branchItems.length, pages: pages.length,
        pageWords: pages.reduce((sum, state) => sum + state.items.length, 0), atlas: [atlas.width, atlas.height],
      };
      return network;
    },
    setSwimTime(time) {
      if (branchMesh) branchMesh.material.uniforms.uSwimTime.value = time;
    },
    setHoveredBranch(branchId) {
      if (branchMesh) branchMesh.material.uniforms.uHoveredBranch.value = branchId;
    },
    // Call after scene.updateMatrixWorld(true). Offsets are anchor-local, so
    // position, rotation and scale all move the attached vessel endpoints.
    updateEndpoints() {
      if (disposed || !branchMesh || !dynamicPaths.length) return network;
      const geometry = branchMesh.geometry;
      const centers = geometry.getAttribute('aCenter'), rights = geometry.getAttribute('aRight'), ups = geometry.getAttribute('aUp');
      centers.clearUpdateRanges(); rights.clearUpdateRanges(); ups.clearUpdateRanges();
      networkInverse.copy(network.matrixWorld).invert();
      let changed = false, basisChanged = false, maxDisplacement = 0;
      for (const path of dynamicPaths) {
        if (path.startAnchor) startTarget.copy(path.startOffset).applyMatrix4(path.startAnchor.matrixWorld).applyMatrix4(networkInverse);
        else startTarget.copy(path.startPoint);
        if (path.endAnchor) endTarget.copy(path.endOffset).applyMatrix4(path.endAnchor.matrixWorld).applyMatrix4(networkInverse);
        else endTarget.copy(path.endPoint);
        startDelta.subVectors(startTarget, path.startPoint);
        endDelta.subVectors(endTarget, path.endPoint);
        maxDisplacement = Math.max(maxDisplacement, startDelta.length(), endDelta.length());
        if (!path.dirty && startDelta.distanceToSquared(path.lastStartDelta) < 1e-12 && endDelta.distanceToSquared(path.lastEndDelta) < 1e-12) continue;
        deltaDifference.subVectors(endDelta, startDelta);
        // Endpoints on the same moving school normally share one translation.
        // Their orientation stays intact; allow only transform roundoff here.
        const translationOnly = deltaDifference.lengthSq() < 1e-20;
        const updateBasis = !translationOnly || !path.translationOnly;
        for (let i = 0; i < path.count; i++) {
          const itemIndex = path.start + i, item = branchItems[itemIndex], t = path.progress[i];
          if (translationOnly) {
            centers.setXYZ(itemIndex, item.position[0] + startDelta.x,
              item.position[1] + startDelta.y, item.position[2] + startDelta.z);
            // Restore the original basis after a preceding endpoint deformation.
            if (updateBasis) {
              rights.setXYZ(itemIndex, ...item.right);
              ups.setXYZ(itemIndex, ...item.up);
            }
            continue;
          }
          const blend = t * t * (3 - 2 * t);
          movedCenter.fromArray(item.position).addScaledVector(startDelta, 1 - blend).addScaledVector(endDelta, blend);
          baseDirection.fromArray(item.right);
          movedDirection.copy(baseDirection).addScaledVector(deltaDifference, 6 * t * (1 - t) / path.total);
          if (movedDirection.lengthSq() < 1e-10) movedDirection.copy(baseDirection);
          else movedDirection.normalize();
          directionRotation.setFromUnitVectors(baseDirection, movedDirection);
          movedUp.fromArray(item.up).applyQuaternion(directionRotation).normalize();
          centers.setXYZ(itemIndex, movedCenter.x, movedCenter.y, movedCenter.z);
          rights.setXYZ(itemIndex, movedDirection.x, movedDirection.y, movedDirection.z);
          ups.setXYZ(itemIndex, movedUp.x, movedUp.y, movedUp.z);
        }
        const firstComponent = path.start * 3, componentCount = path.count * 3;
        centers.addUpdateRange(firstComponent, componentCount);
        if (updateBasis) {
          rights.addUpdateRange(firstComponent, componentCount);
          ups.addUpdateRange(firstComponent, componentCount);
          basisChanged = true;
        }
        path.translationOnly = translationOnly;
        path.lastStartDelta.copy(startDelta); path.lastEndDelta.copy(endDelta); path.dirty = false;
        changed = true;
      }
      if (changed) {
        centers.needsUpdate = true;
        if (basisChanged) { rights.needsUpdate = true; ups.needsUpdate = true; }
        geometry.boundingBox.copy(branchBaseBounds).expandByScalar(maxDisplacement);
        geometry.boundingBox.getBoundingSphere(geometry.boundingSphere);
      }
      return network;
    },
    setOpacity(next) {
      opacity = clamp(Number(next) || 0, 0, 1);
      if (branchMesh) branchMesh.material.uniforms.uOpacity.value = opacity;
    },
    dispose() {
      if (disposed) return;
      disposed = true; clearMesh(branchMesh); branchMesh = null;
      for (const state of pages) { state.disposed = true; clearMesh(state.mesh); state.mesh = null; }
      atlas?.texture.dispose(); branchItems.length = 0; dynamicPaths.length = 0; branchBaseBounds = null; wordSet.clear();
    },
  });
  return network;
}

export default createWordNetwork;
