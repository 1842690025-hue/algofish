import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createFish, stanceFishOptions } from './fish.js?v=10';
import { AsciiFishLayer } from './ascii-fish-layer.js?v=12';
import { createWordNetwork } from './word-network.js?v=13';
import { canvasPixelRatio } from './canvas-resolution.js';
import { TOPICS, topicForPage } from './topics.js?v=10';
import { communities } from './data.js';
import { commentForAvatar } from './stance-comments.js?v=13';
import { CellReveal } from './cell-reveal.js?v=8';
import { createWorldFrameBudget } from './world-frame-budget.js';
import { assignedAvatarFiles, assignedPortraitCount, canRevealPortrait, hasAssignedPortrait, portraitForIdentity } from './avatar-portraits.js?v=5';
import { setBuiltInAvatarSource } from './avatar-assets.js';
import { createFishRoute } from './fish-roaming.js';
import { createFlockMotion, createPopulationMotion } from './fish-flocking.js?v=2';
import { PopulationFishLayer } from './population-fish-layer.js?v=1';
import { createPlayerFishMotion } from './player-fish.js?v=1';
import { createShoalOpinionFeed, createVisitorOpinions, opinionAvatar } from './visitor-opinions.js?v=5';
import { hasRegisteredVisitorFish, onVisitorFishCounts, refreshVisitorFish, registerVisitorFish } from './visitor-fish.js?v=1';

const $ = id => document.getElementById(id);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const state = { mode: 'world', community: null, member: null, page: null, shoal: null, tween: null, reveal: null, profile: null, records: [], frame: 0 };
const clock = new THREE.Clock();
const allFish = [], schools = [], webNodes = [], hitPeople = [];
const populationEntries = [];
const shoalsByTopic = new Map();
const keys = new Set();
const orbitPointers = new Set();
const visitorHistory = new Map();
let renderer, scene, camera, controls, relationshipLayer, starField, fishLayer, populationLayer, wordNetwork, cellReveal, hoverId = '', travel = 0;
let playerFish, interactionAudio;
let opinionComposerOpen = false;
const worldFrameBudget = createWorldFrameBudget();
let pointerBranch = null, focusedBranch = null, highlightedBranch = null;
let branchCount = 0;
let nextAutoOrbitAt = 0, orbitPhase = 0;
let entrance = null;
const orbitOffset = new THREE.Vector3();
const orbitAngles = new THREE.Spherical();
const overviewTarget = new THREE.Vector3(0, -1, -24);
const overviewPosition = () => new THREE.Vector3(17, 29, innerWidth < 700 ? 390 : 181);
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const projectedBranchPoint = new THREE.Vector3();
const arrowTip = new THREE.Vector3(), arrowTail = new THREE.Vector3();
const shoalShift = new THREE.Vector3();
const shoalFront = new THREE.Vector3(0, 0, 1);
const shoalView = new THREE.Vector3();
const shoalRight = new THREE.Vector3();
const shoalUp = new THREE.Vector3();
const shoalFishOffset = new THREE.Vector3();
const followShift = new THREE.Vector3();
const opinionScreenPosition = new THREE.Vector3();
const positions = [[-58, 20, 6], [56, 16, -28], [4, -37, 15], [-18, -4, -85]];
const pagePositions = [[-36, 20, -11], [36, 12, -18], [1, -28, -15]];
const waterColors = ['#4b9dff', '#ff665e'];
const BASE_FISH_SIZE = .038;
const FISH_ZOOM_SECONDS = .8;
const SCATTER_BACKDROP_INTERVAL = 1 / 12;
const COMPOSER_BACKDROP_INTERVAL = 1 / 24;
const BUILT_IN_PORTRAITS_PER_SHOAL = 20;
const FLOCK_SIZE = 12;
const VISITOR_REFRESH_MS = 25000;
const AUTO_ORBIT_DELAY_MS = 5000;
const AUTO_ORBIT_RAMP_MS = 600;
const AUTO_ORBIT_SPEED = (2 * Math.PI / 60) * .22 * 1.21;
const ENTRANCE_SECONDS = 6;
const ENTRANCE_SPEED_SCALE = 1.2;
const ENTRANCE_DISTANCE_SCALE = .72;
const PORTRAIT_ENTRANCE_DISTANCE_SCALE = .78;
const ENTRANCE_TARGET_DROP = 11;

function seeded(seed) {
  let n = seed >>> 0;
  return () => { n = Math.imul(n ^ n >>> 15, 1 | n); n ^= n + Math.imul(n ^ n >>> 7, 61 | n); return ((n ^ n >>> 14) >>> 0) / 4294967296; };
}

function record(text) {
  state.records.push(text);
}

function textTexture(lines, { width = 512, height = 256, accent = '#8fa5b8', page = false } = {}) {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (page) {
    ctx.fillStyle = 'rgba(5,8,12,0.88)'; ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#647080'; ctx.lineWidth = 2; ctx.strokeRect(2, 2, width - 4, height - 4);
    ctx.strokeStyle = '#303b46';
    for (let j = 0; j < 4; j++) { ctx.beginPath(); ctx.moveTo(28, 130 + j * 23); ctx.lineTo(width - 30 - j * 24, 130 + j * 23); ctx.stroke(); }
  }
  ctx.textBaseline = 'middle';
  lines.forEach((text, i) => {
    ctx.font = `${i ? 24 : 22}px ui-monospace, "PingFang SC", sans-serif`;
    ctx.fillStyle = i ? '#cbd2d8' : accent;
    ctx.fillText(text, 26, 38 + i * 44);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function sprite(texture, width, height, opacity = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, opacity, depthWrite: false }));
  s.scale.set(width, height, 1); return s;
}

function createNetwork() {
  const r = seeded(14291), verts = [], colors = [], joints = [];
  const color = new THREE.Color();
  function addSegment(a, b, strength) {
    verts.push(...a.toArray(), ...b.toArray());
    color.setRGB(strength * .79, strength * .87, strength);
    colors.push(color.r, color.g, color.b, color.r, color.g, color.b);
  }
  function branch(start, direction, length, depth, strength, topicIndex) {
    const end = start.clone().addScaledVector(direction, length);
    const mid = start.clone().lerp(end, .5).add(new THREE.Vector3((r() - .5) * length * .55, (r() - .5) * length * .65, (r() - .5) * length * .65));
    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    const points = curve.getPoints(9);
    wordNetwork.userData.addPath(points, topicIndex, { density: .9, scale: depth === 0 ? .76 : .96 });
    for (let i = 1; i < points.length; i++) addSegment(points[i - 1], points[i], strength);
    joints.push(...end.toArray());
    if (depth > 0) for (let i = 0; i < 2; i++) {
      const offset = new THREE.Vector3((r() - .5) * 1.7, (r() - .5) * 1.6, (r() - .5) * 1.7);
      branch(end, direction.clone().multiplyScalar(.7).add(offset).normalize(), length * (.54 + r() * .15), depth - 1, strength * .82, topicIndex);
    }
  }
  positions.forEach((p, index) => {
    const start = new THREE.Vector3(...p).add(new THREE.Vector3(0, 0, -22));
    joints.push(...start.toArray());
    for (let j = 0; j < 5; j++) {
      const angle = j / 5 * Math.PI * 2 + index * .4;
      branch(start, new THREE.Vector3(Math.cos(angle), Math.sin(angle), (r() - .5) * 1.5).normalize(), 37 + r() * 30, 2, .31, (index + j) % TOPICS.length);
    }
  });
  for (let a = 0; a < positions.length; a++) for (let b = a + 1; b < positions.length; b++) {
    const from = new THREE.Vector3(...positions[a]).add(new THREE.Vector3(0, 0, -15));
    const to = new THREE.Vector3(...positions[b]).add(new THREE.Vector3(0, 0, -15));
    for (let j = 0; j < 4; j++) {
      const mid = from.clone().lerp(to, .5).add(new THREE.Vector3((r() - .5) * 15, 12 + j * 6, -12 - j * 4));
      const pts = new THREE.QuadraticBezierCurve3(from, mid, to).getPoints(25);
      wordNetwork.userData.addPath(pts, (a + b + j) % TOPICS.length, { density: .75, scale: .8 });
      for (let k = 1; k < pts.length; k++) addSegment(pts[k - 1], pts[k], .23);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  scene.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: .055, depthWrite: false })));
  const ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.Float32BufferAttribute(joints, 3));
  scene.add(new THREE.Points(ng, new THREE.PointsMaterial({ color: '#82919f', size: .35, transparent: true, opacity: .48, sizeAttenuation: true, depthWrite: false })));
  const dust = [];
  for (let i = 0; i < 2400; i++) dust.push((r() - .5) * 490, (r() - .5) * 290, (r() - .5) * 430);
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(dust, 3));
  starField = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#6e7a87', size: .15, transparent: true, opacity: .38, depthWrite: false }));
  scene.add(starField);
}

