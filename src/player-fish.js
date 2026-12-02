import { Vector3 } from 'three';

const SIGHT_DISTANCE = 5.4;
const PATROL_SECONDS = 7;
const angleDelta = (target, current) => Math.atan2(Math.sin(target - current), Math.cos(target - current));

export function createPlayerFishMotion({ fish, center, candidates, phase }) {
  const position = fish.position;
  const destination = new Vector3();
  const ahead = new Vector3();
  const neighbor = new Vector3();
  let age = 0;
  let schoolmate = null;
  let side = 1;
  let settled = false;

  // Sweep around the discussion, through both depth bands. The path is
  // independent of stance and doesn't consult a shoal until it passes nearby.
  function patrol(time, target) {
    const progress = Math.min(time / PATROL_SECONDS, 1);
    const outer = (1 + Math.cos(progress * Math.PI)) * .5;
    const angle = phase + time * .66 - (1 - Math.exp(-time * .4)) * .75;
    target.set(
      Math.cos(angle) * (15.3 + outer * 25) + Math.sin(time * 1.1) * .75,
      Math.sin(angle) * (9.5 + outer * 13) + Math.sin(time * .58) * .7,
      5.5 + outer * 12 + Math.sin(angle * 2) * .8,
    ).add(center);
  }

  function noticeNearbyShoal() {
    let nearest = SIGHT_DISTANCE ** 2;
    for (const candidate of candidates) {
      for (const other of [candidate.actor.fish, ...candidate.actor.followers]) {
        if (!other.visible) continue;
        neighbor.copy(other.position).add(candidate.school.root.position);
        const distance = position.distanceToSquared(neighbor);
        if (distance >= nearest) continue;
        nearest = distance;
        schoolmate = candidate;
      }
    }
    if (!schoolmate) return;
    const leader = schoolmate.actor.fish;
    const heading = leader.rotation.z;
    neighbor.copy(position).sub(leader.position).sub(schoolmate.school.root.position);
    side = Math.sign(neighbor.y * Math.cos(heading) - neighbor.x * Math.sin(heading)) || 1;
  }

  patrol(0, position);
  patrol(.05, ahead);
  fish.rotation.z = Math.atan2(ahead.y - position.y, ahead.x - position.x);

  return {
    get settled() { return settled; },
    get joinedShoal() { return settled ? schoolmate : null; },
    update(delta) {
      age += delta;
      let heading;
      if (schoolmate) {
        const { school, actor } = schoolmate;
        const direction = actor.fish.rotation.z;
        const along = -1.2 + .16 * Math.sin(age * 1.1);
        const across = side * (1.9 + .13 * Math.cos(age * .9));
        const cos = Math.cos(direction), sin = Math.sin(direction);
        destination.set(cos * along - sin * across, sin * along + cos * across, .16 * Math.sin(age * .83));
        destination.add(actor.fish.position).add(school.root.position);
        const distance = position.distanceTo(destination);
        const approach = Math.min(1, Math.max(0, (distance - .35) / 2.3));
        const toward = Math.atan2(destination.y - position.y, destination.x - position.x);
        heading = direction + angleDelta(toward, direction) * approach;
        position.lerp(destination, 1 - Math.exp(-delta * 3.4));
        if (distance < .85) settled = true;
      } else {
        patrol(age, position);
        patrol(age + .05, ahead);
        heading = Math.atan2(ahead.y - position.y, ahead.x - position.x);
        noticeNearbyShoal();
      }
      fish.rotation.z += angleDelta(heading, fish.rotation.z) * (1 - Math.exp(-delta * 5));
    },
  };
}
