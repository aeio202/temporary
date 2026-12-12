import { useEffect, useRef, useState } from 'react';

// Animates a number from its previous value to the new one (ease-out), for KPI tiles.
export function useCountUp(value, ms = 700) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (value == null || Number.isNaN(value)) return setShown(value);
    const start = performance.now();
    const a = from.current ?? value;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || a === value) {
      from.current = value;
      return setShown(value);
    }
    let raf;
    const step = (t) => {
      const k = Math.min(1, (t - start) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(a + (value - a) * e);
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => {
      from.current = value;
      cancelAnimationFrame(raf);
    };
  }, [value, ms]);
  return shown;
}
