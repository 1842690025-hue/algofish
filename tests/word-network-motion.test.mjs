import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from '../vendor/three.module.js';
import { TOPICS, topicForPage } from '../src/topics.js';

// The browser resolves this bare import with its import map; Node uses the
// same checked-in Three.js module without requiring a server or dependency.
const source = (await readFile(new URL('../src/word-network.js', import.meta.url), 'utf8'))
  .replace("'three'", JSON.stringify(new URL('../vendor/three.module.js', import.meta.url).href));
const { createWordNetwork } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

function setup(t) {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement() {
    return { getContext: () => ({
      measureText: word => ({ width: Array.from(word).length * 48 }),
      setTransform() {}, fillText() {},
    }) };
  } };
  t.after(() => { globalThis.document = previousDocument; });
  const scene = new THREE.Scene();
  const network = createWordNetwork({ topics: TOPICS, maxTextureSize: 4096 });
  scene.add(network);
  t.after(() => network.userData.dispose());
  return { scene, network };
}

function attributes(network) {
  const geometry = network.children.find(child => child.name === 'instanced-word-fibres').geometry;
  return { geometry, centers: geometry.getAttribute('aCenter'), rights: geometry.getAttribute('aRight'), ups: geometry.getAttribute('aUp') };
}

function straightPath(t) {
  const fixture = setup(t), { scene, network } = fixture;
  const root = new THREE.Group(), start = new THREE.Object3D(), end = new THREE.Object3D();
  start.position.set(-1, 0, 0); end.position.set(20, -1, 0);
  root.add(start, end); scene.add(root);
  network.userData.addPath([[0, 0, 0], [20, 0, 0]], TOPICS[0], {
    density: 3, scale: .4, streamIndex: 0, startAnchor: start, startOffset: [1, 0, 0],
    endAnchor: end, endOffset: [0, 1, 0],
  });
  network.userData.finalize();
  const attrs = attributes(network);
  const base = Object.fromEntries(['centers', 'rights', 'ups'].map(key => [key, attrs[key].array.slice()]));
  const first = 252; // The unchanged scattered glyphs precede dynamic paths.
  const update = () => { scene.updateMatrixWorld(true); network.userData.updateEndpoints(); };
  return { ...fixture, ...attrs, root, start, end, base, first, update };
}

function near(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < 5e-6, `${message}: ${actual} versus ${expected}`);
}

function expectOriginalDeformation(f) {
  const inverse = f.network.matrixWorld.clone().invert();
  const a = new THREE.Vector3(1, 0, 0).applyMatrix4(f.start.matrixWorld).applyMatrix4(inverse);
  const b = new THREE.Vector3(0, 1, 0).applyMatrix4(f.end.matrixWorld).applyMatrix4(inverse).sub(new THREE.Vector3(20, 0, 0));
  const difference = b.clone().sub(a);
  for (let index = f.first; index < f.centers.count; index++) {
    const offset = index * 3;
    const t = f.base.centers[offset] / 20, blend = t * t * (3 - 2 * t);
    const center = new THREE.Vector3().fromArray(f.base.centers, offset).addScaledVector(a, 1 - blend).addScaledVector(b, blend);
    const originalRight = new THREE.Vector3().fromArray(f.base.rights, offset);
    const right = originalRight.clone().addScaledVector(difference, 6 * t * (1 - t) / 20).normalize();
    const rotation = new THREE.Quaternion().setFromUnitVectors(originalRight, right);
    const up = new THREE.Vector3().fromArray(f.base.ups, offset).applyQuaternion(rotation).normalize();
    for (const [name, expected] of [['centers', center], ['rights', right], ['ups', up]]) {
      expected.toArray().forEach((value, component) => near(f[name].array[offset + component], value, `${name}[${offset + component}]`));
    }
  }
}

test('equal endpoint translations update centers only and preserve every word orientation', t => {
  const f = straightPath(t);
  f.root.position.set(2, 3, -4); f.update();
  assert.deepEqual(f.rights.array, f.base.rights);
  assert.deepEqual(f.ups.array, f.base.ups);
  assert.equal(f.rights.version, 0); assert.equal(f.ups.version, 0);
  assert.equal(f.rights.updateRanges.length, 0); assert.equal(f.ups.updateRanges.length, 0);
  for (let i = f.first * 3; i < f.centers.array.length; i++) near(f.centers.array[i], f.base.centers[i] + [2, 3, -4][i % 3], `center ${i}`);
  assert.deepEqual(f.centers.array.slice(0, f.first * 3), f.base.centers.slice(0, f.first * 3));
  const version = f.centers.version;
  f.update();
  assert.equal(f.centers.version, version, 'unchanged endpoints cause no upload');
  f.network.position.set(1, 2, 3); f.update();
  assert.equal(f.rights.version, 0, 'network-local coordinate conversion retains the translation path');
  expectOriginalDeformation(f);
});

