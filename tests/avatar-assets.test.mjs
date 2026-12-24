import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AVATAR_FILES } from '../src/avatar-manifest.js';
import { builtInAvatarUrl, setBuiltInAvatarSource } from '../src/avatar-assets.js';

function jpegDimensions(bytes) {
  assert.equal(bytes.readUInt16BE(0), 0xffd8);
  let offset = 2;
  while (offset < bytes.length) {
    assert.equal(bytes[offset++], 0xff);
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    const length = bytes.readUInt16BE(offset);
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      return [bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3)];
    }
    offset += length;
  }
  throw new Error('JPEG dimensions not found');
}

test('every unchanged avatar ID resolves to a 96px JPEG and its preserved original', async () => {
  assert.equal(AVATAR_FILES.length, 200);
  const sizes = await Promise.all(AVATAR_FILES.map(async file => {
    const originalUrl = builtInAvatarUrl(file, { original: true });
    assert.ok(originalUrl.endsWith(`/avatars/${file}`));
    const thumbnailUrl = builtInAvatarUrl(file);
    assert.ok(thumbnailUrl.endsWith(`/avatars/thumbs/${file.replace(/\.[^.]+$/, '.jpg')}`));
    const [thumbnail, original] = await Promise.all([
      readFile(new URL(thumbnailUrl)), readFile(new URL(originalUrl)),
    ]);
    assert.deepEqual(jpegDimensions(thumbnail), [96, 96]);
    assert.ok(thumbnail.length < 10000);
    return [thumbnail.length, original.length];
  }));
  const total = sizes.reduce((sum, [size]) => sum + size, 0);
  const originalTotal = sizes.reduce((sum, [, size]) => sum + size, 0);
  assert.ok(total < 1024 * 1024);
  assert.ok(total < originalTotal * .1);
});

test('thumbnail errors retry the matching original once, including the PNG avatar', () => {
  const assigned = [], image = { set src(value) { assigned.push(value); } };
  let failures = 0;
  assert.equal(setBuiltInAvatarSource(image, 'avatar-163.png', { onError: () => failures++ }), true);
  assert.ok(assigned[0].endsWith('/avatars/thumbs/avatar-163.jpg'));
  image.onerror({ type: 'error' });
  assert.ok(assigned[1].endsWith('/avatars/avatar-163.png'));
  assert.equal(failures, 0);
  image.onerror({ type: 'error' });
  assert.equal(failures, 1);
  assert.equal(image.onerror, null);
  assert.equal(assigned.length, 2);
});

test('generated and invalid avatar IDs are left to their existing renderer', () => {
  const source = 'data:image/svg+xml,existing', onerror = () => {};
  const image = { src: source, onerror };
  for (const file of ['generated-00000000000000000000000000000001-0', '../avatar-001.jpg', undefined]) {
    assert.equal(builtInAvatarUrl(file), null);
    assert.equal(setBuiltInAvatarSource(image, file), false);
    assert.equal(image.src, source);
    assert.equal(image.onerror, onerror);
  }
});