function createSchools() {
  const hitMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  communities.forEach((community, index) => {
    const root = new THREE.Group(); root.position.set(...positions[index]); scene.add(root);
    const members = community.members.map((member, j) => {
      const pageIndex = Math.floor(j / 2), lane = j % 2, topic = topicForPage(index, pageIndex);
      const fishOptions = { ...stanceFishOptions(lane, topic.streams[lane]), size: BASE_FISH_SIZE };
      const fish = createFish({ ...fishOptions, seed: index * 20 + j + 100 });
      const route = createFishRoute(pagePositions[pageIndex], index, pageIndex, lane);
      const motion = route(0, new THREE.Vector3()), ahead = route(.05, new THREE.Vector3());
      fish.position.copy(motion); fish.rotation.z = Math.atan2(ahead.y - motion.y, ahead.x - motion.x);
      root.add(fish); allFish.push(fish);
      const hit = new THREE.Mesh(new THREE.SphereGeometry(.3, 10, 8), hitMaterial);
      hit.position.copy(fish.position); hit.userData = { kind: 'member', index, memberIndex: j, fish }; root.add(hit); hitPeople.push(hit);
      fish.userData.hitTarget = hit;
      const flockMotion = createFlockMotion(FLOCK_SIZE - 1, index * 37 + j * 11 + 301);
      flockMotion.update(fish.position, fish.rotation.z, 0, 0, true);
      const followers = flockMotion.positions.map((position, k) => {
        const follower = createFish({ ...fishOptions, seed: index * 1000 + j * 31 + k + 500 });
        follower.position.copy(position); follower.rotation.z = flockMotion.headings[k];
        follower.userData.hitTarget = hit;
        root.add(follower); allFish.push(follower);
        return follower;
      });
      const data = { ...member, stance: topic.streams[lane][0], tags: topic.streams[lane] };
      const population = { motion: createPopulationMotion(index * 179 + j * 131 + 401), origin: root.position, lane, opacity: 0, target: hit.userData };
      const actor = { data, fish, followers, flockMotion, hit, index: j, pageIndex, lane, topic, dissolve: 0, route, routeTime: 0, motion, ahead,
        population, visitorsHere: 0, totalVisitors: 0 };
      const key = shoalKey(actor);
      if (!shoalsByTopic.has(key)) shoalsByTopic.set(key, []);
      shoalsByTopic.get(key).push(actor);
      populationEntries.push(population);
      return actor;
    });
    const pages = pagePositions.map((p, j) => {
      const topic = topicForPage(index, j);
      const s = wordNetwork.userData.addPage({ position: new THREE.Vector3(...p), topic, width: 17, height: 8.5, seed: index * 7 + j + 50 });
      s.position.set(...p); Object.assign(s.userData, { kind: 'page', index, pageIndex: j, title: topic.title, topic, fade: .6 }); root.add(s);
      const hit = new THREE.Mesh(new THREE.PlaneGeometry(19, 11), hitMaterial);
      hit.material = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
      hit.userData = { kind: 'page', index, pageIndex: j, title: topic.title, page: s }; s.add(hit); webNodes.push(hit);
      return s;
    });
    members.forEach(m => {
      const page = pages[m.pageIndex], side = m.lane ? 1 : -1;
      const a = page.position.clone().add(new THREE.Vector3(side * 7.8, m.lane ? -.6 : .8, .1));
      const branchTip = new THREE.Object3D();
      branchTip.name = 'word-branch-tip';
      branchTip.position.set(side * 23, m.lane ? -13 : 13, -7);
      page.add(branchTip);
      const b = branchTip.position.clone().add(page.position);
      const firstBend = a.clone().add(new THREE.Vector3(side * 5, side * -3.8, 4.5));
      const lastBend = b.clone().add(new THREE.Vector3(-side * 4, side * -3.5, -1.8));
      const curve = new THREE.CubicBezierCurve3(a, firstBend, lastBend, b);
      m.branchPoints = curve.getPoints(56);
      m.branchId = ++branchCount;
      m.branchTarget = { kind: 'branch', index, memberIndex: m.index };
      m.arrow = createBranchArrow(m, branchTip, index);
      const worldPoints = m.branchPoints.map(point => point.clone().add(root.position));
      wordNetwork.userData.addPath(worldPoints, m.topic, { streamIndex: m.lane, color: waterColors[m.lane], density: 1.9, scale: .9, tubeRadius: .38,
        branchId: m.branchId,
        startAnchor: page, startOffset: [side * 7.8, m.lane ? -.6 : .8, .1], endAnchor: branchTip, endOffset: [0, 0, 0] });
      for (const fish of [m.fish, ...m.followers]) Object.assign(fish.userData, { topic: m.topic, page, lane: m.lane });
    });
    schools.push({ root, members, pages, community, index });
    const button = document.createElement('button'); button.type = 'button'; button.className = 'cluster-link'; button.dataset.community = community.id;
    button.setAttribute('aria-label', `观察${community.name}鱼群`); button.style.setProperty('--group-color', community.accent); button.textContent = `0${index + 1}`;
    button.addEventListener('click', () => selectCommunity(index)); $('community-list').append(button);
  });
}

function shoalKey(actor) {
  return `${actor.topic.id}:${actor.lane}`;
}

function setPopulationTitle(button, actor) {
  if (!button) return;
  const label = button.getAttribute('aria-label');
  button.title = actor.totalVisitors ? `${label} · ${actor.totalVisitors} 位访客加入` : label;
}

function applyVisitorCounts(counts) {
  for (const [key, actors] of shoalsByTopic) {
    const total = counts.get(key) ?? 0;
    // A repeated topic page represents the same population, not another set of visitors.
    const share = Math.floor(total / actors.length);
    const remainder = total % actors.length;
    actors.forEach((actor, index) => {
      actor.visitorsHere = share + (index < remainder ? 1 : 0);
      actor.totalVisitors = total;
      setPopulationTitle(actor.arrow.button, actor);
    });
  }
  if (state.mode === 'school') {
    const nav = $('member-list');
    schools[state.community].members.forEach((actor, i) => setPopulationTitle(nav?.children[i], actor));
  }
}

