'use client';

import { useEffect, useRef, useState } from 'react';

// Like the customer screen: a click (or any key) makes the window full screen. F11 does not set
// document.fullscreenElement, so a window that covers its whole screen also counts.
// Sound: browsers only start a video with sound by itself where allowed (the Edge autoplay setting, see
// README); otherwise it starts muted and the same click turns the sound on.
// The video is downloaded once and every loop plays from memory: streamed, a browser may fetch it again on
// each loop, and at this size that would use up the hosting plan's data allowance within hours.
const RETRY_SECONDS = 30; // download failed (no internet yet): try again after this long

export default function SignageVideo({ src }) {
  const video = useRef(null);
  const [fullscreen, setFullscreen] = useState(true);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    let url = null;
    let retry = null;
    let stopped = false;
    const load = () => {
      fetch(src)
        .then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.blob(); })
        .then((blob) => {
          if (stopped) return;
          url = URL.createObjectURL(blob);
          const v = video.current;
          v.src = url;
          v.muted = false;
          v.play().catch(() => { v.muted = true; setMuted(true); v.play().catch(() => {}); });
        })
        .catch(() => { if (!stopped) retry = setTimeout(load, RETRY_SECONDS * 1000); });
    };
    load();
    return () => { stopped = true; clearTimeout(retry); if (url) URL.revokeObjectURL(url); };
  }, [src]);

  useEffect(() => {
    const update = () => setFullscreen(Boolean(document.fullscreenElement)
      || (window.innerWidth >= window.screen.width - 2 && window.innerHeight >= window.screen.height - 2));
    update();
    document.addEventListener('fullscreenchange', update);
    window.addEventListener('resize', update);
    window.addEventListener('keydown', start);
    return () => {
      document.removeEventListener('fullscreenchange', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('keydown', start);
    };
  }, []);

  function start() {
    const v = video.current;
    if (v?.muted) { v.muted = false; setMuted(false); v.play().catch(() => {}); }
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  }

  const ready = fullscreen && !muted;
  return (
    <main className={ready ? 'signage signage-full' : 'signage'} onClick={ready ? undefined : start}>
      <video ref={video} loop playsInline />
      {!ready && <p className="cs-setup">Click anywhere for full screen{muted ? ' and sound' : ''}.</p>}
    </main>
  );
}
