const GENERATED_AVATAR = /^generated-([a-f0-9]{32})-([a-z0-9]{1,6})$/;
const ROUND_ID = /^[a-f0-9]{32}$/;
const ACCENTS = ['#4b9dff', '#ff665e', '#32c6cb', '#d7ac43', '#a878e1', '#69af7c'];
const GLYPHS = ':%#@+0123456789XYZ';

export function isGeneratedOpinionAvatar(file, roundId) {
  if (typeof file !== 'string') return false;
  const match = GENERATED_AVATAR.exec(file);
  return Boolean(match && (roundId === undefined || match[1] === roundId));
}

export function createGeneratedOpinionAvatarId(roundId, optionIndex) {
  if (!ROUND_ID.test(roundId) || !Number.isSafeInteger(optionIndex) || optionIndex < 0) {
    throw new TypeError('Invalid avatar seed.');
  }
  const file = `generated-${roundId}-${optionIndex.toString(36)}`;
  if (!isGeneratedOpinionAvatar(file)) throw new RangeError('Avatar index out of range.');
  return file;
}

export function generatedOpinionAvatarImageUrl(file) {
  if (!isGeneratedOpinionAvatar(file)) return null;
  let seed = 2166136261;
  for (const unit of file) seed = Math.imul(seed ^ unit.charCodeAt(0), 16777619);
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
  const pick = values => values[Math.floor(random() * values.length)];
  const accent = pick(ACCENTS);
  const tiles = ['<rect width="96" height="96" fill="#0a1018"/>'];
  const mirror = random() > .5;
  const fin = 2 + Math.floor(random() * 3);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 9; col++) {
      const x = col - 4, y = row - 3.5;
      const body = (x / 3.35) ** 2 + (y / 2.5) ** 2 <= 1;
      const tail = col < 2 && Math.abs(y) >= 1 && Math.abs(y) < 3;
      const tip = col >= 3 && col <= fin && row === 1;
      if (!body && !tail && !tip) continue;
      const px = 4 + (mirror ? 8 - col : col) * 10, py = 7 + row * 10;
      const eye = col === 6 && row === 3;
      const fill = pick(['#273545', '#3b4b5e', '#566476', '#738095']);
      const ink = eye ? '#fff' : random() < .23 ? accent : '#0d1725';
      const glyph = eye ? '@' : pick(GLYPHS);
      tiles.push(`<rect x="${px}" y="${py}" width="9" height="9" fill="${fill}"/>`,
        `<text x="${px + 4.5}" y="${py + 7}" fill="${ink}">${glyph}</text>`);
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96"><g font-family="monospace" font-size="8" text-anchor="middle">${tiles.join('')}</g></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