function syncVisitorFish() {
  if (document.hidden) return;
  void registerVisitorFish(playerFish?.profile);
  void refreshVisitorFish();
}

function populationCount(actor, ownActor, focused) {
  const total = Math.max(0, actor.visitorsHere - Number(actor === ownActor));
  const compact = innerWidth < 700;
  const exact = focused ? (compact ? 15 : 24) : compact ? 6 : 10;
  const limit = focused ? (compact ? 36 : 64) : compact ? 12 : 24;
  if (total <= exact) return total;
  return Math.min(limit, Math.floor(exact + Math.log2(total / exact) * (focused ? 7 : 4)));
}

function updateBranchHighlight() {
  const next = pointerBranch ?? focusedBranch;
  if (next === highlightedBranch) return;
  highlightedBranch?.arrow.button.classList.remove('is-highlighted');
  next?.arrow.button.classList.add('is-highlighted');
  wordNetwork.userData.setHoveredBranch(next?.branchId ?? 0);
  highlightedBranch = next;
}

function setPointerBranch(actor) {
  pointerBranch = actor;
  updateBranchHighlight();
}

function createBranchArrow(actor, anchor, schoolIndex) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'branch-arrow';
  button.hidden = true;
  const label = `前往${actor.topic.title}${actor.lane ? '热水鱼群' : '冷水鱼群'}`;
  button.setAttribute('aria-label', label);
  button.title = label;
  button.style.setProperty('--branch-color', waterColors[actor.lane]);
  const glyphs = document.createElement('span');
  glyphs.className = 'branch-arrow-glyphs';
  glyphs.setAttribute('aria-hidden', 'true');
  for (const character of Array.from(actor.topic.streams[actor.lane].join('')).slice(0, 7)) {
    const glyph = document.createElement('span');
    glyph.textContent = character;
    glyphs.append(glyph);
  }
  button.append(glyphs);
  button.addEventListener('pointerenter', event => {
    if (event.pointerType !== 'touch') setPointerBranch(actor);
  });
  button.addEventListener('pointerleave', () => {
    if (pointerBranch === actor) setPointerBranch(null);
  });
  button.addEventListener('focus', () => {
    if (button.matches(':focus-visible')) {
      focusedBranch = actor;
      updateBranchHighlight();
    }
  });
  button.addEventListener('blur', () => {
    if (focusedBranch !== actor) return;
    focusedBranch = null;
    updateBranchHighlight();
  });
  button.addEventListener('click', event => focusShoal(schoolIndex, actor.index, event));
  $('branch-arrows').append(button);
  return { button, anchor, tail: actor.branchPoints.at(-4) };
}

function positionBranchArrows() {
  const layer = $('branch-arrows');
  layer.hidden = renderer.domElement.inert || state.mode === 'person';
  if (layer.hidden) {
    focusedBranch = null;
    setPointerBranch(null);
    return;
  }
  const width = renderer.domElement.clientWidth, height = renderer.domElement.clientHeight;
  for (const { root, members } of schools) for (const { arrow } of members) {
    const { button, anchor, tail } = arrow;
    arrowTip.setFromMatrixPosition(anchor.matrixWorld).project(camera);
    const x = (arrowTip.x + 1) * width * .5, y = (1 - arrowTip.y) * height * .5;
    button.hidden = Math.abs(arrowTip.z) > 1 || !Number.isFinite(x + y)
      || x < 10 || x > width - 10 || y < 10 || y > height - 10;
    if (button.hidden) continue;
    arrowTail.copy(tail).applyMatrix4(root.matrixWorld).project(camera);
    const dx = (arrowTip.x - arrowTail.x) * width, dy = (arrowTail.y - arrowTip.y) * height;
    const angle = Math.atan2(dy, dx);
    const scale = THREE.MathUtils.clamp(.53 + Math.hypot(dx, dy) / 37, .60, 1);
    button.style.setProperty('--branch-angle', `${angle}rad`);
    button.style.setProperty('--branch-scale', scale.toFixed(2));
    const offset = 10 * scale;
    button.style.transform = `translate3d(${x + offset * Math.cos(angle)}px,${y + offset * Math.sin(angle)}px,0) translate(-50%,-50%)`;
  }
}

function createPlayerFish(profile) {
  if (!profile?.words?.length) return;
  const { topicId, lane, words } = profile;
  const candidates = schools.flatMap(school => school.members
    .filter(actor => actor.topic.id === topicId && actor.lane === lane)
    .map(actor => ({ school, actor })));
  if (!candidates.length) return;
  const { school, actor } = candidates[0];
  const center = school.pages[actor.pageIndex].position.clone().add(school.root.position);
  const fish = createFish({ ...stanceFishOptions(lane, words), size: BASE_FISH_SIZE, seed: `${topicId}-player`, readableWords: true });
  const phase = (school.index * 1.4 + actor.pageIndex * 2.1 + .5) % (Math.PI * 2);
  const motion = createPlayerFishMotion({ fish, center, candidates, phase });
  playerFish = { fish, motion, profile, populationActor: actor, trackedPosition: fish.position.clone(), started: false };
  scene.add(fish); allFish.push(fish);
}

function historyForShoal(shoal) {
  if (!visitorHistory.has(shoal)) {
    visitorHistory.set(shoal, { ids: new Set(), avatars: new Set() });
  }
  return visitorHistory.get(shoal);
}

function canRevealBuiltIn(shoal, visitors, identity) {
  return hasAssignedPortrait(shoal, identity)
    || (assignedPortraitCount(shoal) < BUILT_IN_PORTRAITS_PER_SHOAL
      && canRevealPortrait(shoal, identity, visitors.reservedAvatars));
}

function attachPlayerOpinion(owner, opinion) {
  const shoal = `${opinion.topicId}:${opinion.lane}`;
  if (state.reveal?.shoal === shoal) state.reveal.visitors.addLocal(opinion);
  const portrait = opinionAvatar(opinion);
  if (!owner || owner !== playerFish || !portrait) return;
  owner.opinion = opinion;
  if (!owner.marker) {
    const marker = document.createElement('button');
    marker.type = 'button';
    marker.className = 'player-opinion-marker';
    marker.setAttribute('aria-label', '查看我的观点');
    marker.setAttribute('aria-controls', 'comment-panel');
    marker.title = '查看我的观点';
    marker.hidden = true;
    Object.assign(marker.style, {
      position: 'absolute', top: '0', left: '0', width: '32px', height: '32px', display: 'grid',
      placeItems: 'center', border: '0', padding: '0', borderRadius: '50%', background: 'transparent', pointerEvents: 'auto',
    });
    const image = document.createElement('img');
    image.alt = '';
    Object.assign(image.style, {
      width: '20px', height: '20px', border: `1px solid ${waterColors[owner.profile.lane]}`,
      borderRadius: '50%', objectFit: 'cover', background: '#020408',
    });
    marker.append(image);
    marker.addEventListener('click', event => {
      const joined = owner.motion.joinedShoal;
      if (owner !== playerFish || !joined) return;
      interactionAudio?.pulse('comment', event);
      openCommentPanel(owner.opinion.nickname, owner.opinion, joined.school.pages[joined.actor.pageIndex]);
    });
    $('interface').prepend(marker);
    owner.marker = marker;
  }
  const image = owner.marker.firstElementChild;
  if (!setBuiltInAvatarSource(image, opinion.avatar)) {
    image.onerror = null;
    image.src = portrait.src;
  }
}

