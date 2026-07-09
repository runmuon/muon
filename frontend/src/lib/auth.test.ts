import { describe, it, expect, beforeEach } from 'vitest';
import { authStore, type AuthState } from './auth';

const sample: AuthState = {
  token: 'jwt-token-123',
  user: { id: 'u1', email: 'demo@muon.dev', username: 'demo@muon.dev', displayName: 'Demo' },
};

describe('authStore', () => {
  beforeEach(() => {
    localStorage.clear();
    authStore._resetForTest();
  });

  it('starts unauthenticated', () => {
    expect(authStore.isAuthed()).toBe(false);
    expect(authStore.get()).toBeNull();
    expect(authStore.getToken()).toBeNull();
  });

  it('persists and reads back a session', () => {
    authStore.set(sample);
    expect(authStore.isAuthed()).toBe(true);
    expect(authStore.getToken()).toBe('jwt-token-123');
    // survives a cold read
    authStore._resetForTest();
    expect(authStore.get()?.user.email).toBe('demo@muon.dev');
    expect(localStorage.getItem('muon.auth')).toContain('jwt-token-123');
  });

  it('clears the session', () => {
    authStore.set(sample);
    authStore.clear();
    expect(authStore.isAuthed()).toBe(false);
    expect(localStorage.getItem('muon.auth')).toBeNull();
  });

  it('notifies subscribers on change', () => {
    let hits = 0;
    const unsub = authStore.subscribe(() => hits++);
    authStore.set(sample);
    authStore.clear();
    expect(hits).toBe(2);
    unsub();
    authStore.set(sample);
    expect(hits).toBe(2);
  });

  it('tolerates corrupt storage', () => {
    localStorage.setItem('muon.auth', '{not json');
    authStore._resetForTest();
    expect(authStore.get()).toBeNull();
  });
});
