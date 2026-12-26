import { useSyncExternalStore } from 'react';

/**
 * Where profile pictures are fetched from, and what the page remembers about them.
 *
 * Every person has at most one picture, served at /api/avatars/<id>. A person with no picture
 * answers 404; that is remembered for the rest of the visit so a long list does not ask again
 * and again. When someone saves a new picture, `avatarChanged` forgets that and adds a new
 * ?v= number, so every place that shows them (the top bar, the sidebar, lists) updates at once.
 */
const versions = new Map<string, number>();
const missing = new Set<string>();
const listeners = new Set<() => void>();
let changes = 0;

function emit() {
  changes++;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Call after saving a new picture for `userId`. */
export function avatarChanged(userId: string) {
  versions.set(userId, Date.now());
  missing.delete(userId);
  emit();
}

/** Call when the server says a person has no picture. */
export function avatarMissing(userId: string) {
  if (missing.has(userId)) return;
  missing.add(userId);
  emit();
}

/** The picture's address, or null when the person has none (show their initials instead). */
export function useAvatarSrc(userId: string): string | null {
  useSyncExternalStore(subscribe, () => changes);
  if (missing.has(userId)) return null;
  const version = versions.get(userId);
  return `/api/avatars/${encodeURIComponent(userId)}${version ? `?v=${version}` : ''}`;
}

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');
