/* ---------------------------------------------------------------------------
   Auth store — JWT persisted in localStorage['muon.auth'].
   A tiny observable so React can subscribe via useSyncExternalStore.
--------------------------------------------------------------------------- */

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  displayName?: string;
}

export interface AuthState {
  token: string;
  user: AuthUser;
}

const STORAGE_KEY = 'muon.auth';

type Listener = () => void;
const listeners = new Set<Listener>();

let cache: AuthState | null | undefined;

function read(): AuthState | null {
  if (cache !== undefined) return cache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    cache = raw ? (JSON.parse(raw) as AuthState) : null;
  } catch {
    cache = null;
  }
  return cache;
}

function emit() {
  for (const l of listeners) l();
}

export const authStore = {
  get(): AuthState | null {
    return read();
  },
  getToken(): string | null {
    return read()?.token ?? null;
  },
  isAuthed(): boolean {
    return !!read()?.token;
  },
  set(state: AuthState) {
    cache = state;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* ignore quota / disabled storage */
    }
    emit();
  },
  clear() {
    cache = null;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    emit();
  },
  subscribe(l: Listener): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  /** Test helper — reset in-memory cache so localStorage is re-read. */
  _resetForTest() {
    cache = undefined;
  },
};
