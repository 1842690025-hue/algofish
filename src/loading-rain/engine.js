// A deterministic, DOM-free character field engine. Time is measured in seconds.
const TAU = Math.PI * 2;
const clamp = (n, a = 0, b = 1) => Math.max(a, Math.min(b, n));
const fract = n => n - Math.floor(n);
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, t) => { const n = clamp((t - a) / (b - a)); return n * n * (3 - 2 * n); };
const hash = (x, y = 0, z = 0) => fract(Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123);
function noise(x, y, z = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = fract(x), fy = fract(y), fz = fract(z);
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  return mix(mix(mix(hash(ix, iy, iz), hash(ix + 1, iy, iz), u), mix(hash(ix, iy + 1, iz), hash(ix + 1, iy + 1, iz), u), v), mix(mix(hash(ix, iy, iz + 1), hash(ix + 1, iy, iz + 1), u), mix(hash(ix, iy + 1, iz + 1), hash(ix + 1, iy + 1, iz + 1), u), v), w);
}
function fbm(x, y, z) {
  return noise(x, y, z) * .57 + noise(x * 2.04 + 12.3, y * 2.04 + 7.1, z * 1.7) * .28 + noise(x * 4.13, y * 4.13, z * 2.2) * .15;
}
const FONT = {
  A: ['01110','10001','10001','11111','10001','10001','10001'],
  S: ['01111','10000','10000','01110','00001','00001','11110'],
  C: ['01111','10000','10000','10000','10000','10000','01111'],
  I: ['11111','00100','00100','00100','00100','00100','11111'],
  M: ['10001','11011','10101','10101','10001','10001','10001'],
  O: ['01110','10001','10001','10001','10001','10001','01110'],
  T: ['11111','00100','00100','00100','00100','00100','00100'],
  N: ['10001','11001','11001','10101','10011','10011','10001']
};
function wordPixel(word, x, y) {
  if (y < 0 || y >= 7 || x < 0 || x >= word.length * 6 - 1) return false;
  const letter = Math.floor(x / 6), column = Math.floor(x % 6);
  return column < 5 && FONT[word[letter]][Math.floor(y)][column] === '1';
}