function positionPlayerOpinion() {
  const marker = playerFish?.marker;
  if (!marker) return;
  if (renderer.domElement.inert || state.mode === 'person' || state.mode === 'world') {
    marker.hidden = true;
    return;
  }
  // Project a point on the body so the portrait follows the actual fish.
  opinionScreenPosition.set(playerFish.fish.userData.length * .12, 0, 0)
    .applyMatrix4(playerFish.fish.matrixWorld).project(camera);
  const { x, y, z } = opinionScreenPosition;
  const screenX = (x + 1) * innerWidth * .5, screenY = (1 - y) * innerHeight * .5;
  marker.hidden = z < -1 || z > 1 || !Number.isFinite(screenX + screenY)
    || screenX < 16 || screenX > innerWidth - 16 || screenY < 16 || screenY > innerHeight - 16;
  if (!marker.hidden) marker.style.transform = `translate3d(${screenX}px,${screenY}px,0) translate(-50%,-50%)`;
}

function togglePlayerFollow() {
  if (!playerFish) return;
  if (state.mode === 'player') { home(); return; }
  clearAvatar(); state.community = null;
  playerFish.started = true;
  const target = playerFish.trackedPosition.copy(playerFish.fish.position);
  setMode('player');
  moveCamera(target.clone().add(new THREE.Vector3(0, 0, innerWidth < 700 ? 11 : 9.2)), target, 1.4);
}

function updatePlayerFish(delta) {
  if (!playerFish || renderer.domElement.inert) return;
  const { fish, motion, trackedPosition, started } = playerFish;
  if (started) {
    const wasSettled = motion.settled;
    motion.update(delta);
    if (!wasSettled && motion.settled) {
      $('player-shoal-button').hidden = false;
      interactionAudio?.pulse('shoal-joined');
    }
  }
  const following = state.mode === 'player';
  const targetSize = following && !motion.settled ? .26 : BASE_FISH_SIZE;
  const nextSize = THREE.MathUtils.damp(fish.scale.x, targetSize, 3.2, delta);
  fish.scale.setScalar(Math.abs(nextSize - targetSize) < .0001 ? targetSize : nextSize);
  if (!following) return;
  followShift.subVectors(fish.position, trackedPosition);
  trackedPosition.copy(fish.position);
  const position = state.tween?.to ?? camera.position;
  const target = state.tween?.target ?? controls.target;
  position.add(followShift); target.add(followShift);
}

function moveCamera(position, target, duration = 1.3) {
  state.tween = { from: camera.position.clone(), to: position.clone(), fromTarget: controls.target.clone(), target: target.clone(), elapsed: 0, duration: reducedMotion ? .12 : duration };
}

function clearAvatar() {
  state.page = null; state.shoal = null;
  cellReveal?.dispose(); cellReveal = null;
  if (state.reveal && state.community !== null && state.member !== null) {
    const actor = schools[state.community].members[state.member];
    actor.fish.scale.setScalar(BASE_FISH_SIZE); actor.fish.visible = true;
    actor.followers.forEach(fish => { fish.scale.setScalar(BASE_FISH_SIZE); fish.visible = true; });
    actor.dissolve = 0; actor.fish.userData.setDissolve(0);
  }
  state.reveal = null; state.profile = null;
  if (relationshipLayer) {
    relationshipLayer.children.forEach(o => { o.geometry?.dispose(); o.material?.dispose(); });
    relationshipLayer.clear();
  }
  $('avatar-button').hidden = true; $('comment-panel').hidden = true;
  state.member = null;
}

function setMode(mode) {
  state.mode = mode; document.body.dataset.mode = mode;
  const playerButton = $('player-follow-button');
  playerButton.hidden = !playerFish;
  playerButton.textContent = mode === 'player' ? '停止跟随' : '观鱼';
  playerButton.setAttribute('aria-label', mode === 'player' ? '停止跟随我的鱼' : '观察我的鱼');
  playerButton.setAttribute('aria-pressed', String(mode === 'player'));
  $('back-button').hidden = mode === 'world';
  $('selection-card').hidden = mode !== 'world' || state.community === null;
  $('avatar-button').hidden = mode !== 'person' || !state.profile;
  $('near-button').hidden = mode === 'person'; $('far-button').hidden = mode === 'person';
  controls.enabled = mode !== 'person';
  document.querySelectorAll('.cluster-link').forEach((b, i) => b.classList.toggle('is-active', i === state.community));
  let navigation = $('member-list');
  if (!navigation) {
    navigation = document.createElement('nav'); navigation.id = 'member-list'; navigation.className = 'member-list'; navigation.setAttribute('aria-label', '选择鱼群'); $('interface').append(navigation);
  }
  navigation.hidden = mode !== 'school';
  navigation.replaceChildren();
  if (mode === 'school') schools[state.community].members.forEach((m, i) => {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'cluster-link'; button.textContent = String(i + 1).padStart(2, '0'); button.setAttribute('aria-label', `选择${m.topic.title}${m.lane ? '热水鱼群' : '冷水鱼群'}`);
    setPopulationTitle(button, m);
    button.style.setProperty('--group-color', waterColors[m.lane]);
    button.addEventListener('click', event => showMember(state.community, i, event)); navigation.append(button);
  });
}

function selectCommunity(index) {
  clearAvatar(); state.community = index; setMode('world');
  const s = schools[index], center = s.root.position.clone();
  $('enter-button').disabled = false;
  moveCamera(center.clone().add(new THREE.Vector3(10, 12, innerWidth < 700 ? 160 : 94)), center);
  record(`靠近「${s.community.name}」`);
}

function enterCommunity(index = state.community) {
  if (index === null) return;
  clearAvatar(); state.community = index; setMode('school');
  const center = schools[index].root.position.clone();
  moveCamera(center.clone().add(new THREE.Vector3(1, 12, innerWidth < 700 ? 102 : 57)), center, 1.65);
  record(`进入「${schools[index].community.name}」内部，展开个体与连接`);
}

function home() {
  clearAvatar(); state.community = null; setMode('world');
  $('enter-button').disabled = true;
  moveCamera(overviewPosition(), overviewTarget);
}

function showMember(index, memberIndex, event) {
  interactionAudio?.pulse('fish-open', event);
  const s = schools[index], actor = s.members[memberIndex];
  const shoal = `${actor.topic.id}:${actor.lane}`;
  const visitors = createShoalOpinionFeed(actor.topic.id, actor.lane, historyForShoal(shoal));
  void visitors.load().catch(() => {});
  clearAvatar(); state.community = index; state.member = memberIndex;
  state.reveal = { phase: 'zoom', age: 0, profiles: new Map(), shoal, visitors, identityPrefix: `${index}:${memberIndex}:` };
  travel = 0; keys.clear(); setMode('person');
  const target = s.root.position.clone().add(actor.fish.position);
  moveCamera(target.clone().add(new THREE.Vector3(0, 0, innerWidth < 700 ? 36 : 21)), target, FISH_ZOOM_SECONDS);
  record(`放大${actor.topic.title}的字符鱼`);
}

