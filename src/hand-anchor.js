const PALM_LANDMARKS = [0, 5, 9, 13, 17];
const FINGERS = [['index', 5], ['middle', 9], ['ring', 13], ['little', 17]];
const TIPS = { thumb: 4, index: 8, middle: 12, ring: 16, little: 20 };
const POSE_HOLD_MS = 100;

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
}

function palmCenter(landmarks) {
  const center = { x: 0, y: 0, z: 0 };
  for (const index of PALM_LANDMARKS) {
    const { x, y, z = 0 } = landmarks[index];
    center.x += x / PALM_LANDMARKS.length;
    center.y += y / PALM_LANDMARKS.length;
    center.z += z / PALM_LANDMARKS.length;
  }
  return center;
}

function fingerExtended(landmarks, base) {
  const [joint, middle, distal, tip] = landmarks.slice(base, base + 4);
  const length = distance(joint, middle) + distance(middle, distal) + distance(distal, tip);
  const wrist = landmarks[0];
  // Joint geometry works for fingers pointing in any direction on the screen.
  return length > .001 && distance(joint, tip) >= length * .88 &&
    distance(wrist, tip) >= distance(wrist, middle) + length * .09;
}

function thumbExtended(landmarks, palm) {
  const [, , joint, distal, tip] = landmarks;
  const length = distance(joint, distal) + distance(distal, tip);
  const palmWidth = distance(landmarks[5], landmarks[17]);
  return length > .001 && distance(joint, tip) >= length * .88 &&
    distance(landmarks[5], tip) >= palmWidth * .56 &&
    distance(palm, tip) >= distance(palm, distal) + length * .10;
}

function chooseAnchor(landmarks, palm) {
  let extended;
  for (const [finger, base] of FINGERS) {
    if (!fingerExtended(landmarks, base)) continue;
    if (extended) return 'palm';
    extended = finger;
  }
  if (extended) return extended;
  return thumbExtended(landmarks, palm) ? 'thumb' : 'palm';
}

export function createHandAnchorTracker() {
  let anchor;
  let pendingAnchor;
  let pendingSince = 0;

  function reset() {
    anchor = undefined;
    pendingAnchor = undefined;
    pendingSince = 0;
  }

  function update(landmarks, time) {
    if (landmarks?.length !== 21 || !Number.isFinite(time) ||
        landmarks.some(point => !Number.isFinite(point?.x) || !Number.isFinite(point?.y))) {
      reset();
      return null;
    }
    const palm = palmCenter(landmarks);
    const desired = chooseAnchor(landmarks, palm);
    if (!anchor || desired === anchor) {
      anchor = desired;
      pendingAnchor = undefined;
    } else if (desired !== pendingAnchor) {
      pendingAnchor = desired;
      pendingSince = time;
    } else if (time - pendingSince >= POSE_HOLD_MS) {
      anchor = desired;
      pendingAnchor = undefined;
    }

    const point = anchor === 'palm' ? palm : landmarks[TIPS[anchor]];
    return { point: { x: 1 - point.x, y: point.y }, anchor };
  }

  return { update, reset };
}
