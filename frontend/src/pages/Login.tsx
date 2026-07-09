import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ArrowRight, BarChart3, ShieldCheck, Sparkles } from 'lucide-react';
import { useLogin, useRegister } from '@/api/hooks';
import { authStore } from '@/lib/auth';
import { useIsAuthed } from '@/hooks/useAuth';
import { Button } from '@/components/ui/Button';
import { Input, Field } from '@/components/ui/Input';
import { ThemeToggle } from '@/components/ThemeToggle';

type Mode = 'login' | 'register';

export function LoginPage() {
  const authed = useIsAuthed();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('demo@muon.dev');
  const [password, setPassword] = useState('demo12345');
  const [displayName, setDisplayName] = useState('');

  const login = useLogin();
  const register = useRegister();
  const pending = login.isPending || register.isPending;
  const error = (login.error || register.error) as Error | null;

  if (authed) return <Navigate to="/" replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res =
        mode === 'login'
          ? await login.mutateAsync({ username: email.trim(), password })
          : await register.mutateAsync({ email: email.trim(), password, display_name: displayName.trim() });
      authStore.set({ token: res.token, user: res.user });
      navigate('/', { replace: true });
    } catch {
      /* surfaced via error state */
    }
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      {/* Brand / value panel */}
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-primary via-primary to-accent lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div
          className="pointer-events-none absolute inset-0 opacity-30"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 20%, rgba(255,255,255,0.25), transparent 40%), radial-gradient(circle at 80% 60%, rgba(255,255,255,0.18), transparent 45%)',
          }}
        />
        <div className="relative flex items-center gap-2.5 text-white">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 backdrop-blur">
            <svg viewBox="0 0 32 32" className="h-6 w-6">
              <circle cx="16" cy="16" r="4.5" fill="#fff" />
              <g stroke="#fff" strokeOpacity="0.85" strokeWidth="1.8" fill="none">
                <ellipse cx="16" cy="16" rx="11" ry="4.5" />
                <ellipse cx="16" cy="16" rx="11" ry="4.5" transform="rotate(60 16 16)" />
                <ellipse cx="16" cy="16" rx="11" ry="4.5" transform="rotate(120 16 16)" />
              </g>
            </svg>
          </span>
          <span className="text-xl font-semibold tracking-tight">Muon</span>
        </div>

        <div className="relative max-w-md text-white">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight">
            Analytics that show you <span className="text-white/80">what changed</span>.
          </h1>
          <p className="mt-4 text-white/75">
            Fast, privacy-first web &amp; product analytics — with built-in browser error tracking and
            release insights. Clearly nicer than the rest.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-white/85">
            {[
              { icon: BarChart3, text: 'Real-time traffic, funnels & goals' },
              { icon: Sparkles, text: 'Deltas vs previous period on every metric' },
              { icon: ShieldCheck, text: 'No cookies, no raw IPs — privacy by design' },
            ].map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/15">
                  <Icon className="h-4 w-4" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-white/60">© {new Date().getFullYear()} Muon Analytics</p>
      </div>

      {/* Form panel */}
      <div className="relative flex items-center justify-center px-5 py-10">
        <div className="absolute right-5 top-5">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent">
                <BarChart3 className="h-5 w-5 text-white" />
              </span>
              <span className="text-lg font-semibold text-fg">Muon</span>
            </div>
          </div>

          <h2 className="text-2xl font-semibold tracking-tight text-fg">
            {mode === 'login' ? 'Welcome back' : 'Create your account'}
          </h2>
          <p className="mt-1.5 text-sm text-fg-muted">
            {mode === 'login'
              ? 'Sign in to your Muon dashboard.'
              : 'Start tracking in minutes — no credit card needed.'}
          </p>

          <form onSubmit={submit} className="mt-7 space-y-4">
            {mode === 'register' && (
              <Field label="Display name" htmlFor="name">
                <Input
                  id="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Jane Doe"
                  autoComplete="name"
                />
              </Field>
            )}
            <Field label="Email" htmlFor="email">
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                autoComplete="email"
                required
              />
            </Field>
            <Field label="Password" htmlFor="password">
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
                minLength={6}
              />
            </Field>

            {error && (
              <div className="rounded-lg border border-negative/25 bg-negative/10 px-3 py-2 text-sm text-negative" role="alert">
                {error.message}
              </div>
            )}

            <Button type="submit" size="lg" className="w-full" loading={pending}>
              {mode === 'login' ? 'Sign in' : 'Create account'}
              {!pending && <ArrowRight className="h-4 w-4" />}
            </Button>
          </form>

          {mode === 'login' && (
            <div className="mt-4 rounded-lg border border-border bg-surface-2/60 px-3 py-2.5 text-xs text-fg-muted">
              <span className="font-medium text-fg">Demo account</span> · demo@muon.dev / demo12345
            </div>
          )}

          <p className="mt-6 text-center text-sm text-fg-muted">
            {mode === 'login' ? "Don't have an account?" : 'Already have an account?'}{' '}
            <button
              onClick={() => {
                setMode((m) => (m === 'login' ? 'register' : 'login'));
                login.reset();
                register.reset();
              }}
              className="font-medium text-primary hover:underline cursor-pointer"
            >
              {mode === 'login' ? 'Sign up' : 'Sign in'}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
