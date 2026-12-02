// Adapted from the original MIT-licensed ascii-sharks person material.
/** One shared, hand-drawn seated pose, sampled into the same ASCII cell material as the fish. */

// Back-to-front anatomy. The gaps between the forearm, torso and bent legs remain transparent.
export const PERSON_PARTS = [
  { shade: .27, path: 'M -.17 .29 C -.12 .12 -.01 -.05 .09 -.10 C .17 -.14 .21 -.07 .19 .04 L .15 .29 C .15 .34 .22 .36 .25 .39 L .24 .42 L .07 .42 C .02 .40 .04 .33 .04 .28 L .02 .13 L -.10 .34 Z' },
  { shade: .47, path: 'M -.16 -.23 C -.23 -.20 -.29 -.11 -.32 .04 C -.35 .18 -.33 .29 -.26 .34 C -.21 .38 -.12 .37 -.05 .33 L .02 .23 C -.06 .15 -.11 .06 -.12 -.04 L -.10 -.16 Z' },
  { shade: .60, path: 'M -.22 .30 C -.16 .20 -.05 -.01 .08 -.13 C .13 -.18 .21 -.17 .25 -.10 C .29 -.04 .26 .02 .22 .07 L .04 .31 C -.03 .39 -.15 .40 -.22 .35 Z' },
  { shade: .44, path: 'M .19 -.09 C .24 -.11 .28 -.05 .28 .02 L .26 .30 C .26 .34 .30 .36 .36 .38 C .40 .40 .40 .43 .36 .44 L .19 .44 C .14 .43 .13 .39 .15 .34 L .16 .12 L .15 .01 Z' },
  { shade: .50, path: 'M -.17 -.26 L -.07 -.21 L -.09 -.09 L -.21 -.12 Z' },
  { shade: .77, path: 'M -0.11548 -0.31 C -0.12172 -0.39 -0.0718 -0.44 -0.02812 -0.42 C 0.01556 -0.4 0.053 -0.34 0.06548 -0.27 L 0.0842 -0.24 L 0.06548 -0.21 C 0.06548 -0.16 0.03428 -0.13 0.00308 -0.15 C -0.0406 -0.16 -0.08428 -0.2 -0.09676 -0.25 Z' },
  { shade: .31, path: 'M -0.11548 -0.3 C -0.1342 -0.37 -0.09676 -0.43 -0.05308 -0.44 C -0.02188 -0.44 0.00932 -0.42 0.02804 -0.38 C -0.02812 -0.39 -0.05932 -0.34 -0.05932 -0.27 L -0.08428 -0.22 C -0.103 -0.24 -0.11548 -0.27 -0.11548 -0.3 Z' },
  { shade: .82, path: 'M -.19 -.16 C -.15 -.18 -.12 -.14 -.10 -.10 L -.01 .06 C .01 .09 .03 .09 .06 .06 L .19 -.05 C .21 -.07 .24 -.06 .25 -.03 C .26 .00 .23 .03 .21 .05 L .08 .17 C .03 .21 -.03 .20 -.06 .15 L -.22 -.08 C -.24 -.12 -.23 -.15 -.19 -.16 Z' },
  { shade: .67, path: 'M .18 -.05 C .20 -.08 .22 -.09 .25 -.07 L .29 -.02 L .29 .03 L .27 .05 L .24 .00 L .22 .03 L .20 .01 Z' },
];

function polygon(path) {
  const tokens = path.match(/[MLCZ]|[-+]?(?:\d*\.)?\d+/g);
  const points = [];
  let i = 0, current = [0, 0];
  const point = () => [Number(tokens[i++]), Number(tokens[i++])];
  while (i < tokens.length) {
    const command = tokens[i++];
    if (command === 'M' || command === 'L') { current = point(); points.push(current); }
    if (command === 'C') {
      const start = current, a = point(), b = point(), end = point();
      for (let n = 1; n <= 14; n++) {
        const t = n / 14, s = 1 - t;
        points.push([s*s*s*start[0]+3*s*s*t*a[0]+3*s*t*t*b[0]+t*t*t*end[0], s*s*s*start[1]+3*s*s*t*a[1]+3*s*t*t*b[1]+t*t*t*end[1]]);
      }
      current = end;
    }
  }
  return points;
}
const parts = PERSON_PARTS.map(part => ({ ...part, points: polygon(part.path) }));
function inside(x, y, points) {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i], [bx, by] = points[j];
    if ((ay > y) !== (by > y) && x < (bx-ax)*(y-ay)/(by-ay)+ax) hit = !hit;
  }
  return hit;
}
export const noise = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
export const PERSON_CELL_WIDTH = 1 / 62;
export const PERSON_CELL_HEIGHT = PERSON_CELL_WIDTH * 1.45;
export function createPersonCells() {
  const cells = [];
  for (let row = -20; row <= 20; row++) {
    for (let col = -24; col <= 25; col++) {
      const x = col * PERSON_CELL_WIDTH, y = row * PERSON_CELL_HEIGHT;
      let shade;
      for (const part of parts) if (inside(x, y, part.points)) shade = part.shade;
      if (shade === undefined) continue;
      const key = (row + 21) * 64 + col + 25;
      // The large tonal areas describe anatomy; small variations keep a pixel mosaic surface.
      cells.push({ x, y, key, shade: shade + (noise(key) - .5) * .22 });
    }
  }
  return cells;
}

const ACCENTS = ['#e0892c', '#e03a32', '#b44ae0', '#33c8cc', '#3cb54a', '#3150e8', '#d9c14a'];
const GLYPHS = ':;t%SX8#@';
export function cellMaterial(cell, time) {
  const tick = Math.floor(time * 2.4 + noise(cell.key + 70) * 9);
  const roll = noise(cell.key + tick * 137);
  const shimmer = Math.sin(time * 1.3 + cell.key * 1.7) * 9;
  const level = Math.round(Math.max(25, Math.min(220, 29 + cell.shade * 178 + shimmer)));
  return {
    background: `rgb(${Math.round(level * .92)},${Math.round(level * .97)},${Math.min(255, level + 8)})`,
    color: roll < .07 ? ACCENTS[cell.key % ACCENTS.length] : roll < .12 ? '#ffffff' : '#15171d',
    glyph: GLYPHS[Math.floor(noise(cell.key + Math.floor(time * .8 + noise(cell.key) * 8) * 31) * GLYPHS.length)],
  };
}
