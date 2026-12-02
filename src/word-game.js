import { TOPICS } from './topics.js?v=10';
import { startHandInput } from './hand-input.js?v=5';
import { mountHomeMark } from './home-mark.js?v=13';
import { mountCodeRain } from './word-game-code-rain.js?v=4';
import { registerVisitorFish } from './visitor-fish.js?v=1';

const PICK_LIMIT = 7;
const PAIR_GAP_MS = 3420;
const OPTION_DRIFT_SCALE = .7;
const TILES_PER_PICK = 8;
const CODE_FRAME_MS = 420;
const HOME_REVEAL_MS = 1750;
const CODE_FRAMES = [
  ['@', ''], ['08', 'cyan'], ['信号', ''], ['X', 'amber'],
  ['42', ''], ['游标', 'violet'], ['%', ''], ['17', 'blue'],
  ['索引', ''], ['S', 'red'], ['01', ''], ['回路', 'green'],
  ['#', ''], ['73', 'amber'], ['数据', ''], ['t', 'cyan'],
];
const TRAIL_GLYPHS = ':;t%SX8#@01234567';
const TRAIL_ROWS = [0, -1, 1, -2, 2];
const MOVEMENT_KEYS = new Map([
  ['arrowleft', [-1, 0]], ['a', [-1, 0]], ['arrowright', [1, 0]], ['d', [1, 0]],
  ['arrowup', [0, -1]], ['w', [0, -1]], ['arrowdown', [0, 1]], ['s', [0, 1]],
]);

function createElement(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function paintCodeFrame(element, frame) {
  const [glyph, accent] = CODE_FRAMES[frame % CODE_FRAMES.length];
  if (element.textContent === glyph) return;
  element.textContent = glyph;
  element.dataset.accent = accent;
  element.classList.toggle('is-compact', glyph.length > 1);
}

function makeButton(text, action) {
  const button = createElement('button', 'quiet-button', text);
  button.type = 'button';
  button.addEventListener('click', action);
  return button;
}

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function makePairs(topic, picked, firstPass = false) {
  const [cold, warm] = topic.streams.map(stream => stream.filter(word => !picked.has(word)));
  if (!firstPass) {
    shuffle(cold);
    shuffle(warm);
  }
  return shuffle(cold.slice(0, warm.length).map((word, i) => [word, warm[i]]));
}

function createOpinionRound() {
  if (!globalThis.crypto?.getRandomValues) return null;
  const token = bytes => Array.from(
    crypto.getRandomValues(new Uint8Array(bytes)), byte => byte.toString(16).padStart(2, '0'),
  ).join('');
  return { id: token(16), secret: token(32) };
}

function clamp(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), maximum);
}

function reflectAtEdge(value, extent) {
  const margin = 9;
  if (value < margin) return clamp(2 * margin - value, margin, extent - margin);
  if (value > extent - margin) return clamp(2 * (extent - margin) - value, margin, extent - margin);
  return value;
}