function assignCellPortrait(reveal, actor, key, opinion) {
  const { shoal, visitors, profiles } = reveal;
  const identity = `${reveal.identityPrefix}${key}`;
  if (!opinion && !canRevealBuiltIn(shoal, visitors, identity)) return null;
  const portrait = opinion ? opinionAvatar(opinion) : portraitForIdentity(shoal, identity, visitors.reservedAvatars);
  if (portrait) profiles.set(key, {
    identity,
    alias: opinion?.nickname ?? `${actor.data.alias.split('_')[0]}_${String(key + 1).padStart(3, '0')}`,
    opinion,
  });
  return portrait;
}

function portraitForCell(reveal, actor, key) {
  const { shoal, visitors } = reveal;
  if (!visitors.canTake) return assignCellPortrait(reveal, actor, key);
  const take = () => visitors.take(assignedAvatarFiles(shoal));
  const opinion = take();
  if (opinion) return assignCellPortrait(reveal, actor, key, opinion);
  return visitors.waitForUnread().catch(() => {}).then(() => {
    if (state.reveal !== reveal) return null;
    return assignCellPortrait(reveal, actor, key, take());
  });
}

function beginCellReveal(time) {
  const reveal = state.reveal;
  const { shoal, visitors, identityPrefix, profiles } = reveal;
  const actor = schools[state.community].members[state.member];
  const capture = fishLayer.captureFish(actor.fish, time);
  if (!capture.sources.length) return;
  cellReveal = new CellReveal({
    canRevealCell: key => profiles.has(key) || visitors.canTake || canRevealBuiltIn(shoal, visitors, `${identityPrefix}${key}`),
    portraitForCell: key => portraitForCell(reveal, actor, key),
    onRevealStart: event => interactionAudio?.pulse('avatar', event),
    onReveal: key => {
      state.profile = profiles.get(key); $('avatar-button').hidden = false;
      $('comment-panel').hidden = true;
    },
    onAvatar: (key, event) => { state.profile = profiles.get(key); showComments(event); },
  });
  cellReveal.start({ ...capture, seed: state.community * 37 + state.member * 101, reducedMotion });
  actor.fish.visible = false;
  state.reveal.phase = 'blocks';
}

function commentArticle(comment, alias) {
  const article = document.createElement('article'); article.className = 'comment-item';
  if (alias) { const author = document.createElement('div'); author.className = 'comment-meta'; author.textContent = alias; article.append(author); }
  const text = document.createElement('p'); text.textContent = comment.text;
  article.append(text); return article;
}

function openCommentPanel(alias, comment, page, visitors, visitorId) {
  $('comment-author').textContent = alias;
  $('comment-list').replaceChildren(...(comment ? [commentArticle(comment)] : []));
  const link = document.createElement('button');
  link.className = 'related-link'; link.type = 'button'; link.textContent = `${page.userData.title} ↗`;
  link.addEventListener('click', event => focusPage(page, event));
  $('related-list').replaceChildren(link);
  if (visitors?.hasAfter(visitorId)) {
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'related-link';
    const label = visitorId ? '更早的访客观点' : '查看访客观点';
    next.textContent = label;
    next.addEventListener('click', async event => {
      interactionAudio?.pulse('comment', event);
      next.disabled = true;
      next.textContent = '读取观点…';
      try {
        const opinion = await visitors.getAfter(visitorId);
        if (!next.isConnected || $('comment-panel').hidden) return;
        if (opinion) openCommentPanel(opinion.nickname, opinion, page, visitors, opinion.id);
        else next.remove();
      } catch {
        next.textContent = '重试读取观点';
      } finally {
        next.disabled = false;
      }
    });
    $('related-list').append(next);
  }
  $('comment-panel').hidden = false;
  record(`阅读「${alias}」的评论`);
}

function showComments(event) {
  if (state.member === null || !state.profile) return;
  interactionAudio?.pulse('comment', event);
  const school = schools[state.community], person = state.profile;
  const actor = school.members[state.member];
  const comment = person.opinion ?? commentForAvatar(actor.topic, actor.lane, person.identity);
  openCommentPanel(person.alias, comment, school.pages[actor.pageIndex], state.reveal?.visitors, person.opinion?.id);
}

function focusPage(page, event) {
  const { index, title } = page.userData, s = schools[index];
  interactionAudio?.pulse(`node:${title}`, event);
  clearAvatar(); state.community = index; setMode('school'); state.page = page;
  $('member-list').hidden = true;
  const target = s.root.position.clone().add(page.position);
  moveCamera(target.clone().add(new THREE.Vector3(0, 1, innerWidth < 700 ? 70 : 46)), target, 1.45);
  record(`沿连接抵达「${title}」`);
}

function shoalCenter(school, actor, target) {
  target.copy(actor.fish.position);
  for (const fish of actor.followers) target.add(fish.position);
  return target.divideScalar(1 + actor.followers.length).add(school.root.position);
}

function shoalFrameDistance(school, actor, center, view = shoalFront) {
  const verticalSlope = Math.tan(THREE.MathUtils.degToRad(camera.fov * .5)) * .84;
  const horizontalSlope = verticalSlope * camera.aspect;
  const root = school.root.position;
  const localCenter = { x: center.x - root.x, y: center.y - root.y, z: center.z - root.z };
  shoalRight.crossVectors(camera.up, view).normalize();
  shoalUp.crossVectors(view, shoalRight);
  const ownFish = playerFish?.motion.joinedShoal?.actor === actor ? playerFish.fish : null;
  const members = [actor.fish, ...actor.followers];
  if (ownFish) members.push(ownFish);
  let distance = controls.minDistance + .5;
  for (const fish of members) {
    const { position } = fish;
    const frameCenter = fish === ownFish ? center : localCenter;
    shoalFishOffset.copy(position).sub(frameCenter);
    // Leave room for the fish's fins beyond its center, plus the screen margin.
    const width = (Math.abs(shoalFishOffset.dot(shoalRight)) + .25) / horizontalSlope;
    const height = (Math.abs(shoalFishOffset.dot(shoalUp)) + .25) / verticalSlope;
    distance = Math.max(distance, shoalFishOffset.dot(view) + Math.max(width, height));
  }
  for (const position of actor.population.motion.positions) {
    shoalFishOffset.copy(position).sub(localCenter);
    const width = (Math.abs(shoalFishOffset.dot(shoalRight)) + .25) / horizontalSlope;
    const height = (Math.abs(shoalFishOffset.dot(shoalUp)) + .25) / verticalSlope;
    distance = Math.max(distance, shoalFishOffset.dot(view) + Math.max(width, height));
  }
  return distance;
}

function focusShoal(index, memberIndex, event) {
  const school = schools[index], actor = school.members[memberIndex];
  interactionAudio?.pulse(actor.lane ? 'branch-red' : 'branch-blue', event);
  clearAvatar(); state.community = index; setMode('school');
  const center = shoalCenter(school, actor, new THREE.Vector3());
  const frameDistance = shoalFrameDistance(school, actor, center);
  state.shoal = { school, actor, center, frameDistance };
  $('member-list').children[memberIndex].classList.add('is-active');
  moveCamera(center.clone().add(new THREE.Vector3(0, 0, frameDistance)), center, 1.45);
  record('跟随「' + actor.topic.title + '」的' + (actor.lane ? '热水鱼群' : '冷水鱼群'));
}

