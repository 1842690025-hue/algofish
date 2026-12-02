import { mountRain } from './renderer.js?v=9';

const canvas = document.querySelector('canvas');
const playback = document.getElementById('playback');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let playing = !reducedMotion.matches;
const rain = mountRain(canvas, { playing });

function setPlaying(nextPlaying) {
  playing = nextPlaying;
  rain.setPlaying(playing);
  playback.setAttribute('aria-label', playing ? '暂停数字雨' : '播放数字雨');
}

playback.addEventListener('click', () => setPlaying(!playing));
reducedMotion.addEventListener('change', ({ matches }) => setPlaying(!matches));
setPlaying(playing);
