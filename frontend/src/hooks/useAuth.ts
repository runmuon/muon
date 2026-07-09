import { useSyncExternalStore } from 'react';
import { authStore, type AuthState } from '@/lib/auth';

/** Subscribe to the auth store; re-renders when the session changes. */
export function useAuth(): AuthState | null {
  return useSyncExternalStore(authStore.subscribe, authStore.get, () => null);
}

export function useIsAuthed(): boolean {
  return useAuth() !== null;
}
