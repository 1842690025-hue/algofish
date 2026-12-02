const SCENES = {
  menu: .38,
  game: .32,
  rain: .36,
  world: .35,
};
const BACKGROUND_SCALE = .44;
const BACKGROUND_PLAYBACK_RATE = .8;
const OUTPUT_LEVEL = .68;
const randomBetween = (min, max) => min + Math.random() * (max - min);

function wordHash(word) {
  let hash = 2166136261;
  for (const char of word) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return hash >>> 0;
}

export function createInteractionAudio({ music, onBackgroundState, onSemanticEvent } = {}) {
  const AudioContext = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  const hasAudioContext = typeof AudioContext === 'function';
  const isAvailable = Boolean(music || hasAudioContext);
  let context, master, musicGain, interactions, noise, resumePending, autoplayPending;
  let scene = SCENES.menu, muted = false;
  let musicStarted = false;
  let lastHover = -Infinity, hoveredWord = '', lastHit = -Infinity, lastClick = -Infinity;
  let activity = 0, lastActivity = -Infinity;
  const pulseTimes = new Map();
  const transients = new Set();

  const isVisible = () => !document.hidden;
  const canPlay = () => context && !muted && isVisible()
    && (context.state === 'running' || resumePending);
  if (music) {
    music.defaultPlaybackRate = BACKGROUND_PLAYBACK_RATE;
    music.playbackRate = BACKGROUND_PLAYBACK_RATE;
    if ('preservesPitch' in music) music.preservesPitch = true;
    music.volume = scene * BACKGROUND_SCALE;
  }
  // Use the media player's output directly when it supports programmatic volume.
  const needsMusicGain = music && hasAudioContext && Math.abs(music.volume - scene * BACKGROUND_SCALE) > .01;

  function envelope(bus, at, peak, duration, attack = .002) {
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(peak, at + attack);
    gain.gain.exponentialRampToValueAtTime(.0001, at + duration);
    gain.connect(bus);
    return gain;
  }

  function burst(bus, at, pitch, peak, duration, quality = .85) {
    const source = context.createBufferSource();
    source.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = pitch;
    filter.Q.value = quality;
    const gain = envelope(bus, at, peak, duration);
    source.connect(filter);
    filter.connect(gain);
    transients.add(source);
    source.onended = () => { transients.delete(source); source.disconnect(); filter.disconnect(); gain.disconnect(); };
    const playback = duration + .003;
    source.start(at, randomBetween(0, noise.duration - playback), playback);
  }

  function pip(bus, at, type, start, end, peak, duration) {
    const source = context.createOscillator();
    source.type = type;
    source.frequency.setValueAtTime(start, at);
    source.frequency.exponentialRampToValueAtTime(end, at + duration * .86);
    const gain = envelope(bus, at, peak, duration, .0015);
    source.connect(gain);
    transients.add(source);
    source.onended = () => { transients.delete(source); source.disconnect(); gain.disconnect(); };
    source.start(at);
    source.stop(at + duration + .003);
  }

  function reportBackground() {
    if (musicStarted && !music.paused && !muted && isVisible()
        && (!musicGain || context.state === 'running')) onBackgroundState?.('playing');
  }

  function startBackground() {
    if (!music?.paused) return;
    onBackgroundState?.('loading');
    music.play().catch(error => {
      if (muted || !isVisible() || !music.paused || error.name === 'AbortError') return;
      if (error.name === 'NotAllowedError') {
        onBackgroundState?.('blocked');
        return;
      }
      console.warn('Could not play background audio.', error);
      onBackgroundState?.('failed');
    });
  }

  music?.addEventListener('playing', () => {
    musicStarted = true;
    reportBackground();
  });
  music?.addEventListener('pause', () => { musicStarted = false; });
  music?.addEventListener('error', () => onBackgroundState?.('failed'));

  function syncOutput() {
    if (!context) return;
    const audible = !muted && isVisible();
    const now = context.currentTime;
    master.gain.setTargetAtTime(audible ? OUTPUT_LEVEL : 0, now, .028);
    if (!audible) {
      for (const source of transients) source.stop(now);
      transients.clear();
      if (context.state !== 'running') master.gain.setValueAtTime(0, now);
    }
    if (audible && musicGain) reportBackground();
  }

  function initGraph() {
    try {
      context = new AudioContext({ latencyHint: 'interactive' });
    } catch {
      context = new AudioContext();
    }
    master = context.createGain();
    master.gain.value = !muted && isVisible() ? OUTPUT_LEVEL : 0;
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -19;
    limiter.knee.value = 13;
    limiter.ratio.value = 4;
    limiter.attack.value = .003;
    limiter.release.value = .14;
    master.connect(limiter);
    limiter.connect(context.destination);
    if (needsMusicGain && context.createMediaElementSource) {
      const source = context.createMediaElementSource(music);
      musicGain = context.createGain();
      musicGain.gain.value = scene * BACKGROUND_SCALE * OUTPUT_LEVEL;
      source.connect(musicGain);
      musicGain.connect(context.destination);
    }
    interactions = context.createGain();
    interactions.connect(master);

    noise = context.createBuffer(1, Math.ceil(context.sampleRate * .45), context.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = randomBetween(-1, 1);
    context.addEventListener('statechange', syncOutput);
  }

  function unlock({ automatic = false } = {}) {
    if (!isAvailable || muted || !isVisible()) return Promise.resolve(false);
    if (!needsMusicGain) startBackground();
    if (!hasAudioContext) return Promise.resolve(false);
    if (!context) {
      try {
        initGraph();
      } catch {
        void context?.close().catch(() => {});
        context = null;
        if (needsMusicGain && !musicGain) startBackground();
        return Promise.resolve(false);
      }
      syncOutput();
    }
    if (needsMusicGain) startBackground();
    if (context.state === 'running') return Promise.resolve(true);
    if (resumePending) return resumePending;
    if (automatic && autoplayPending) return autoplayPending;
    const resumed = context.resume().then(
      () => context.state === 'running',
      () => false,
    );
    // Browsers can leave an automatic resume pending until a trusted gesture.
    if (automatic) {
      autoplayPending = resumed.finally(() => {
        autoplayPending = null;
        syncOutput();
      });
      return autoplayPending;
    }
    resumePending = resumed.finally(() => {
      resumePending = null;
      syncOutput();
    });
    return resumePending;
  }

  function setMuted(next) {
    if (muted === next) return;
    muted = next;
    if (music) music.muted = muted;
    if (muted) music?.pause();
    syncOutput();
  }

  function setScene(name) {
    if (!Object.hasOwn(SCENES, name)) return;
    const next = SCENES[name];
    if (next === scene) return;
    scene = next;
    const volume = scene * BACKGROUND_SCALE;
    if (musicGain) musicGain.gain.setTargetAtTime(volume * OUTPUT_LEVEL, context.currentTime, .06);
    else if (music) music.volume = volume;
  }

  function hover(word) {
    if (!word) { hoveredWord = ''; return; }
    if (!canPlay()) return;
    const now = context.currentTime;
    if (now - lastHover < .055 || (hoveredWord === word && now - lastHover < .24)) return;
    lastHover = now;
    hoveredWord = word;
    const pitch = 760 + wordHash(word) % 751;
    pip(interactions, now, 'sine', pitch, pitch * .83, .020, .036);
  }

  function addActivity(now, amount) {
    activity = Math.min(1, amount + activity * Math.exp(-(now - lastActivity) / .80));
    lastActivity = now;
  }

  function click() {
    if (!canPlay()) return;
    const now = context.currentTime;
    if (now - lastClick < .018) return;
    lastClick = now;
    burst(interactions, now, randomBetween(2200, 2900), .049, .022, 1.4);
    pip(interactions, now, 'triangle', 715, 460, .032, .033);
  }

  function select(word, event) {
    if (event) onSemanticEvent?.(event);
    if (!word || !canPlay()) return;
    const now = context.currentTime;
    // Preserve human-speed overlaps while bounding synthetic bursts and resume queues.
    if (now - lastHit < .018) return;
    addActivity(now, .32);
    lastHit = now;
    const hash = wordHash(word);
    const pitch = 178 + hash % 267;
    const edge = 1950 + (hash >>> 10) % 2048;
    const color = hash % 3 === 0 ? 'sine' : 'triangle';
    pip(interactions, now, color, pitch * 1.35, pitch * .70, .157, .093);
    burst(interactions, now, edge, .162, .032, 1.35);
    pip(interactions, now + .017, 'square', pitch * 3.1, pitch * 2.45, .017, .025);
    if (activity > .50) burst(interactions, now + .065, edge * .82, .055 * activity, .024, 2);
  }

  function createFloodCue() {
    let previousElapsed = 0, dropCredit = 0, nextDrop = 1, settled = false;

    return (coverage, elapsed) => {
      if (settled) return;
      const delta = Math.min(50, elapsed - previousElapsed) / 1000;
      previousElapsed = elapsed;
      settled = coverage >= 1;
      if (!canPlay()) {
        dropCredit = 0;
        return;
      }

      const now = context.currentTime;
      if (settled) {
        burst(interactions, now, 1250, .074, .42, 2.3);
        for (const [offset, pitch, level] of [
          [0, 2210, .080], [.072, 1940, .065], [.183, 1650, .051],
          [.336, 1380, .037], [.525, 1140, .024],
        ]) {
          burst(interactions, now + offset, pitch, level, .034, 1.6);
        }
        return;
      }

      // The visible pile controls the rate. A late paint never queues missed hits.
      dropCredit += delta * (4 + 24 * coverage ** 1.65);
      if (dropCredit < nextDrop) return;
      dropCredit = Math.min(.85, dropCredit - nextDrop);
      nextDrop = randomBetween(.85, 1.15);
      const pitch = 1600 + 1050 * coverage + randomBetween(-320, 420);
      burst(interactions, now, pitch, .063 + .024 * coverage, .029, 1.45);
    };
  }

  function pulse(kind = 'pulse', event) {
    if (event) onSemanticEvent?.(event);
    if (!canPlay()) return;
    const now = context.currentTime;
    if (now - (pulseTimes.get(kind) ?? -Infinity) < .045) return;
    pulseTimes.set(kind, now);
    addActivity(now, .24);
    const tone = (offset, type, from, to, level, length) =>
      pip(interactions, now + offset, type, from, to, level, length);
    const noiseHit = (offset, frequency, level, length, quality) =>
      burst(interactions, now + offset, frequency, level, length, quality);

    switch (kind) {
      case 'home-ready':
        noiseHit(0, 1550, .033, .032);
        tone(.018, 'triangle', 227, 264, .043, .090);
        noiseHit(.075, 2780, .045, .029, 1.8);
        tone(.105, 'sine', 698, 743, .019, .060);
        return;
      case 'home-enter':
        noiseHit(0, 2010, .065, .035, 1.4);
        tone(0, 'triangle', 165, 245, .056, .101);
        return;
      case 'assemble':
        noiseHit(0, 1230, .052, .036);
        tone(.027, 'triangle', 154, 240, .069, .099);
        noiseHit(.084, 2440, .035, .025, 2.2);
        tone(.116, 'sine', 469, 547, .029, .058);
        return;
      case 'fish-formed':
        tone(0, 'triangle', 306, 145, .097, .125);
        noiseHit(0, 2240, .073, .040, 1.5);
        tone(.052, 'sine', 622, 474, .027, .091);
        return;
      case 'fish-dissolve':
        for (const offset of [0, .039, .092, .161, .248]) {
          noiseHit(offset, 2890 - offset * 4320, .054 * (1 - offset * 2.9), .038, 1.8);
        }
        tone(.014, 'sine', 439, 149, .029, .139);
        return;
      case 'rain':
        noiseHit(0, 2540, .024, .120, 2.4);
        noiseHit(.061, 1710, .023, .068, 1.4);
        return;
      case 'fish-open':
        tone(0, 'triangle', 186, 93, .080, .112);
        noiseHit(0, 1830, .060, .037, 1.1);
        noiseHit(.058, 2770, .024, .030, 2);
        return;
      case 'avatar':
        tone(0, 'sine', 449, 687, .054, .064);
        noiseHit(.020, 2650, .044, .027, 2.1);
        tone(.054, 'triangle', 874, 691, .024, .041);
        return;
      case 'comment':
        noiseHit(0, 2070, .058, .036, 1.35);
        tone(0, 'sine', 310, 236, .034, .053);
        noiseHit(.054, 1520, .029, .027, 1.2);
        return;
      case 'branch-blue':
        tone(0, 'sine', 349, 163, .063, .107);
        noiseHit(.009, 1260, .047, .040, 2.2);
        return;
      case 'branch-red':
        tone(0, 'triangle', 202, 384, .061, .089);
        noiseHit(.006, 2760, .050, .036, 1.5);
        return;
      case 'shoal-joined':
        tone(0, 'sine', 182, 207, .049, .076);
        tone(.062, 'triangle', 262, 231, .043, .106);
        noiseHit(.074, 1920, .036, .035, 1.7);
        return;
    }

    const hash = wordHash(kind);
    if (kind === 'node' || kind.startsWith('node:')) {
      const pitch = 242 + hash % 139;
      tone(0, 'sine', pitch, pitch * .75, .059, .090);
      noiseHit(.027, 1540 + hash % 620, .044, .036, 1.9);
      return;
    }
    const pitch = 196 + hash % 203;
    tone(0, 'triangle', pitch, pitch * .79, .054, .074);
    noiseHit(0, 1750 + (hash >>> 12) % 1080, .048, .037, 1.6);
    if (activity > .50) tone(.047, 'sine', pitch * 2.3, pitch * 1.85, .014, .032);
  }

  if (isAvailable) document.addEventListener('visibilitychange', () => {
    if (!isVisible()) music?.pause();
    syncOutput();
    if (isVisible() && !muted) void unlock({ automatic: true });
  });

  return { unlock, setMuted, setScene, click, hover, select, createFloodCue, pulse, isAvailable };
}
