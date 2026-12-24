import { AVATAR_FILES } from './avatar-manifest.js';
import { setBuiltInAvatarSource } from './avatar-assets.js?v=1';

const decks = new Map();
const images = new Map();

function deckForShoal(shoal) {
  if (!decks.has(shoal)) {
    const order = [...AVATAR_FILES];
    for (let index = order.length - 1; index > 0; index--) {
      const swap = Math.floor(Math.random() * (index + 1));
      [order[index], order[swap]] = [order[swap], order[index]];
    }
    decks.set(shoal, { order, assignments: new Map(), used: new Set() });
  }
  return decks.get(shoal);
}

function imageFor(file) {
  if (!images.has(file)) {
    const image = new Image();
    image.decoding = 'async';
    setBuiltInAvatarSource(image, file);
    images.set(file, image);
  }
  return images.get(file);
}

export function hasAssignedPortrait(shoal, identity) {
  return decks.get(shoal)?.assignments.has(identity) ?? false;
}

export function assignedPortraitCount(shoal) {
  return decks.get(shoal)?.assignments.size ?? 0;
}

export function assignedAvatarFiles(shoal) {
  return new Set(deckForShoal(shoal).used);
}

export function canRevealPortrait(shoal, identity, reserved) {
  const { order, assignments, used } = deckForShoal(shoal);
  return assignments.has(identity) || order.some(file => !used.has(file) && !reserved?.has(file));
}

export function portraitForIdentity(shoal, identity, reserved) {
  const { order, assignments, used } = deckForShoal(shoal);
  if (assignments.has(identity)) return imageFor(assignments.get(identity));
  const file = order.find(file => !used.has(file) && !reserved?.has(file));
  if (!file) return null;
  assignments.set(identity, file);
  used.add(file);
  return imageFor(file);
}
