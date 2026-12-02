export function openHandPreview() {
  let preview;
  try {
    preview = window.open('', '_blank', 'popup=yes,width=640,height=520,resizable=yes');
    if (!preview || preview.closed) return null;

    const doc = preview.document;
    doc.title = '摄像头预览 · 游于网内';
    doc.documentElement.lang = 'zh-CN';
    Object.assign(doc.body.style, {
      position: 'fixed', inset: '0', margin: '0', overflow: 'hidden',
      background: '#020408', color: '#dfe6ef', colorScheme: 'dark',
      fontFamily: '"PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
    });

    const video = doc.createElement('video');
    video.autoplay = true;
    video.playsInline = true;
    video.defaultMuted = true;
    video.muted = true;
    video.setAttribute('aria-label', '摄像头实时画面');
    Object.assign(video.style, {
      position: 'absolute', inset: '0', width: '100%', height: '100%',
      objectFit: 'contain', transform: 'scaleX(-1)',
    });

    const canvas = doc.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, {
      position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none',
    });

    const status = doc.createElement('div');
    status.setAttribute('role', 'status');
    status.textContent = '等待摄像头…';
    Object.assign(status.style, {
      position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)',
      boxSizing: 'border-box', width: 'max-content', maxWidth: 'calc(100% - 32px)',
      padding: '8px 12px', fontSize: '13px', textAlign: 'center',
      background: 'rgba(2, 4, 8, .74)', pointerEvents: 'none',
    });
    doc.body.replaceChildren(video, canvas, status);

    return {
      window: preview, video, canvas, status,
      dispose() {
        video.srcObject = null;
        if (!preview.closed) preview.close();
      },
    };
  } catch {
    preview?.close();
    return null;
  }
}
