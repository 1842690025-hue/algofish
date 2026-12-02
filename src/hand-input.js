import { openHandPreview } from './hand-preview.js?v=1';
import { createHandAnchorTracker } from './hand-anchor.js?v=1';
import { createHandSwipeDetector } from './hand-swipe.js?v=4';
import { canvasPixelRatio } from './canvas-resolution.js';

const VISION_BASE = new URL('../vendor/mediapipe/', import.meta.url);
const FRAME_INTERVAL_MS = 1000 / 25;
const HAND_LOST_MS = 150;
const STARTUP_TIMEOUT_MS = 25000;
const MIN_FINGERTIP_DISTANCE = .10;
const INFERENCE_WIDTH = 640;
const INFERENCE_HEIGHT = 480;

function cameraIssue(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError': return '摄像头权限未开启。可在浏览器设置中允许摄像头，或用鼠标继续。';
    case 'NotFoundError':
    case 'DevicesNotFoundError': return '没有找到可用的摄像头。可以用鼠标继续。';
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError': return '摄像头无法启动，可能正被其他程序占用。可以用鼠标继续。';
    default: return '当前浏览器无法读取摄像头。可以用鼠标继续。';
  }
}

function createBackdrop(host) {
  const layer = document.createElement('div');
  layer.className = 'word-game-camera';
  layer.setAttribute('aria-hidden', 'true');
  const video = document.createElement('video');
  video.autoplay = true;
  video.playsInline = true;
  video.muted = true;
  video.defaultMuted = true;
  const canvas = document.createElement('canvas');
  layer.append(video, canvas);
  host.prepend(layer);
  return { layer, video, canvas };
}

function drawHand(canvas, source, landmarks, connections, fit, preview = false) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return null;
  const dpr = canvasPixelRatio(width, height, { nativeRatio: canvas.ownerDocument.defaultView?.devicePixelRatio });
  const pixelWidth = Math.round(width * dpr), pixelHeight = Math.round(height * dpr);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const context = canvas.getContext('2d');
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, width, height);
  if (!landmarks || !source.videoWidth || !source.videoHeight) return null;

  const ratio = fit === 'contain' ? Math.min(width / source.videoWidth, height / source.videoHeight)
    : Math.max(width / source.videoWidth, height / source.videoHeight);
  const videoWidth = source.videoWidth * ratio, videoHeight = source.videoHeight * ratio;
  const left = (width - videoWidth) / 2, top = (height - videoHeight) / 2;
  const points = landmarks.map(({ x, y }) => [left + (1 - x) * videoWidth, top + y * videoHeight]);

  context.lineWidth = preview ? 2 : 1.35;
  context.lineCap = 'round';
  context.strokeStyle = preview ? 'rgba(190, 232, 249, .92)' : 'rgba(165, 206, 225, .62)';
  context.beginPath();
  for (const { start, end } of connections) {
    context.moveTo(...points[start]);
    context.lineTo(...points[end]);
  }
  context.stroke();
  context.fillStyle = preview ? '#eaf8fd' : 'rgba(211, 238, 249, .74)';
  for (const [x, y] of points) {
    context.beginPath();
    context.arc(x, y, preview ? 2.6 : 1.8, 0, Math.PI * 2);
    context.fill();
  }
  return { width, height, videoWidth, videoHeight, left, top };
}

