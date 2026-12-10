import { useCallback, useState } from 'react';
import { config } from '../config';
import { storage } from '../storage';

const { minM, maxM, defaultM } = config.app.radius;

/**
 * Radius in metres, remembered per device. `remember: false` changes it for this visit only (a
 * repeat visit looking wider, PLAN.md step 8).
 */
export function useRadius(): [number, (r: number, opts?: { remember?: boolean }) => void] {
  const [radius, setRadiusState] = useState(() => {
    const saved = Number(storage.get('radius'));
    return saved >= minM && saved <= maxM ? saved : defaultM;
  });
  const setRadius = useCallback((r: number, opts?: { remember?: boolean }) => {
    if (opts?.remember !== false) storage.set('radius', String(r));
    setRadiusState(r);
  }, []);
  return [radius, setRadius];
}