export function startWordGame({ onComplete, onRainReveal, audio, returnToTopics = false }) {
  const host = document.getElementById('word-game');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let stopRun = () => {};
  let closed = false;

  function complete(player, options = {}) {
    if (closed) return;
    closed = true;
    stopRun();
    host.replaceChildren();
    host.hidden = true;
    onComplete(player, options);
  }

  function makePanoramaButton() {
    return makeButton('全景', () => complete(null));
  }

  function openTextNetwork() {
    complete(null, { skipOpening: true });
  }

  function showHome() {
    audio?.setScene('menu');
    const canvas = createElement('canvas', 'word-game-home-code');
    canvas.setAttribute('aria-hidden', 'true');
    const mark = createElement('button', 'word-game-home-mark');
    mark.type = 'button';
    const enter = createElement('button', 'word-game-home-enter', '→');
    enter.type = 'button';
    enter.hidden = true;
    enter.setAttribute('aria-label', '进入议题选择');
    const shortcuts = createElement('nav', 'word-game-home-shortcuts');
    shortcuts.setAttribute('aria-label', '首页快捷入口');
    for (const [label, icon, action] of [
      ['选择议题', 'is-selection', () => showTopics(true)],
      ['文字网', 'is-network', openTextNetwork],
    ]) {
      const shortcut = makeButton(undefined, action);
      shortcut.classList.add('word-game-home-shortcut');
      shortcut.setAttribute('aria-label', label);
      shortcut.title = label;
      const symbol = createElement('span', `word-game-home-icon ${icon}`);
      symbol.setAttribute('aria-hidden', 'true');
      shortcut.append(symbol);
      shortcuts.append(shortcut);
    }
    host.replaceChildren(canvas, mark, enter, shortcuts);
    const pile = mountCodeRain(canvas, { reducedMotion });
    const stopMark = mountHomeMark(mark, () => {
      enter.hidden = false;
      audio?.pulse('home-ready');
    });
    stopRun = () => {
      stopMark();
      pile?.dispose();
    };
    enter.addEventListener('click', event => {
      if (enter.disabled) return;
      audio?.pulse('home-enter', event);
      if (reducedMotion || !pile) {
        showTopics(true);
        return;
      }
      enter.disabled = true;
      mark.disabled = true;
      shortcuts.inert = true;
      canvas.classList.add('is-flooding');
      pile.flood(() => showTopics(true, canvas), audio?.createFloodCue());
    });
  }

  function showTopics(restoreFocus = false, cover = null) {
    stopRun();
    audio?.setScene('menu');
    let selectedTopic = null;
    const topics = createElement('nav', 'word-game-topics');
    topics.setAttribute('aria-label', '选择议题');
    const start = makeButton('开启选择', () => play(selectedTopic));
    start.classList.add('word-game-start');
    start.disabled = true;
    const goToNetwork = makeButton('前往文字网络', openTextNetwork);
    goToNetwork.classList.add('word-game-start');
    const topicButtons = TOPICS.map(topic => {
      const button = makeButton(topic.title, event => {
        selectedTopic = topic;
        topicButtons.forEach(other => other.setAttribute('aria-pressed', String(other === button)));
        start.disabled = false;
        audio?.pulse(`topic:${topic.id}`, event);
      });
      button.addEventListener('pointerenter', event => {
        if (event.pointerType === 'mouse') audio?.hover(topic.title);
      });
      button.addEventListener('pointerleave', () => audio?.hover(null));
      button.setAttribute('aria-pressed', 'false');
      return button;
    });
    topics.append(...topicButtons, start, goToNetwork);
    const background = createElement('canvas', 'word-game-topic-rain');
    background.setAttribute('aria-hidden', 'true');
    const code = createElement('span', 'word-game-code word-game-menu-code', CODE_FRAMES[0][0]);
    code.setAttribute('aria-hidden', 'true');
    host.replaceChildren(background, code, topics, ...(cover ? [cover] : []));
    const rain = mountCodeRain(background, { reducedMotion, accumulate: false });
    let codeFrame = 0;
    const ticker = reducedMotion ? null : window.setInterval(() => paintCodeFrame(code, ++codeFrame), CODE_FRAME_MS);
    let reveal;
    stopRun = () => {
      rain?.dispose();
      window.clearInterval(ticker);
      reveal?.cancel();
      cover?.remove();
    };
    const finishReveal = () => {
      cover?.remove();
      topics.inert = false;
      if (restoreFocus && (!cover || document.activeElement === document.body)) {
        topics.firstElementChild.focus({ preventScroll: true });
      }
    };
    if (cover?.animate) {
      topics.inert = true;
      reveal = cover.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: HOME_REVEAL_MS, easing: 'ease-in-out', fill: 'forwards',
      });
      reveal.finished.then(finishReveal, () => {});
    } else {
      finishReveal();
    }
  }

  async function showResult(topic, picks, lane, codeTiles) {
    stopRun();
    host.inert = true;
    const opinionRound = createOpinionRound();
    const player = { topicId: topic.id, lane, words: picks.map(pick => pick.word), opinionRound };
    void registerVisitorFish(player);
    try {
      const { showWordGameResult } = await import('./word-game-result.js?v=10');
      host.replaceChildren();
      host.inert = false;
      await showWordGameResult(host, { ...player, picks, codeTiles, onRainReveal, audio });
    } catch (error) {
      console.error(error);
    } finally {
      host.inert = false;
      complete(player);
    }
  }

  function play(topic) {
    stopRun();
    audio?.setScene('game');
    const controller = new AbortController();
    const { signal } = controller;
    const picked = new Set(), picks = [], keys = new Set();
    let pairs = makePairs(topic, picked, true), pair = null;
    let score = 0, waitForTieBreaker = false, frame = 0, previousTime, codeStartedAt;
    let width, height, x, y, feedUntil = 0, pointerTarget = null;
    let hoverPointer = null, hoveredWord = null;
    let nextPairAt = 0, pairClock = 0;
    let heading = 0;
    const trail = [];
    let inputMode = 'hand', handInput, handFrame, handPoint, swipeTarget;
    let handPresent = false, handFailed = false;
    let cameraStatus = '正在开启摄像头…';

    const stage = createElement('div', 'word-game-stage');
    stage.tabIndex = 0;
    stage.setAttribute('role', 'group');
    stage.setAttribute('aria-label', '手掌或指尖向上移动选择上方词语，向下移动选择下方词语');
    const code = createElement('span', 'word-game-code', CODE_FRAMES[0][0]);
    code.setAttribute('aria-hidden', 'true');
    stage.append(code);

    const chooseTopic = makeButton(topic.title, () => showTopics(true));
    chooseTopic.classList.add('word-game-current-topic');
    chooseTopic.setAttribute('aria-label', `重新选择议题，当前为${topic.title}`);
    const controls = createElement('nav', 'word-game-controls');
    controls.setAttribute('aria-label', '本轮操作');
    const progress = createElement('output', 'word-game-progress', `0 / ${PICK_LIMIT}`);
    progress.setAttribute('aria-label', '已收集词数');
    const finish = makeButton('完成', settle);
    finish.disabled = true;
    controls.append(progress, finish, makePanoramaButton());
    const inputPanel = createElement('aside', 'word-game-input-panel');
    const inputStatus = createElement('p', 'word-game-input-status', cameraStatus);
    inputStatus.setAttribute('role', 'status');
    const useMouse = makeButton('用鼠标继续', () => {
      inputMode = 'mouse';
      disposeHandInput();
      inputPanel.hidden = true;
      stage.setAttribute('aria-label', '用方向键或拖动操控代码碰到词语，也可以直接点击词语');
      stage.focus({ preventScroll: true });
    });
    inputPanel.append(inputStatus, useMouse);

    host.replaceChildren(stage, chooseTopic, controls, inputPanel);
    resize();
    stage.focus({ preventScroll: true });
    stopRun = () => {
      controller.abort();
      cancelAnimationFrame(frame);
      disposeHandInput();
      audio?.hover(null);
    };

    function disposeHandInput() {
      const current = handInput;
      handInput = null;
      current?.dispose();
    }

    function isTracking() {
      return !signal.aborted && inputMode === 'hand' && !handFailed;
    }

    function refreshInputStatus() {
      const message = cameraStatus || (handPresent ? '' : '未检测到手，选词已暂停。');
      if (inputStatus.textContent !== message) inputStatus.textContent = message;
      inputPanel.hidden = !message;
    }

    function showHandError(message) {
      if (!isTracking()) return;
      handFailed = true;
      handPresent = false;
      handPoint = null;
      disposeHandInput();
      cameraStatus = typeof message === 'string' && message.trim() ? message : '摄像头或手势识别不可用。';
      refreshInputStatus();
    }

    function handleSwipe(direction) {
      if (!isTracking() || !handPresent || !pair || (direction !== 'up' && direction !== 'down')) return;
      const item = pair.words[direction === 'up' ? 0 : 1];
      const wordCenter = pair.x + item.width * .5;
      if (wordCenter <= 0 || wordCenter >= width) return;
      swipeTarget = { x: wordCenter, y: height * item.row };
      collect(item, performance.now());
    }

    function settle() {
      if (score !== 0) {
        void showResult(topic, picks, score > 0 ? 1 : 0, captureCode());
        return;
      }
      waitForTieBreaker = true;
      finish.disabled = true;
      finish.textContent = '+1';
      finish.setAttribute('aria-label', '再选一个词完成归类');
      stage.focus({ preventScroll: true });
    }

    function resize() {
      const { left, top, width: newWidth, height: newHeight } = stage.getBoundingClientRect();
      const hostBounds = host.getBoundingClientRect();
      handFrame = {
        left: hostBounds.left - left, top: hostBounds.top - top,
        width: hostBounds.width, height: hostBounds.height,
      };
      swipeTarget = null;
      hoverPointer = null;
      x = width > 0 ? x * newWidth / width : newWidth * .28;
      y = height > 0 ? y * newHeight / height : newHeight * .5;
      if (width > 0 && height > 0) {
        for (const tile of trail) {
          tile.x *= newWidth / width;
          tile.y *= newHeight / height;
        }
      }
      if (pair) {
        pair.x *= width > 0 ? newWidth / width : 1;
        for (const item of pair.words) {
          item.width = item.element.offsetWidth;
          item.height = item.element.offsetHeight;
        }
        pair.width = Math.max(...pair.words.map(item => item.width));
      }
      width = newWidth;
      height = newHeight;
      if (pair) paintPair();
    }

    function steer(event, pressed) {
      if (inputMode !== 'mouse') return;
      const key = event.key.toLowerCase();
      if (!MOVEMENT_KEYS.has(key) || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      if (pressed) keys.add(key);
      else keys.delete(key);
    }

    function stagePoint(event) {
      const bounds = stage.getBoundingClientRect();
      return { id: event.pointerId, x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    }

    function wordAt(point) {
      if (!point || !pair || point.x < 0 || point.x >= width || point.y < 0 || point.y >= height) return;
      return pair.words.find(item => point.x >= pair.x && point.x <= pair.x + item.width
        && Math.abs(point.y - height * item.row) <= item.height * .5);
    }

    function refreshHover() {
      const word = (inputMode === 'mouse' || handPresent) ? wordAt(hoverPointer)?.word ?? null : null;
      if (word === hoveredWord) return;
      hoveredWord = word;
      stage.style.cursor = word ? 'pointer' : '';
      audio?.hover(word);
    }

    function releasePointer(event) {
      if (event.pointerId === pointerTarget?.id) pointerTarget = null;
    }

    window.addEventListener('resize', resize, { signal });
    window.addEventListener('keydown', event => steer(event, true), { signal });
    window.addEventListener('keyup', event => steer(event, false), { signal });
    window.addEventListener('blur', () => {
      keys.clear();
      pointerTarget = null;
      hoverPointer = null;
      refreshHover();
    }, { signal });
    stage.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      const point = stagePoint(event);
      const item = (inputMode === 'mouse' || handPresent) && wordAt(point);
      if (item) {
        collect(item, performance.now(), event);
        return;
      }
      if (inputMode !== 'mouse') return;
      stage.setPointerCapture(event.pointerId);
      pointerTarget = point;
    }, { signal });
    stage.addEventListener('pointermove', event => {
      const steering = event.pointerId === pointerTarget?.id;
      if (!steering && event.pointerType !== 'mouse') return;
      const point = stagePoint(event);
      if (steering) pointerTarget = point;
      if (event.pointerType === 'mouse') {
        hoverPointer = point;
        refreshHover();
      }
    }, { signal });
    stage.addEventListener('pointerleave', () => {
      hoverPointer = null;
      refreshHover();
    }, { signal });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      stage.addEventListener(name, releasePointer, { signal });
    }

    function spawnPair() {
      if (!pairs.length) pairs = makePairs(topic, picked);
      const pairWords = pairs.pop();
      const positions = [.23 + Math.random() * .16, .61 + Math.random() * .16];
      const words = shuffle(pairWords.map((word, lane) => ({ word, lane }))).map((item, index) => {
        const element = createElement('span', 'word-game-word', item.word);
        stage.append(element);
        return { ...item, element, row: positions[index], width: element.offsetWidth, height: element.offsetHeight };
      });
      pair = { x: width + 8, width: Math.max(...words.map(item => item.width)), words };
    }

    function clearPair() {
      pair.words.forEach(item => item.element.remove());
      pair = null;
      nextPairAt = pairClock + PAIR_GAP_MS;
    }

    function paintPair() {
      for (const item of pair.words) {
        item.element.style.transform = `translate3d(${pair.x}px,${height * item.row}px,0) translateY(-50%)`;
      }
    }

    function collect(item, now, event) {
      audio?.select(item.word, event);
      picked.add(item.word);
      picks.push({ word: item.word, lane: item.lane });
      score += item.lane ? 1 : -1;
      growCode(pair.x + item.width * .5, height * item.row, now);
      clearPair();
      refreshHover();
      feedUntil = now + 190;
      progress.value = `${picks.length} / ${PICK_LIMIT}`;
      finish.disabled = waitForTieBreaker;
      if (picks.length === PICK_LIMIT || waitForTieBreaker) settle();
    }

    function paintTile(element, px, py) {
      element.style.transform = `translate3d(${px}px,${py}px,0) translate(-50%,-50%)`;
    }

    function growCode(originX, originY, now) {
      const fragment = document.createDocumentFragment();
      for (let i = 0; i < TILES_PER_PICK; i++) {
        const index = trail.length;
        const column = Math.floor(index / TRAIL_ROWS.length);
        const phase = index * 97;
        const element = createElement('span', 'word-game-swarm-tile', TRAIL_GLYPHS[index % TRAIL_GLYPHS.length]);
        element.setAttribute('aria-hidden', 'true');
        element.style.animationDelay = `-${phase % 1750}ms`;
        const tile = {
          element, phase, born: now,
          x: reflectAtEdge(originX + (i % 4 - 1.5) * 14, width),
          y: reflectAtEdge(originY + (i < 4 ? -7 : 7), height),
          back: 32 + column * 13 + (index % 3 - 1) * 2,
          side: TRAIL_ROWS[index % TRAIL_ROWS.length] * (13 + Math.min(column, 3)) + (column % 2 ? 3 : -3),
        };
        paintTile(element, tile.x, tile.y);
        trail.push(tile);
        fragment.append(element);
      }
      stage.append(fragment);
    }

    function captureCode() {
      const bounds = host.getBoundingClientRect();
      const appearance = getComputedStyle(code);
      return [code, ...trail.map(tile => tile.element)].map((element, index) => {
        const rect = element.getBoundingClientRect();
        return {
          x: clamp((rect.left + rect.width * .5 - bounds.left) / Math.max(1, bounds.width), 0, 1),
          y: clamp((rect.top + rect.height * .5 - bounds.top) / Math.max(1, bounds.height), 0, 1),
          glyph: element.textContent,
          size: rect.width,
          ...(index === 0 ? { background: appearance.backgroundColor, color: appearance.color, border: appearance.borderTopColor } : {}),
        };
      });
    }

    function updateTrail(now, delta) {
      const forwardX = Math.cos(heading), forwardY = Math.sin(heading);
      const scale = clamp(width / 690, .62, 1);
      const ease = reducedMotion ? 1 : 1 - Math.exp(-delta * 13);
      for (const tile of trail) {
        const { element, phase, born, back, side } = tile;
        element.classList.toggle('is-new', now - born < 340);
        const drift = reducedMotion ? 0 : Math.sin(now * .004 + phase) * 2;
        const targetX = reflectAtEdge(x - (forwardX * back + forwardY * (side + drift)) * scale, width);
        const targetY = reflectAtEdge(y - (forwardY * back - forwardX * (side + drift)) * scale, height);
        tile.x += (targetX - tile.x) * ease;
        tile.y += (targetY - tile.y) * ease;
        paintTile(element, tile.x, tile.y);
        if (!reducedMotion) {
          const glyph = TRAIL_GLYPHS[Math.floor((now + phase) / 205) % TRAIL_GLYPHS.length];
          if (element.textContent !== glyph) element.textContent = glyph;
        }
      }
    }

    function updateCode(now, delta) {
      const previousX = x, previousY = y;
      let dx = 0, dy = 0;
      for (const key of keys) {
        const [kx, ky] = MOVEMENT_KEYS.get(key);
        dx += kx;
        dy += ky;
      }
      const speed = clamp(width * .64, 320, 860);
      if (dx || dy) {
        const magnitude = Math.hypot(dx, dy);
        x += dx / magnitude * speed * delta;
        y += dy / magnitude * speed * delta;
      } else if (inputMode === 'hand' && handPresent) {
        const target = now < feedUntil && swipeTarget;
        const ease = reducedMotion ? 1 : 1 - Math.exp(-delta * (target ? 18 : 13));
        if (target) {
          x += (target.x - x) * ease;
          y += (target.y - y) * ease;
        } else if (handPoint) {
          x += (handFrame.left + handFrame.width * handPoint.x - x) * ease;
          y += (handFrame.top + handFrame.height * handPoint.y - y) * ease;
        }
      } else if (pointerTarget) {
        dx = pointerTarget.x - x;
        dy = pointerTarget.y - y;
        const fraction = Math.min(speed * delta / (Math.hypot(dx, dy) || 1), 1);
        x += dx * fraction;
        y += dy * fraction;
      }
      x = clamp(x, 18, width - 18);
      y = clamp(y, 18, height - 18);
      paintTile(code, x, y);
      if (!reducedMotion) paintCodeFrame(code, Math.floor((now - (codeStartedAt ??= now)) / CODE_FRAME_MS));
      code.classList.toggle('is-fed', now < feedUntil);
      if (Math.hypot(x - previousX, y - previousY) > .1) {
        const turn = Math.atan2(y - previousY, x - previousX) - heading;
        heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-delta * 15));
      }
      if (trail.length) updateTrail(now, delta);
    }

    function step(now) {
      const delta = Math.min((now - (previousTime ?? now)) / 1000, .045);
      previousTime = now;
      updateCode(now, delta);
      if (inputMode === 'mouse' || handPresent) {
        pairClock += delta * 1000;
        if (!pair && pairClock >= nextPairAt) spawnPair();
        if (pair) {
          pair.x -= Math.max(width / 4.8, 88) * OPTION_DRIFT_SCALE * delta;
          paintPair();
          const hit = inputMode === 'mouse' && pair.words.find(item => x >= pair.x - 10 && x <= pair.x + item.width + 10
            && Math.abs(y - height * item.row) <= 18);
          if (hit) collect(hit, now);
          else if (pair.x + pair.width < -8) clearPair();
        }
      }
      if (!signal.aborted) {
        refreshHover();
        frame = requestAnimationFrame(step);
      }
    }

    frame = requestAnimationFrame(step);
    try {
      // Keep startup on the original click so browsers allow the separate preview window.
      const input = startHandInput({
        host,
        onMove: point => {
          if (isTracking()) handPoint = point;
        },
        onSwipe: handleSwipe,
        onPresence: present => {
          if (!isTracking()) return;
          handPresent = present;
          if (!present) handPoint = null;
          refreshInputStatus();
        },
        onError: showHandError,
        onStatus: message => {
          if (!isTracking()) return;
          cameraStatus = message;
          refreshInputStatus();
        },
      });
      if (isTracking()) handInput = input;
      else input.dispose();
    } catch {
      showHandError('无法开启摄像头。');
    }
  }

  host.hidden = false;
  if (returnToTopics) showTopics(true);
  else showHome();
}