function pickBranch(x, y, width, height, radius) {
  let best = null, bestDistance = radius * radius, bestDepth = 1;
  for (const school of schools) for (const actor of school.members) {
    let previousX, previousY, previousDepth;
    // Both branch anchors move with the community. Sample the same curve
    // used for the rendered words, with tolerance in CSS pixels.
    for (const point of actor.branchPoints) {
      const projected = projectedBranchPoint.copy(point).add(school.root.position).project(camera);
      const nextX = (projected.x + 1) * width * .5, nextY = (1 - projected.y) * height * .5;
      if (Math.abs(projected.z) <= 1 && Math.abs(previousDepth) <= 1) {
        const dx = nextX - previousX, dy = nextY - previousY;
        const t = THREE.MathUtils.clamp(((x - previousX) * dx + (y - previousY) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        const distance = (x - previousX - t * dx) ** 2 + (y - previousY - t * dy) ** 2;
        const depth = THREE.MathUtils.lerp(previousDepth, projected.z, t);
        if (distance < bestDistance || (distance === bestDistance && depth < bestDepth)) {
          best = actor.branchTarget; bestDistance = distance; bestDepth = depth;
        }
      }
      previousX = nextX; previousY = nextY; previousDepth = projected.z;
    }
  }
  return best;
}

function getTarget(event, forHover = false) {
  if (state.mode === 'person') return null;
  const freeView = state.mode === 'world' || state.mode === 'player';
  const rect = renderer.domElement.getBoundingClientRect();
  const x = event.clientX - rect.left, y = event.clientY - rect.top;
  if (forHover) {
    const branch = pickBranch(x, y, rect.width, rect.height, 9);
    if (branch) return branch;
  }
  const paintedFish = fishLayer?.pickFish(x, y);
  if (paintedFish) {
    const target = paintedFish.userData.hitTarget?.userData;
    if (target && (freeView || target.index === state.community)) return target;
  }
  const visitorFish = populationLayer?.pickFish(x, y);
  if (visitorFish && (freeView || visitorFish.index === state.community)) return visitorFish;
  pointer.set(x / rect.width * 2 - 1, 1 - y / rect.height * 2);
  raycaster.setFromCamera(pointer, camera);
  const objects = [...hitPeople, ...webNodes].filter(object => freeView || object.userData.index === state.community);
  const hit = raycaster.intersectObjects(objects, false)[0]?.object.userData;
  if (forHover) return hit;
  const radius = hit?.kind === 'page' ? 4 : event.pointerType === 'touch' ? 16 : 9;
  return pickBranch(x, y, rect.width, rect.height, radius) || hit;
}

function goBack(event) {
  const shoal = state.shoal;
  if (shoal) focusPage(shoal.school.pages[shoal.actor.pageIndex], event);
  else if (state.page || state.mode === 'person') enterCommunity(state.community);
  else if (state.mode !== 'world') home();
}

function postponeAutoOrbit() {
  if (renderer.domElement.inert) return;
  entrance = null;
  nextAutoOrbitAt = performance.now() + AUTO_ORBIT_DELAY_MS;
}

function orbitCamera(delta, speedScale, distance) {
  const step = AUTO_ORBIT_SPEED * delta * speedScale;
  const direction = orbitPhase + .25 * Math.sin(orbitPhase * .47);
  const pitch = Math.sin(direction);
  orbitPhase += delta * .16;
  orbitOffset.subVectors(camera.position, controls.target);
  orbitAngles.setFromVector3(orbitOffset);
  if (distance !== undefined) orbitAngles.radius = distance;
  const poleDistance = pitch < 0 ? orbitAngles.phi : Math.PI - orbitAngles.phi;
  // Ease away from the poles, where a tiny tilt could flip the view.
  orbitAngles.theta -= step * Math.cos(direction) / Math.max(.25, Math.sin(orbitAngles.phi));
  orbitAngles.phi += step * pitch * THREE.MathUtils.smoothstep(poleDistance, 0, .24);
  camera.position.copy(controls.target).add(orbitOffset.setFromSpherical(orbitAngles));
}

function updateAutoOrbit(delta) {
  if (reducedMotion || state.mode === 'person'
    || state.tween || orbitPointers.size || keys.size || travel) return;
  if (entrance) {
    entrance.elapsed += delta;
    const progress = THREE.MathUtils.smoothstep(entrance.elapsed, 0, ENTRANCE_SECONDS);
    const wideFrame = THREE.MathUtils.smoothstep(camera.aspect, 1, 1.45);
    const distanceScale = THREE.MathUtils.lerp(PORTRAIT_ENTRANCE_DISTANCE_SCALE, ENTRANCE_DISTANCE_SCALE, wideFrame);
    const distance = entrance.distance * THREE.MathUtils.lerp(1, distanceScale, progress);
    const targetY = overviewTarget.y - ENTRANCE_TARGET_DROP * progress * wideFrame;
    camera.position.y += targetY - controls.target.y;
    controls.target.y = targetY;
    orbitCamera(delta, ENTRANCE_SPEED_SCALE, distance);
    if (progress === 1) {
      entrance = null;
      nextAutoOrbitAt = performance.now() - AUTO_ORBIT_RAMP_MS;
    }
    return;
  }
  if (renderer.domElement.inert) return;
  const idleMs = performance.now() - nextAutoOrbitAt;
  if (idleMs < 0) return;
  if (pointerBranch) setPointerBranch(null);
  orbitCamera(delta, THREE.MathUtils.smoothstep(idleMs, 0, AUTO_ORBIT_RAMP_MS));
}

export function startWorldEntrance() {
  state.tween = null;
  camera.position.copy(overviewPosition());
  controls.target.copy(overviewTarget);
  controls.update();
  orbitPhase = .55;
  entrance = reducedMotion ? null : { elapsed: 0, distance: camera.position.distanceTo(controls.target) };
}

function bindUI() {
  let topicCursor = 0;
  const uploadButton = $('upload-opinion-button');
  let publishingFish;
  if (uploadButton) {
    const editor = createVisitorOpinions({
      onOpenChange(open) {
        opinionComposerOpen = open;
        if (open) { keys.clear(); travel = 0; }
      },
      onSaved(opinion) {
        attachPlayerOpinion(publishingFish, opinion);
        if (publishingFish === playerFish) uploadButton.textContent = '修改观点';
      },
    });
    uploadButton.addEventListener('click', () => {
      if (uploadButton.hidden || !playerFish?.profile.opinionRound) return;
      publishingFish = playerFish;
      editor.open(playerFish.profile);
    });
  }
  $('node-button').addEventListener('click', event => {
    const topic = TOPICS[topicCursor % TOPICS.length]; topicCursor++;
    const page = schools.flatMap(s => s.pages).find(p => p.userData.topic === topic);
    if (page) focusPage(page, event);
  });
  $('enter-button').addEventListener('click', () => enterCommunity());
  $('home-button').addEventListener('click', home);
  $('player-follow-button').addEventListener('click', togglePlayerFollow);
  $('player-shoal-button').addEventListener('click', event => {
    const owner = playerFish;
    const joined = owner?.motion.joinedShoal;
    if (!joined) return;
    focusShoal(joined.school.index, joined.actor.index, event);
    if (uploadButton) uploadButton.hidden = !owner.profile.opinionRound;
  });
  $('back-button').addEventListener('click', goBack);
  $('avatar-button').addEventListener('click', showComments);
  $('comment-close').addEventListener('click', () => { $('comment-panel').hidden = true; });
  $('near-button').addEventListener('pointerdown', e => { e.preventDefault(); travel = 1; });
  $('far-button').addEventListener('pointerdown', e => { e.preventDefault(); travel = -1; });
  window.addEventListener('pointerdown', e => { orbitPointers.add(e.pointerId); postponeAutoOrbit(); }, true);
  for (const event of ['pointerup', 'pointercancel']) {
    window.addEventListener(event, e => {
      orbitPointers.delete(e.pointerId);
      postponeAutoOrbit();
      travel = 0;
    }, true);
  }
  for (const event of ['wheel', 'click']) {
    window.addEventListener(event, postponeAutoOrbit, { capture: true, passive: true });
  }
  window.addEventListener('pointermove', () => {
    if (!entrance) postponeAutoOrbit();
  }, { capture: true, passive: true });
  window.addEventListener('blur', () => {
    keys.clear(); orbitPointers.clear(); travel = 0; postponeAutoOrbit();
    focusedBranch = null;
    setPointerBranch(null);
  });
  window.addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]')) return;
    if (['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
    postponeAutoOrbit();
    if (state.mode !== 'person' && ['w', 'a', 's', 'd', 'q', 'e', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Shift'].includes(e.key)) { keys.add(e.key.toLowerCase()); e.preventDefault(); }
    if (e.key === 'Escape') { if (!$('comment-panel').hidden) $('comment-panel').hidden = true; else goBack(e); }
  });
  window.addEventListener('keyup', e => { keys.delete(e.key.toLowerCase()); postponeAutoOrbit(); });
  let down = null, gestureBlocked = false;
  const pointers = new Set();
  renderer.domElement.addEventListener('pointerdown', e => {
    setPointerBranch(null);
    pointers.add(e.pointerId);
    if (pointers.size > 1) { down = null; gestureBlocked = true; return; }
    down = e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY, time: performance.now(), dragged: false } : null;
    renderer.domElement.focus({ preventScroll: true });
  });
  renderer.domElement.addEventListener('pointerup', e => {
    pointers.delete(e.pointerId);
    if (gestureBlocked) { down = null; if (!pointers.size) gestureBlocked = false; return; }
    if (!down || down.id !== e.pointerId || down.dragged || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7 || performance.now() - down.time > 650) { down = null; return; }
    down = null; const d = getTarget(e); if (!d) return;
    if (d.kind === 'member') showMember(d.index, d.memberIndex, e);
    if (d.kind === 'page') focusPage(d.page, e);
    if (d.kind === 'branch') focusShoal(d.index, d.memberIndex, e);
  });
  renderer.domElement.addEventListener('pointercancel', e => { pointers.delete(e.pointerId); down = null; if (!pointers.size) gestureBlocked = false; });
  renderer.domElement.addEventListener('pointermove', e => {
    if (down) {
      if (e.pointerId === down.id && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7) down.dragged = true;
      return;
    }
    const hoverInput = e.pointerType !== 'touch';
    const d = getTarget(e, hoverInput);
    if (hoverInput) setPointerBranch(d?.kind === 'branch' ? schools[d.index].members[d.memberIndex] : null);
    renderer.domElement.style.cursor = d ? 'pointer' : 'grab';
    const id = d ? `${d.kind}-${d.index}-${d.memberIndex ?? d.pageIndex ?? ''}` : '';
    if (id === hoverId) return;
    hoverId = id;
    document.body.dataset.hover = d?.kind || '';
    if (e.pointerType === 'mouse') {
      const word = d?.kind === 'page' ? d.title
        : d?.kind === 'branch' ? schools[d.index].members[d.memberIndex].data.stance : null;
      interactionAudio?.hover(word);
    }
  });
  renderer.domElement.addEventListener('pointerleave', () => {
    setPointerBranch(null);
    hoverId = '';
    document.body.dataset.hover = '';
    interactionAudio?.hover(null);
  });
}

function resize() {
  const width = window.innerWidth, height = window.innerHeight;
  const ratio = canvasPixelRatio(width, height);
  const renderRatio = canvasPixelRatio(width, height, { maxEdge: Math.min(4096, renderer.capabilities.maxTextureSize) });
  renderer.setDrawingBufferSize(width, height, renderRatio);
  camera.aspect = width / height; camera.updateProjectionMatrix();
  const size = new THREE.Vector2(); renderer.getDrawingBufferSize(size);
  allFish.forEach(f => f.userData.setViewportHeight(size.y));
  fishLayer?.resize(width, height, ratio);
  populationLayer?.resize(width, height, Math.min(ratio, 1.5));
  cellReveal?.resize(width, height, ratio);
}

function animate() {
  requestAnimationFrame(animate);
  if (document.hidden || !$('word-game').hidden) { clock.getDelta(); worldFrameBudget.reset(); return; }
  const elapsed = clock.getDelta(), delta = Math.min(elapsed, .04), time = clock.elapsedTime;
  // The camera is locked in the character cloud. Give the short scatter and
  // portrait expansion exclusive use of a frame, rather than rendering the
  // entire world behind them. Do not accumulate a large catch-up step.
  if (cellReveal?.transitioning) {
    worldFrameBudget.reset();
    cellReveal.update(elapsed);
    state.frame++;
    return;
  }
  const worldDelta = worldFrameBudget.advance(elapsed, delta,
    cellReveal ? SCATTER_BACKDROP_INTERVAL : opinionComposerOpen ? COMPOSER_BACKDROP_INTERVAL : 0);
  const paintWorld = worldDelta !== null;
  if (cellReveal && !paintWorld) {
    cellReveal.update(elapsed);
    state.frame++;
    return;
  }
  const zoomingFish = state.reveal?.phase === 'zoom';
  if (zoomingFish) state.reveal.age += elapsed;
  if (keys.size || travel) {
    state.tween = null;
    const forward = new THREE.Vector3(); camera.getWorldDirection(forward);
    const right = forward.clone().cross(camera.up).normalize();
    const motion = new THREE.Vector3();
    if (keys.has('w') || keys.has('arrowup')) motion.add(forward);
    if (keys.has('s') || keys.has('arrowdown')) motion.sub(forward);
    if (keys.has('d') || keys.has('arrowright')) motion.add(right);
    if (keys.has('a') || keys.has('arrowleft')) motion.sub(right);
    if (keys.has('e')) motion.y += 1;
    if (keys.has('q')) motion.y -= 1;
    motion.addScaledVector(forward, travel);
    if (motion.lengthSq()) {
      if (state.shoal) state.shoal.frameDistance = null;
      motion.normalize().multiplyScalar(delta * (keys.has('shift') ? 65 : 28)); camera.position.add(motion); controls.target.add(motion);
    }
  }
  const ownActor = hasRegisteredVisitorFish(playerFish?.profile) ? playerFish.populationActor : null;
  if (paintWorld) schools.forEach(s => {
    s.root.position.y = positions[s.index][1] + (reducedMotion ? 0 : Math.sin(time * .17 + s.index) * .7);
    const inside = state.community === s.index && state.mode !== 'world';
    s.members.forEach(m => {
      const selected = state.mode === 'person' && inside && state.member === m.index;
      m.dissolve = THREE.MathUtils.damp(m.dissolve, 0, 5, worldDelta);
      m.fish.userData.setDissolve(m.dissolve);
      if (inside && state.member === m.index && zoomingFish) {
        const p = reducedMotion ? 1 : Math.min(state.reveal.age / FISH_ZOOM_SECONDS, 1);
        const ease = p * p * (3 - 2 * p);
        m.fish.scale.setScalar(BASE_FISH_SIZE + (1.05 - BASE_FISH_SIZE) * ease);
      }
      const opacity = state.shoal ? (m === state.shoal.actor ? .98 : .35)
        : state.page ? (m.pageIndex === state.page.userData.pageIndex && inside ? .98 : .1) : inside ? .98 : .82;
      m.fish.userData.setOpacity(opacity);
      if (!selected) {
        if (!reducedMotion) m.routeTime += worldDelta;
        m.route(m.routeTime, m.motion); m.route(m.routeTime + .05, m.ahead);
        m.fish.position.copy(m.motion);
        if (!reducedMotion) {
          const heading = Math.atan2(m.ahead.y - m.motion.y, m.ahead.x - m.motion.x);
          const turn = Math.atan2(Math.sin(heading - m.fish.rotation.z), Math.cos(heading - m.fish.rotation.z));
          m.fish.rotation.z += turn * (1 - Math.exp(-worldDelta * 3.5));
        }
        m.flockMotion.update(m.fish.position, m.fish.rotation.z, m.routeTime, reducedMotion ? 0 : worldDelta);
      }
      m.population.opacity = selected ? 0 : opacity;
      if (!selected && (m.visitorsHere || m.population.motion.positions.length)) {
        m.population.motion.update(m.fish.position, m.fish.rotation.z, m.routeTime,
          populationCount(m, ownActor, state.shoal?.actor === m));
      }
      m.followers.forEach((fish, k) => {
        fish.visible = !selected; fish.userData.setOpacity(opacity);
        if (!selected) {
          fish.position.copy(m.flockMotion.positions[k]);
          const turn = Math.atan2(Math.sin(m.flockMotion.headings[k] - fish.rotation.z), Math.cos(m.flockMotion.headings[k] - fish.rotation.z));
          if (!reducedMotion) fish.rotation.z += turn * (1 - Math.exp(-worldDelta * 4));
        }
      });
      m.hit.position.copy(m.fish.position);
    });
    s.pages.forEach(p => {
      const targetOpacity = state.page === p ? 1 : state.mode === 'person' ? .38 : inside ? .9 : .62;
      p.userData.fade = THREE.MathUtils.damp(p.userData.fade, targetOpacity, 3, worldDelta);
      p.userData.setOpacity?.(p.userData.fade);
    });
  });
  updatePlayerFish(cellReveal ? worldDelta : delta);
  if (state.shoal) {
    const { school, actor, center, frameDistance } = state.shoal;
    shoalCenter(school, actor, shoalShift);
    shoalShift.sub(center); center.add(shoalShift);
    const cameraPosition = state.tween?.to ?? camera.position;
    const cameraTarget = state.tween?.target ?? controls.target;
    cameraPosition.add(shoalShift);
    cameraTarget.add(shoalShift);
    if (frameDistance !== null) {
      shoalView.subVectors(cameraPosition, cameraTarget).normalize();
      const required = shoalFrameDistance(school, actor, center, shoalView);
      const distance = Math.max(required, THREE.MathUtils.damp(frameDistance, required, 3, delta));
      cameraPosition.addScaledVector(shoalView, distance - frameDistance);
      state.shoal.frameDistance = distance;
    }
  }
  if (state.tween) {
    const tw = state.tween; tw.elapsed += zoomingFish ? elapsed : delta;
    let p = Math.min(tw.elapsed / tw.duration, 1); p = p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    camera.position.lerpVectors(tw.from, tw.to, p); controls.target.lerpVectors(tw.fromTarget, tw.target, p);
    if (tw.elapsed >= tw.duration) state.tween = null;
  }
  if (paintWorld) allFish.forEach(f => { if (f.visible) f.userData.update(reducedMotion ? 0 : time); });
  updateAutoOrbit(delta);
  controls.update(delta);
  if (paintWorld) {
    webNodes.forEach(hit => hit.quaternion.copy(camera.quaternion));
    scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
    wordNetwork.userData.updateEndpoints?.();
    wordNetwork.userData.setSwimTime(reducedMotion ? 0 : time);
  }
  const previousReveal = cellReveal;
  if (zoomingFish && !state.tween) beginCellReveal(reducedMotion ? 0 : time);
  if (paintWorld || cellReveal !== previousReveal) {
    renderer.render(scene, camera);
    fishLayer.render(reducedMotion ? 0 : time);
    populationLayer.render(populationEntries, reducedMotion ? 0 : time);
  }
  state.frame++;
  if (cellReveal === previousReveal) cellReveal?.update(elapsed);
  if (paintWorld) {
    positionBranchArrows();
    positionPlayerOpinion();
  }
}

export function resetWorld(player) {
  if (playerFish) {
    const { fish } = playerFish;
    playerFish.marker?.remove();
    fish.removeFromParent();
    fish.userData.dispose();
    allFish.splice(allFish.indexOf(fish), 1);
    playerFish = null;
  }
  $('player-shoal-button').hidden = true;
  const uploadButton = $('upload-opinion-button');
  if (uploadButton) {
    uploadButton.hidden = true;
    uploadButton.textContent = '上传你的观点';
  }
  keys.clear(); orbitPointers.clear(); travel = 0;
  createPlayerFish(player);
  syncVisitorFish();
  home();
}

export function init({ player = null, audio = null } = {}) {
  interactionAudio = audio;
  scene = new THREE.Scene(); scene.background = new THREE.Color('#020408'); scene.fog = new THREE.FogExp2('#020408', .0031);
  camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, .1, 1000); camera.position.copy(overviewPosition());
  renderer = new THREE.WebGLRenderer({ canvas: $('world'), antialias: true, powerPreference: 'high-performance', alpha: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.tabIndex = 0; renderer.domElement.setAttribute('aria-label', '可探索的立体网络与字符鱼；也可使用左侧鱼群导航和操作按钮。');
  controls = new OrbitControls(camera, renderer.domElement); controls.target.copy(overviewTarget); controls.enableDamping = true; controls.dampingFactor = .065;
  controls.minDistance = 7; controls.maxDistance = 520; controls.rotateSpeed = .55; controls.zoomSpeed = .7; controls.panSpeed = .6;
  controls.zoomToCursor = true;
  controls.addEventListener('start', () => {
    state.tween = null;
    if (state.shoal) state.shoal.frameDistance = null;
  });
  relationshipLayer = new THREE.Group(); scene.add(relationshipLayer);
  const { maxTextureSize, getMaxAnisotropy } = renderer.capabilities;
  wordNetwork = createWordNetwork({ topics: TOPICS, seed: 14291, maxTextureSize, anisotropy: getMaxAnisotropy() });
  scene.add(wordNetwork);
  createNetwork(); createSchools(); createPlayerFish(player);
  wordNetwork.userData.finalize();
  fishLayer = new AsciiFishLayer({ camera, fish: allFish });
  populationLayer = new PopulationFishLayer({ camera });
  bindUI(); resize(); setMode('world');
  onVisitorFishCounts(applyVisitorCounts);
  syncVisitorFish();
  window.setInterval(syncVisitorFish, VISITOR_REFRESH_MS);
  window.addEventListener('online', syncVisitorFish);
  document.addEventListener('visibilitychange', syncVisitorFish);
  window.addEventListener('resize', resize);
  record('进入海域；本次探索从这里开始');
  animate();
}
