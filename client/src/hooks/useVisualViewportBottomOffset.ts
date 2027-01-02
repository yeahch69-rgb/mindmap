import { useEffect, useState } from 'react';

/**
 * Tracks the bottom keyboard occlusion height on browsers where the visual viewport
 * shrinks without resizing the layout viewport (primarily iOS Safari & some mobile browsers).
 * On Android Capacitor WebView (where MainActivity already applies IME padding to bridgeRoot)
 * and desktop browsers, this cleanly returns 0.
 */
export function useVisualViewportBottomOffset(active: boolean): number {
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    if (!active || typeof window === 'undefined' || !window.visualViewport) {
      setOffset(0);
      return;
    }

    const vv = window.visualViewport;
    const update = () => {
      const next = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      setOffset(next > 40 ? next : 0);
    };

    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, [active]);

  return offset;
}