export function generateFrame(effect = 'noise', cols = 112, rows = 52, time = 0, options = {}) {
  cols = Math.max(1, Math.floor(Number(cols) || 112));
  rows = Math.max(1, Math.floor(Number(rows) || 52));
  time = Number.isFinite(time) ? time : 0;
  const density = clamp(Number(options.density) || 1, .5, 1.5);
  const scale = clamp(Number(options.scale) || 1, .5, 1.5);
  const alphabet = Array.from(options.characters || ' .,:;i1tfLCG08@');
  const count = cols * rows;
  const chars = Array(count).fill(' '), levels = new Float32Array(count), hues = new Float32Array(count);
  const put = (i, value, hue = 0, character) => {
    const bright = clamp(value * density);
    if (bright < .065) return;
    levels[i] = bright;
    hues[i] = fract(hue);
    const index = Math.max(1, Math.min(alphabet.length - 1, Math.floor(bright * (alphabet.length - 1))));
    chars[i] = character ?? alphabet[index] ?? alphabet[0];
  };

  if (effect === 'torus') {
    const depth = new Float32Array(count).fill(-Infinity);
    const ax = time * .48 + .5, ay = time * .31, az = time * .18;
    const cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay), cz = Math.cos(az), sz = Math.sin(az);
    const rotate = (x, y, z) => {
      const y1 = y * cx - z * sx, z1 = y * sx + z * cx;
      const x2 = x * cy + z1 * sy, z2 = -x * sy + z1 * cy;
      return [x2 * cz - y1 * sz, x2 * sz + y1 * cz, z2];
    };
    for (let a = 0; a < TAU; a += .045) {
      const ca = Math.cos(a), sa = Math.sin(a);
      for (let b = 0; b < TAU; b += .035) {
        const cb = Math.cos(b), sb = Math.sin(b), radius = 1.15 + .48 * cb;
        const [x,y,z] = rotate(radius * ca, .48 * sb, radius * sa);
        const [nx,ny,nz] = rotate(cb * ca, sb, cb * sa);
        const perspective = 3.9 / (4.8 + z);
        const unit = Math.min(rows * .25, cols * .56 * .25) * scale;
        const px = Math.round(cols * .5 + x * unit * perspective / .56);
        const py = Math.round(rows * .5 + y * unit * perspective);
        if (px < 0 || px >= cols || py < 0 || py >= rows) continue;
        const i = py * cols + px;
        if (-z <= depth[i]) continue;
        depth[i] = -z;
        const diffuse = clamp(nx * -.38 + ny * -.55 + nz * -.72);
        const rim = Math.pow(1 - Math.abs(nz), 2) * .2;
        put(i, .12 + diffuse * .78 + rim, .04 + .12 * (ny + 1));
      }
    }
    return { chars, levels, hues };
  }

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col;
      const x = (col - cols * .5) * .56 / (rows * .5 * scale);
      const y = (row - rows * .5) / (rows * .5 * scale);
      if (effect === 'rain') {
        const lane = Math.floor(col / Math.max(1, Math.round(scale)));
        if (hash(lane, 47) > .61 * density) continue;
        const length = (7 + hash(lane, 22) * 17) * scale;
        const period = rows + length * 2;
        const speed = 6 + hash(lane, 8) * 12;
        let value = 0, dist = 0;
        for (let trail = 0; trail < 2; trail++) {
          const head = fract((time * speed + hash(lane, trail + 10) * period) / period) * period - length;
          const d = head - row;
          const v = d >= 0 && d < length ? Math.pow(1 - d / length, 1.7) : 0;
          if (v > value) { value = v; dist = d; }
        }
        const letter = alphabet[Math.min(alphabet.length - 1, 1 + Math.floor(hash(lane, row, Math.floor(time * 2 + hash(lane) * 10)) * (alphabet.length - 1)))];
        put(i, value * (dist < 1.2 ? 1 : .8), dist < 1.2 ? .08 : .21, letter);
      } else if (effect === 'waves') {
        const ox = x + .1 * Math.sin(time * .3), oy = y + .08 * Math.cos(time * .4);
        const distance = Math.hypot(ox, oy);
        const angle = Math.atan2(oy, ox);
        const phase = distance * 19 - time * 3.1 + .55 * Math.sin(angle * 4 + time * .4);
        const ring = Math.pow(.5 + .5 * Math.cos(phase), 7);
        const envelope = smooth(.04, .22, distance) * (1 - smooth(.8, 1.8, distance));
        put(i, ring * envelope * (.75 + .2 * Math.sin(angle * 2 - time)), distance * .13);
      } else if (effect === 'fire') {
        const height = 1 - row / Math.max(rows - 1, 1);
        const wind = .1 * Math.sin(height * 7 - time * 1.4);
        const n = fbm(x * 3.3 + wind, height * 3.8 + time * 1.7, time * .3);
        const n2 = noise(x * 7, height * 9 + time * 3, 1);
        const shape = Math.pow(Math.max(0, 1 - Math.abs(x + wind) / (.96 - height * .62)), .65);
        const flame = clamp((shape * 1.1 + n * .82 - height * 1.4 - .27) * 2.2);
        put(i, flame * (.73 + .27 * n2), .05 + (1 - flame) * .14 + height * .04);
      } else if (effect === 'type') {
        const unit = Math.max(.75, Math.min(cols / 44, rows / 24)) * scale;
        const shift = Math.sin(time * .9 + col * .055) * .24;
        const yy = (row - rows * .5) / unit + 8.2 + shift;
        const word = yy < 7.7 ? 'ASCII' : 'MOTION';
        const wy = yy < 7.7 ? yy : yy - 9;
        const xx = (col - cols * .5) / unit + (word.length * 6 - 1) * .5;
        const on = wordPixel(word, xx, wy);
        if (on) {
          const scan = .75 + .18 * Math.sin(col * .11 - time * 1.6) + .07 * Math.sin(row * .8 + time);
          put(i, scan, .06 + row / rows * .16);
        }
      } else {
        // Domain-warped islands: slowly breathing clouds with fine contour edges.
        const drift = time * .12;
        const warpX = noise(x * 1.15 + 3, y * 1.15, drift) - .5;
        const warpY = noise(x * 1.15, y * 1.15 + 8, drift) - .5;
        const field = fbm(x * 1.65 + warpX * 1.8, y * 1.65 + warpY * 1.8, drift);
        const radius = Math.hypot(x * .79, y * .86);
        const envelope = 1 - smooth(.58, 1.28, radius);
        const body = smooth(.29, .7, field) * envelope;
        const contour = Math.pow(.5 + .5 * Math.cos(field * 43 + radius * 3), 14);
        const islands = smooth(.27, .47, field) * envelope;
        const light = (.16 + body * .62 + contour * .4) * islands;
        put(i, light, .02 + field * .18 + radius * .025);
      }
    }
  }
  return { chars, levels, hues };
}
