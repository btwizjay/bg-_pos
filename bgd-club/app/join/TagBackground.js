'use client';

import { useEffect, useState } from 'react';
import Scanner from './Scanner';

// The Scanner field in the brand red: Oxblood base lines, Signal Red bands and Plaster at the brightest peaks,
// on Gallery Black. The scan runs diagonally, like the cut in the B mark.
// quiet: a dimmer field for behind the member card, so the card stays the brightest thing on screen.
export default function TagBackground({ quiet = false }) {
  // Rendered only in the browser, and only where WebGL 2 exists; otherwise the plain black page shows.
  const [mode, setMode] = useState(null);

  useEffect(() => {
    const canvas = document.createElement('canvas');
    if (!canvas.getContext('webgl2')) return;
    setMode(window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'still' : 'moving');
  }, []);

  if (!mode) return null;
  const still = mode === 'still';
  return (
    <div className="tag-bg" aria-hidden="true">
      <Scanner
        color1="#7A1712"
        color2="#F60504"
        color3="#EFE9E1"
        scanDirection="diagonal"
        speed={still ? 0 : 0.35}
        sweepSpeed={still ? 0 : 0.18}
        sweepWidth={1.8}
        sweepFalloff={5}
        scale={1.6}
        frequency={1.8}
        ripple={0.2}
        bandDensity={10}
        lineSharpness={6}
        glow={0.18}
        colorSpread={0.35}
        brightness={quiet ? 0.42 : 0.7}
        contrast={1.2}
        softness={1.6}
        vignette={0.7}
        scanline
        grain={!still}
        grainIntensity={0.035}
        opacity={quiet ? 0.55 : 0.9}
        mouseInteraction={!still && !quiet}
        mouseRadius={0.45}
        mouseStrength={0.35}
      />
    </div>
  );
}
