// Classic silhouette adapted from the original MIT-licensed ascii-sharks
// reference. See vendor/ASCII-FISH-LICENSE.txt.
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export function classicHalfWidth(s) {
  if (s < 0.13) return 0.09 * Math.pow(Math.sin(((s / 0.13) * Math.PI) / 2), 0.95);
  if (s < 0.3) {
    const t = clamp((s - 0.13) / (0.3 - 0.13), 0, 1);
    return 0.09 + 0.016 * (t * t * (3 - 2 * t));
  }
  if (s < 0.84) return 0.019 + 0.087 * Math.pow(1 - (s - 0.3) / 0.54, 1.25);
  const k = (s - 0.84) / 0.16;
  return 0.019 * (1 - k) + 0.012 * Math.sin(k * Math.PI);
}

function inTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const negative = d1 < 0 || d2 < 0 || d3 < 0;
  const positive = d1 > 0 || d2 > 0 || d3 > 0;
  return !(negative && positive);
}

function writeHit(hit, flag, shade, glyph) {
  hit.hitFlag = flag;
  hit.hitShade = shade;
  hit.hitGlyph = glyph;
  return true;
}

/** Sample the blue reference's classic shark in normalized body coordinates.
 * s runs snout to tail. Positive v follows the original right-fin convention.
 */
export function sampleClassicShape(s, v, normalX, normalY, phase, turn, hit) {
  if (!(s >= 0 && s <= 1) || !Number.isFinite(v)) return false;
  const distance = Math.abs(v);
  const halfWidth = classicHalfWidth(s);
  if (distance <= halfWidth) {
    const across = distance / (halfWidth || 1);
    const facing = (normalX * -0.6 + normalY * -0.8) * across;
    let shade = 0.58 - across * across * 0.42 + facing * 0.26;
    if (s > 0.33 && s < 0.47 && across < 0.3) return writeHit(hit, 4, 1, '@');
    if (s > 0.71 && s < 0.76 && across < 0.4) shade = Math.max(shade, 0.82);
    else if (s > 0.1 && s < 0.14 && across > 0.6) return writeHit(hit, 5, 0, 'o');
    else if (s > 0.19 && s < 0.29 && across > 0.58) {
      const stripe = Math.floor((s - 0.19) / (0.29 - 0.19) * 5);
      if (stripe % 2 === 0) shade *= 0.45;
    } else if (s < 0.05) shade = Math.max(shade, 0.7);
    return writeHit(hit, 1, shade, 'S');
  }

  if (s >= 0.15 && s <= 0.55) {
    const bank = clamp(turn * 0.45, -0.35, 0.35);
    const flex = 1 + 0.06 * Math.sin(phase * 0.5);
    const tip = 0.26 * flex * (v >= 0 ? 1 - bank : 1 + bank);
    const notch = 0.43 + (0.55 - 0.43) * 0.33;
    if (distance <= tip && inTriangle(s, distance, 0.15, 0, 0.43, 0, 0.55, tip)
      && !inTriangle(s, distance, 0.43, 0, notch, tip * 0.55, 0.55, tip)) {
      return writeHit(hit, 3, 0.38 + 0.22 * (1 - clamp(distance / tip, 0, 1)), '%');
    }
  }
  const pelvic = s >= 0.57 && s <= 0.69 && inTriangle(s, distance, 0.57, 0, 0.65, 0, 0.69, 0.085);
  const tail = s >= 0.86 && inTriangle(s, distance, 0.86, 0, 0.95, 0, 1, 0.085);
  return (pelvic || tail) && writeHit(hit, 3, 0.36, '%');
}