export function startHandInput({ host, onMove, onSwipe, onPresence, onError, onStatus }) {
  let disposed = false, preview, backdrop, stream, detector;
  let inferenceCanvas, inferenceContext;
  let raf = 0, frameWindow, startupTimer = 0, present = false;
  let previousSource, previousVideoTime, previousDetection = -Infinity, lastHandAt = -Infinity;
  let connections = [], activeAnchor;
  const anchorTracker = createHandAnchorTracker();
  const palmSwipe = createHandSwipeDetector();
  const fingerSwipe = createHandSwipeDetector({ minVerticalDistance: MIN_FINGERTIP_DISTANCE });

  function resetMotion() {
    anchorTracker.reset();
    palmSwipe.reset();
    fingerSwipe.reset();
    activeAnchor = undefined;
  }

  function cancelFrame() {
    if (!raf) return;
    try { frameWindow.cancelAnimationFrame(raf); } catch { /* The preview may have navigated. */ }
    raf = 0;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const track of stream?.getTracks() ?? []) track.stop();
    window.clearTimeout(startupTimer);
    cancelFrame();
    window.removeEventListener('pagehide', dispose);
    document.removeEventListener('visibilitychange', restartFrames);
    if (preview && !preview.window.closed) {
      try { preview.window.removeEventListener('pagehide', previewClosed); } catch { /* The preview may have navigated. */ }
    }
    if (backdrop) {
      backdrop.video.srcObject = null;
      backdrop.layer.remove();
    }
    preview?.dispose();
    detector?.close();
    if (inferenceCanvas) inferenceCanvas.width = inferenceCanvas.height = 0;
  }

  function fail(message) {
    if (disposed) return;
    dispose();
    onError(message);
  }

  function previewClosed() {
    fail('摄像头窗口已关闭。可以用鼠标继续，或返回议题重新开启选择。');
  }

  function setStatus(message) {
    preview.status.textContent = message;
    preview.status.hidden = !message;
    onStatus(message);
  }

  function setPresence(next) {
    if (present === next) return;
    present = next;
    preview.status.textContent = next ? '' : '请把手放入画面';
    preview.status.hidden = next;
    onPresence(next);
  }

  function restartFrames() {
    cancelFrame();
    if (document.visibilityState === 'visible' && backdrop?.video.paused) {
      backdrop.video.play().catch(() => {});
    }
    if (detector) scheduleFrame();
  }

  function scheduleFrame() {
    if (disposed || raf) return;
    frameWindow = document.hidden ? preview.window : window;
    raf = frameWindow.requestAnimationFrame(update);
  }

  function inferenceSource(video) {
    const { videoWidth, videoHeight } = video;
    const scale = Math.min(INFERENCE_WIDTH / videoWidth, INFERENCE_HEIGHT / videoHeight);
    if (scale >= 1) return video;
    if (!inferenceCanvas) {
      inferenceCanvas = document.createElement('canvas');
      inferenceContext = inferenceCanvas.getContext('2d', { alpha: false });
    }
    if (!inferenceContext) return video;
    const width = Math.max(1, Math.round(videoWidth * scale));
    const height = Math.max(1, Math.round(videoHeight * scale));
    if (inferenceCanvas.width !== width || inferenceCanvas.height !== height) {
      inferenceCanvas.width = width;
      inferenceCanvas.height = height;
    }
    // Resize only the inference frame so the video and its landmarks stay aligned.
    inferenceContext.drawImage(video, 0, 0, width, height);
    return inferenceCanvas;
  }

  function update() {
    raf = 0;
    if (disposed) return;
    if (preview.window.closed) {
      previewClosed();
      return;
    }
    try {
      const now = performance.now();
      const video = !document.hidden && backdrop.video.readyState >= 2 ? backdrop.video : preview.video;
      if (video.readyState >= 2 && now - previousDetection >= FRAME_INTERVAL_MS &&
          (video !== previousSource || video.currentTime !== previousVideoTime)) {
        previousSource = video;
        previousVideoTime = video.currentTime;
        previousDetection = now;
        const landmarks = detector.detectForVideo(inferenceSource(video), now).landmarks[0];
        const tracked = anchorTracker.update(landmarks, now);
        const visibleHand = tracked ? landmarks : null;
        const projected = drawHand(backdrop.canvas, video, visibleHand, connections, 'cover');
        drawHand(preview.canvas, video, visibleHand, connections, 'contain', true);
        if (tracked) {
          lastHandAt = now;
          setPresence(true);
          const { point, anchor } = tracked;
          if (anchor !== activeAnchor) {
            palmSwipe.reset();
            fingerSwipe.reset();
            activeAnchor = anchor;
          }
          if (projected) {
            const { left, top, width, height, videoWidth, videoHeight } = projected;
            onMove({ x: (left + point.x * videoWidth) / width, y: (top + point.y * videoHeight) / height });
          }
          const direction = (anchor === 'palm' ? palmSwipe : fingerSwipe).update(point, now);
          if (direction) onSwipe(direction);
        } else {
          resetMotion();
        }
      }
      if (present && now - lastHandAt > HAND_LOST_MS) {
        resetMotion();
        setPresence(false);
        drawHand(backdrop.canvas, video, null, connections, 'cover');
        drawHand(preview.canvas, video, null, connections, 'contain', true);
      }
      scheduleFrame();
    } catch (error) {
      console.warn('Hand tracking stopped.', error);
      fail('手势识别中断。可以用鼠标继续，或重新开启选择。');
    }
  }

  async function initialize() {
    let awaitingCamera = true;
    try {
      setStatus('请在浏览器中允许使用摄像头');
      const acquired = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
        audio: false,
      });
      if (disposed) {
        acquired.getTracks().forEach(track => track.stop());
        return;
      }
      stream = acquired;
      stream.getVideoTracks().forEach(track => track.addEventListener('ended', () =>
        fail('摄像头连接已中断。可以用鼠标继续。'), { once: true }));
      backdrop.video.srcObject = stream;
      preview.video.srcObject = stream;
      backdrop.video.play().catch(() => {});
      startupTimer = window.setTimeout(() => fail('手势识别加载超时。可以用鼠标继续，或重新开启选择。'), STARTUP_TIMEOUT_MS);
      await preview.video.play();
      if (disposed) return;
      awaitingCamera = false;
      setStatus('正在加载手势识别…');
      const { FilesetResolver, HandLandmarker } = await import(new URL('vision_bundle.mjs', VISION_BASE).href);
      if (disposed) return;
      const fileset = await FilesetResolver.forVisionTasks(new URL('wasm', VISION_BASE).href);
      if (disposed) return;
      const model = await HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: new URL('hand_landmarker.task', VISION_BASE).href, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numHands: 1,
      });
      if (disposed) {
        model.close();
        return;
      }
      detector = model;
      connections = HandLandmarker.HAND_CONNECTIONS;
      window.clearTimeout(startupTimer);
      setStatus('');
      preview.status.textContent = '请把手放入画面';
      preview.status.hidden = false;
      scheduleFrame();
    } catch (error) {
      if (disposed) return;
      if (!awaitingCamera) console.warn('Could not load MediaPipe Hand Landmarker.', error);
      fail(awaitingCamera ? cameraIssue(error) : '当前浏览器无法运行手势识别。可以用鼠标继续。');
    }
  }

  const cameraPolicy = document.permissionsPolicy ?? document.featurePolicy;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia ||
      !window.WebAssembly || cameraPolicy?.allowsFeature?.('camera') === false) {
    queueMicrotask(() => fail('当前浏览器或网页环境不支持摄像头手势。可以用鼠标继续，或在支持摄像头的浏览器中打开。'));
    return { dispose };
  }
  preview = openHandPreview();
  if (!preview) {
    queueMicrotask(() => fail('浏览器拦截了摄像头窗口。可允许弹出窗口后重试，或用鼠标继续。'));
    return { dispose };
  }
  backdrop = createBackdrop(host);
  preview.window.addEventListener('pagehide', previewClosed);
  window.addEventListener('pagehide', dispose);
  document.addEventListener('visibilitychange', restartFrames);
  void initialize();
  return { dispose };
}
