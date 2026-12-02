// Loose schools in community-local coordinates. No rendering state
// lives here; callers may pause a school simply by not advancing update().
const TAU = Math.PI * 2;
const SEPARATION = 0.48;
const LEADER_CLEARANCE = 0.56;
const MAX_RADIUS = 3;
const POPULATION_LIMIT = 64;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const angleDifference = (target, current) => Math.atan2(Math.sin(target - current), Math.cos(target - current));

function randomGenerator(seed) {
  let state = finite(seed, 1) >>> 0;
  return () => {
    state += 0x6D2B79F5;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function createFlockMotion(count = 11, seed = 1) {
  const size = Math.max(0, Math.floor(finite(count, 11)));
  const random = randomGenerator(seed);
  const positions = Array.from({ length: size }, () => ({ x: 0, y: 0, z: 0 }));
  const headings = Array(size).fill(0);
  const groupPhase = random() * TAU;
  const followers = [];
  for (let index = 0; index < size; index++) {
    let along = 0, across = 0, bestClearance = -Infinity;
    // Draw a different loose footprint for each school. Keep the first well
    // spaced point, with a bounded fallback for densely packed counts.
    for (let attempt = 0; attempt < 40; attempt++) {
      const x = (random() - 0.5) * 3.2 - 0.62;
      const y = (random() - 0.5) * 2.7;
      let clearance = Math.hypot(x, y);
      for (const other of followers) clearance = Math.min(clearance, Math.hypot(x - other.along, y - other.across));
      if (clearance > bestClearance) {
        along = x; across = y; bestClearance = clearance;
      }
      if (clearance >= 0.69) break;
    }
    followers.push({
      along, across, depth: (random() - 0.5) * 0.9,
      phase: random() * TAU, rate: 0.43 + random() * 0.57,
      driftPhase: random() * TAU, driftRate: 0.16 + random() * 0.28,
      alongDrift: 0.31 + random() * 0.24, acrossDrift: 0.27 + random() * 0.25,
      response: 2.2 + random() * 1.5, turnResponse: 3.3 + random() * 1.9,
      targetX: 0, targetY: 0,
    });
  }
  let initialized = false, lastAge = 0, frameHeading = 0;

  const controller = {
    positions,
    headings,
    update(center, heading, age, delta, immediate = false) {
      const cx = finite(center?.x), cy = finite(center?.y), cz = finite(center?.z);
      const direction = finite(heading, frameHeading), now = finite(age, lastAge);
      const dt = clamp(finite(delta), 0, 0.1);
      const reset = immediate || !initialized;
      if (!reset && !dt) return controller;
      frameHeading = reset ? direction : frameHeading + angleDifference(direction, frameHeading) * (1 - Math.exp(-dt * 5));
      const forwardX = Math.cos(frameHeading), forwardY = Math.sin(frameHeading);
      const swell = Math.sin(now * 0.29 + groupPhase);
      for (let i = 0; i < size; i++) {
        const follower = followers[i];
        const phase = now * follower.rate + follower.phase;
        const drift = now * follower.driftRate + follower.driftPhase;
        const along = follower.along * (1 + 0.12 * swell) + Math.sin(phase) * follower.alongDrift + Math.cos(drift) * 0.17;
        const across = follower.across * (1 - 0.10 * swell) + Math.cos(phase * 0.83 + follower.driftPhase) * follower.acrossDrift + Math.sin(drift) * 0.19;
        const targetX = cx + forwardX * along - forwardY * across;
        const targetY = cy + forwardY * along + forwardX * across;
        const targetZ = cz + follower.depth + Math.sin(drift + phase * 0.31) * 0.32;
        const blend = reset ? 1 : 1 - Math.exp(-dt * follower.response);
        const position = positions[i];
        position.x += (targetX - position.x) * blend;
        position.y += (targetY - position.y) * blend;
        position.z += (targetZ - position.z) * blend;
        // Follow the direction of this fish's own drift, without letting a
        // local course correction turn it away from the group.
        let targetHeading = direction + Math.sin(phase * 0.71) * 0.13;
        const dx = targetX - follower.targetX, dy = targetY - follower.targetY;
        if (!reset && dx * dx + dy * dy > 1e-8) {
          targetHeading = direction + clamp(angleDifference(Math.atan2(dy, dx), direction), -0.5, 0.5);
        }
        follower.targetX = targetX; follower.targetY = targetY;
        headings[i] = reset ? targetHeading
          : headings[i] + angleDifference(targetHeading, headings[i]) * (1 - Math.exp(-dt * follower.turnResponse));
      }

      // Resolve the small compressions caused by independent lag and turns.
      // Planar clearance keeps two nearby fish apart even if their z differs.
      // The leader is an immovable obstacle and never gets pushed by followers.
      for (let pass = 0; pass < 6; pass++) {
        for (let i = 0; i < size; i++) {
          const a = positions[i];
          for (let j = i + 1; j < size; j++) {
            const b = positions[j];
            let dx = b.x - a.x, dy = b.y - a.y;
            const distance2 = dx * dx + dy * dy;
            if (distance2 >= SEPARATION * SEPARATION) continue;
            let distance = Math.sqrt(distance2);
            if (distance < 1e-8) {
              const escape = followers[i].phase + followers[j].phase + (i + j) * 1.37;
              dx = Math.cos(escape); dy = Math.sin(escape); distance = 0;
            } else { dx /= distance; dy /= distance; }
            const push = (SEPARATION - distance) * 0.5;
            a.x -= dx * push; a.y -= dy * push;
            b.x += dx * push; b.y += dy * push;
          }
        }
        for (let i = 0; i < size; i++) {
          const position = positions[i];
          let dx = position.x - cx, dy = position.y - cy;
          const dz = position.z - cz;
          const distance = Math.hypot(dx, dy);
          if (distance < LEADER_CLEARANCE) {
            if (distance < 1e-8) { dx = -forwardX; dy = -forwardY; }
            else { dx /= distance; dy /= distance; }
            position.x = cx + dx * LEADER_CLEARANCE;
            position.y = cy + dy * LEADER_CLEARANCE;
          }
          const radius = Math.hypot(position.x - cx, position.y - cy, dz);
          if (radius > MAX_RADIUS) {
            const shrink = MAX_RADIUS / radius;
            position.x = cx + (position.x - cx) * shrink;
            position.y = cy + (position.y - cy) * shrink;
            position.z = cz + dz * shrink;
          }
        }
      }
      initialized = true; lastAge = now;
      return controller;
    },
  };
  return controller;
}

/** The counted fish beyond the original interactive school. */
export function createPopulationMotion(seed = 1) {
  const random = randomGenerator(seed);
  const phase = random() * TAU;
  const positions = [];
  const headings = [];
  const offsets = [];
  return {
    positions,
    headings,
    update(center, heading, age, count) {
      const size = clamp(Math.floor(finite(count)), 0, POPULATION_LIMIT);
      const forwardX = Math.cos(heading), forwardY = Math.sin(heading);
      const swell = 1 + Math.sin(age * .36 + phase) * .08;
      for (let index = positions.length; index < size; index++) {
        positions.push({ x: 0, y: 0, z: 0 });
      }
      for (let index = offsets.length; index < size; index++) {
        const angle = phase + index * GOLDEN_ANGLE + (random() - .5) * .28;
        const radius = 1.95 + Math.sqrt(index) * .35 + random() * .2;
        offsets.push({
          along: Math.cos(angle) * radius * 1.22 - .65,
          across: Math.sin(angle) * radius * .94,
          depth: (random() - .5) * 1.25,
          phase: random() * TAU,
          rate: .37 + random() * .55,
        });
      }
      positions.length = headings.length = size;
      for (let index = 0; index < size; index++) {
        const offset = offsets[index];
        const wave = age * offset.rate + offset.phase;
        const along = offset.along * swell + Math.sin(wave) * .31;
        const across = offset.across / swell + Math.cos(wave * .81) * .35;
        const position = positions[index];
        position.x = center.x + forwardX * along - forwardY * across;
        position.y = center.y + forwardY * along + forwardX * across;
        position.z = center.z + offset.depth + Math.sin(wave * .51) * .25;
        headings[index] = heading + Math.cos(wave) * .17;
      }
    },
  };
}
