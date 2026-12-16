import { useCallback, useSyncExternalStore } from 'react';
import { classifier, type ModelStatus } from './model/client.ts';

/** `drill` opens a family share link (`#/drill?d=...`); it is not in the navigation. */
export type Route = 'check' | 'practice' | 'about' | 'drill';
const ROUTES: readonly Route[] = ['check', 'practice', 'about', 'drill'];

export function parseRoute(hash: string): Route {
  const name = hash.replace(/^#\/?/, '').split(/[/?]/)[0];
  return (ROUTES as readonly string[]).includes(name) ? (name as Route) : 'check';
}

function subscribeHash(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

/** Hash-based route (`#/check`, `#/practice`, `#/about`, `#/drill?d=...`) for static hosting. */
export function useHashRoute(): [Route, (route: Route) => void] {
  const route = useSyncExternalStore(
    subscribeHash,
    () => parseRoute(window.location.hash),
    () => 'check' as Route,
  );
  const navigate = useCallback((next: Route) => {
    window.location.hash = `/${next}`;
  }, []);
  return [route, navigate];
}

export function useModelStatus(): ModelStatus {
  return useSyncExternalStore(classifier.subscribe, classifier.getStatus, classifier.getStatus);
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Move focus to an element (a heading with tabIndex -1) and bring it into view. */
export function focusAndReveal(el: HTMLElement | null): void {
  if (!el) return;
  el.focus({ preventScroll: true });
  el.scrollIntoView?.({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
}
