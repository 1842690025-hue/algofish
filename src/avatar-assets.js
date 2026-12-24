import { AVATAR_FILES } from './avatar-manifest.js';

const avatarFiles = new Set(AVATAR_FILES);

export function builtInAvatarUrl(file, { original = false } = {}) {
  if (!avatarFiles.has(file)) return null;
  const path = original ? file : `thumbs/${file.replace(/\.[^.]+$/, '.jpg')}`;
  return new URL(`./avatars/${path}`, import.meta.url).href;
}

export function setBuiltInAvatarSource(image, file, { onError } = {}) {
  const thumbnail = builtInAvatarUrl(file);
  if (!thumbnail) return false;
  let retried = false;
  image.onerror = event => {
    if (!retried) {
      retried = true;
      image.src = builtInAvatarUrl(file, { original: true });
      return;
    }
    image.onerror = null;
    onError?.(event);
  };
  image.src = thumbnail;
  return true;
}
