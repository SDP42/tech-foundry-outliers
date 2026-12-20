import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

export const REPO = 'https://github.com/SDP42/tech-foundry-outliers';
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const read = () => location.hash.replace(/^#/, '') || '/';
let path = read();
const listeners = new Set<() => void>();
let origin = { x: innerWidth / 2, y: innerHeight / 2 };
addEventListener('pointerdown', e => { origin = { x: e.clientX, y: e.clientY }; }, { capture: true, passive: true });

/** The new page opens as a growing circle from the spot that was clicked. */
addEventListener('hashchange', () => {
  const next = read();
  if (next === path) return;
  const swap = () => { path = next; flushSync(() => listeners.forEach(l => l())); scrollTo({ top: 0, behavior: 'instant' }); };
  if (!document.startViewTransition || reducedMotion()) return swap();
  const r = Math.hypot(Math.max(origin.x, innerWidth - origin.x), Math.max(origin.y, innerHeight - origin.y));
  const root = document.documentElement.style;
  root.setProperty('--vt-x', `${origin.x}px`); root.setProperty('--vt-y', `${origin.y}px`); root.setProperty('--vt-r', `${r}px`);
  document.startViewTransition(swap);
});

export const usePath = () => useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l); }, () => path);