test('rotation, scale and independently moved endpoints keep the original deformation', t => {
  const f = straightPath(t);
  f.root.position.set(2, 3, 1); f.root.rotation.z = .47; f.root.scale.set(1.4, .7, 1.2);
  f.update(); expectOriginalDeformation(f);
  assert.ok(f.rights.version > 0); assert.ok(f.ups.version > 0);
  f.start.position.y += 2; f.end.position.z += 3;
  f.update(); expectOriginalDeformation(f);
});

test('returning from deformation restores the basis once, then resumes center-only uploads', t => {
  const f = straightPath(t);
  f.end.position.y += 4; f.update();
  assert.notDeepEqual(f.rights.array, f.base.rights);
  f.end.position.y -= 4; f.root.position.set(1, 2, 3); f.update();
  assert.deepEqual(f.rights.array, f.base.rights); assert.deepEqual(f.ups.array, f.base.ups);
  const rightVersion = f.rights.version, upVersion = f.ups.version;
  f.root.position.y += 1; f.update();
  assert.equal(f.rights.version, rightVersion); assert.equal(f.ups.version, upVersion);
  expectOriginalDeformation(f);
});

test('unequal endpoint translations do not take the fast path even for tiny deformation', t => {
  const f = straightPath(t);
  f.root.position.y = 1; f.end.position.y += 1e-8; f.update();
  assert.equal(f.rights.version, 1); assert.equal(f.ups.version, 1);
  expectOriginalDeformation(f);
});

test('finalizing again resets the orientation cache after deformation', t => {
  const f = straightPath(t);
  f.end.position.z = 4; f.update();
  f.end.position.z = 0;
  f.network.userData.finalize();
  Object.assign(f, attributes(f.network));
  f.root.position.set(1, 2, 3); f.update();
  assert.deepEqual(f.rights.array, f.base.rights); assert.deepEqual(f.ups.array, f.base.ups);
  assert.equal(f.rights.version, 0); assert.equal(f.ups.version, 0);
});

test('all 24 real school branches use one third of attribute writes and no per-word quaternion work', t => {
  const { scene, network } = setup(t);
  const origins = [[-58, 20, 6], [56, 16, -28], [4, -37, 15], [-18, -4, -85]];
  const pagePositions = [[-36, 20, -11], [36, 12, -18], [1, -28, -15]], roots = [];
  for (let schoolIndex = 0; schoolIndex < origins.length; schoolIndex++) {
    const root = new THREE.Group(); root.position.fromArray(origins[schoolIndex]); scene.add(root); roots.push(root);
    for (let pageIndex = 0; pageIndex < pagePositions.length; pageIndex++) {
      const page = new THREE.Group(); page.position.fromArray(pagePositions[pageIndex]); root.add(page);
      for (const lane of [0, 1]) {
        const side = lane ? 1 : -1, tip = new THREE.Object3D();
        tip.position.set(side * 23, lane ? -13 : 13, -7); page.add(tip);
        const a = page.position.clone().add(new THREE.Vector3(side * 7.8, lane ? -.6 : .8, .1));
        const b = tip.position.clone().add(page.position);
        const curve = new THREE.CubicBezierCurve3(a,
          a.clone().add(new THREE.Vector3(side * 5, side * -3.8, 4.5)),
          b.clone().add(new THREE.Vector3(-side * 4, side * -3.5, -1.8)), b);
        network.userData.addPath(curve.getPoints(56).map(point => point.add(root.position)), topicForPage(schoolIndex, pageIndex), {
          streamIndex: lane, density: 1.9, scale: .9, tubeRadius: .38,
          startAnchor: page, startOffset: [side * 7.8, lane ? -.6 : .8, .1], endAnchor: tip,
        });
      }
    }
  }
  network.userData.finalize();
  const { centers, rights, ups } = attributes(network), words = centers.count - 252;
  const counter = { centers: 0, rights: 0, ups: 0, quaternion: 0 };
  for (const [name, attribute] of Object.entries({ centers, rights, ups })) {
    const original = attribute.setXYZ;
    t.mock.method(attribute, 'setXYZ', function (...args) { counter[name]++; return original.apply(this, args); });
  }
  const originalRotation = THREE.Quaternion.prototype.setFromUnitVectors;
  t.mock.method(THREE.Quaternion.prototype, 'setFromUnitVectors', function (...args) {
    counter.quaternion++; return originalRotation.apply(this, args);
  });
  roots.forEach((root, i) => { root.position.y = origins[i][1] + Math.sin(2 * .17 + i) * .7; });
  scene.updateMatrixWorld(true); network.userData.updateEndpoints();
  assert.equal(network.userData.stats.paths, 24);
  assert.deepEqual(counter, { centers: words, rights: 0, ups: 0, quaternion: 0 });
  assert.equal(centers.updateRanges.reduce((sum, range) => sum + range.count, 0), words * 3);
  assert.equal(rights.updateRanges.length, 0); assert.equal(ups.updateRanges.length, 0);
  t.diagnostic(`${words} dynamic words: ${words} versus ${words * 3} attribute writes; 0 versus ${words} quaternion rotations; ${words * 12} versus ${words * 36} upload bytes per frame`);
});
