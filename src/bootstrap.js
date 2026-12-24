import { openingGlyph, openingGlyphScale, OPENING_DURATION_MS } from './loading-rain/chinese.js?v=11';
import { startWordGame } from './word-game.js?v=37';
import { createInteractionAudio } from './interaction-audio.js?v=12';

const wordGame = document.getElementById('word-game');
const screen = document.getElementById('loading-screen');
const rain = document.getElementById('loading-rain');
const world = document.getElementById('world');
const controls = document.getElementById('interface');
const renderError = document.getElementById('render-error');
const reloadButton = document.getElementById('reload-button');
const soundButton = document.getElementById('sound-toggle');
const SOUND_PREFERENCE = 'within-the-network:muted';
const SOUND_TITLES = {
  loading: '背景音乐加载中',
  playing: '关闭背景音乐和音效',
  blocked: '点击开启背景音乐',
  failed: '背景音乐加载失败，点击可静音',
};
let muted = false, audioReady = false, backgroundState = 'loading';
const semanticClicks = new WeakSet();
const semanticPointers = new Map();
const audio = createInteractionAudio({
  music: document.getElementById('background-music'),
  onSemanticEvent(event) {
    if (event.type === 'click') semanticClicks.add(event);
    if (event.type === 'pointerdown' || event.type === 'pointerup') {
      semanticPointers.set(event.pointerId, event);
    }
  },
  onBackgroundState(state) {
    backgroundState = state;
    if (state === 'playing') audioReady = true;
    updateSoundButton();
  },
});
try { muted = localStorage.getItem(SOUND_PREFERENCE) === 'true'; } catch {}
audio.setMuted(muted);
soundButton.hidden = !audio.isAvailable;

function updateSoundButton() {
  const enabled = audioReady && !muted && backgroundState !== 'blocked';
  soundButton.setAttribute('aria-pressed', String(enabled));
  soundButton.title = enabled ? SOUND_TITLES[backgroundState] : '开启背景音乐和音效';
}

async function unlockAudio(options) {
  if (await audio.unlock(options)) audioReady = true;
  updateSoundButton();
}

function unlockOnInteraction(event) {
  if (!event.isTrusted) return;
  if (event.type === 'pointerdown' || event.type === 'pointercancel') {
    semanticPointers.delete(event.pointerId);
    for (const [id, pointer] of semanticPointers) {
      if (event.timeStamp - pointer.timeStamp >= 850) semanticPointers.delete(id);
    }
  }
  if (muted || event.repeat || event.composedPath().includes(soundButton)) return;
  if (event.type !== 'pointercancel' && navigator.userActivation?.isActive !== false) void unlockAudio();
  if (event.type !== 'click') return;
  const gesture = event.detail > 0 && (event.pointerId === undefined
    ? [...semanticPointers.values()].find(pointer => pointer.target === event.target)
    : semanticPointers.get(event.pointerId));
  if (gesture) semanticPointers.delete(gesture.pointerId);
  const hasPointerCue = gesture && event.timeStamp - gesture.timeStamp < 850;
  // Let the target choose its cue first, even when it stops propagation.
  if (!hasPointerCue) setTimeout(() => {
    if (!semanticClicks.has(event)) audio.click();
  }, 0);
}

if (audio.isAvailable) {
  for (const event of ['keydown', 'pointerdown', 'pointerup', 'pointercancel', 'click']) {
    document.addEventListener(event, unlockOnInteraction, { capture: true, passive: true });
  }
  window.addEventListener('blur', () => semanticPointers.clear());
  soundButton.addEventListener('click', () => {
    muted = audioReady && !muted && backgroundState !== 'blocked';
    audio.setMuted(muted);
    try { localStorage.setItem(SOUND_PREFERENCE, String(muted)); } catch {}
    updateSoundButton();
    if (!muted) {
      void unlockAudio();
      audio.click();
    }
  });
  if (!muted) void unlockAudio({ automatic: true });
}
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const FADE_MS = 2200;
const RAIN_BRIGHTNESS = 0.4;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const rainRenderer = import('./loading-rain/renderer.js?v=9');
// Playback uses the same promise and reports any loading failure.
rainRenderer.catch(() => {});

const restart = () => location.reload();
const returnToTopics = history.state?.returnToTopics === true;
if (returnToTopics) history.replaceState({ ...history.state, returnToTopics: false }, '');
reloadButton.addEventListener('click', restart);
document.getElementById('return-selection-button').addEventListener('click', () => {
  void runExperience(true);
});

let rainPlayback, leadingTiles, worldModule;
function revealRain(tiles) {
  if (tiles) {
    leadingTiles = tiles;
    return;
  }
  audio.setScene('rain');
  screen.setAttribute('aria-hidden', 'true');
  screen.hidden = false;
  wordGame.classList.add('is-revealing-rain');
  rainRenderer.then(({ mountRain }) => {
    if (!wordGame.hidden) {
      rainPlayback = mountRain(rain, { playing: false, brightnessLift: RAIN_BRIGHTNESS });
    }
  }).catch(() => {});
}

async function playOpening() {
  const { mountRain } = await rainRenderer;
  if (screen.hidden) return;
  // The full opening clock starts as the falling tiles enter the rain.
  rainPlayback?.dispose();
  let heardRain = false;
  return new Promise(resolve => {
    rainPlayback = mountRain(rain, {
      playing: !reducedMotion,
      glyphForCell: openingGlyph,
      replacementScaleAt: reducedMotion ? null : openingGlyphScale,
      brightnessLift: RAIN_BRIGHTNESS,
      leadingTiles,
      onFrame: visibleMs => {
        if (!heardRain) {
          heardRain = true;
          audio.pulse('rain');
        }
        if (visibleMs >= OPENING_DURATION_MS) resolve();
      },
    });
    leadingTiles = null;
  });
}

async function runExperience(showTopics) {
  world.inert = true;
  if (controls.contains(soundButton)) document.body.append(soundButton);
  controls.inert = true;
  try {
    const { player, skipOpening } = await new Promise(resolve => startWordGame({
      audio,
      returnToTopics: showTopics,
      onComplete: (player, { skipOpening = false } = {}) => resolve({ player, skipOpening }),
      onRainReveal: revealRain,
    }));
    wordGame.hidden = true;
    let opening;
    if (!skipOpening) {
      audio.setScene('rain');
      screen.removeAttribute('aria-hidden');
      screen.hidden = false;
      opening = playOpening().catch(async error => {
        console.error(error);
        await delay(OPENING_DURATION_MS);
      });
    }
    if (worldModule) worldModule.resetWorld(player);
    else {
      worldModule = await import('./main.js?v=36');
      worldModule.init({ player, audio });
    }
    if (opening) await opening;
    worldModule.startWorldEntrance();
    if (opening && !reducedMotion) {
      screen.classList.add('is-ready');
      await delay(FADE_MS);
    }
  } catch (error) {
    console.error(error);
    renderError.hidden = false;
  } finally {
    wordGame.hidden = true;
    wordGame.classList.remove('is-revealing-rain');
    screen.hidden = true;
    screen.classList.remove('is-ready');
    rainPlayback?.dispose();
    rainPlayback = leadingTiles = null;
    rain.width = rain.height = 0;
    if (renderError.hidden) {
      audio.setScene('world');
      world.inert = false;
      controls.inert = false;
      const soundFocused = document.activeElement === soundButton;
      controls.querySelector('.travel-controls').append(soundButton);
      if (soundFocused) soundButton.focus({ preventScroll: true });
    }
  }
}

void runExperience(returnToTopics);
