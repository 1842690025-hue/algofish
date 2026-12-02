// Body-space swimming shared by the ASCII rasterizer and the vessel endpoint.
export const SPINE_NODES = 21;
export const MASK_START = 0.105;
export const MASK_SPAN = 0.79;
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const fract = value => value - Math.floor(value);

function phaseFor(data, time) {
  const seed = Number(data.seed) || 0;
  const frequency = 3.6 + fract(Math.sin(seed * 12.9898 + 78.233) * 43758.5453) * 0.5;
  return (Number(time) || 0) * frequency + fract(seed * 0.61803398875) * Math.PI * 2;
}

/** s=0 is the snout, s=1 the full reference tail; target may be a Vector3. */
export function swimPoint(s, data, time, turnRate = 0, target = { x: 0, y: 0, z: 0 }) {
  const along = clamp(Number(s) || 0, 0, 1);
  const length = Math.max(0.0001, Number(data.length) || 8) / (data.maskSpan ?? MASK_SPAN);
  const strength = clamp(Number(data.swimStrength ?? 1) || 0, 0, 1.4);
  const amplitude = length * 0.05 * (0.1 + 0.9 * Math.pow(along, 1.8)) * strength;
  const wave = amplitude * Math.sin(phaseFor(data, time) - along * 5.2);
  // A restrained bend lets the trailing body lag behind a turn.
  const bend = length * clamp(Number(turnRate) || 0, -1.6, 1.6) * 0.035
    * (along * along - (data.maskStart ?? MASK_START) ** 2);
  target.x = length * (0.5 - along);
  target.y = wave + bend;
  target.z = 0;
  return target;
}

/** Fill head-to-tail xyz triples, including any spine beyond the visible mask. */
export function fillSwimSpine(buffer, data, time, turnRate = 0) {
  if (!buffer || buffer.length < SPINE_NODES * 3) throw new RangeError('Swimming spine buffer is too short');
  const point = { x: 0, y: 0, z: 0 };
  data.phase = phaseFor(data, time);
  for (let i = 0; i < SPINE_NODES; i++) {
    swimPoint(i / (SPINE_NODES - 1), data, time, turnRate, point);
    buffer[i * 3] = point.x; buffer[i * 3 + 1] = point.y; buffer[i * 3 + 2] = point.z;
  }
  return buffer;
}
