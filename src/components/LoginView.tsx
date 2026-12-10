import React, { useState } from 'react';
import { Eye, EyeOff, Fuel, Lock, ShieldCheck, User } from 'lucide-react';
import type { AuthStatus, AuthUser } from '../types';
import { apiFetch, ApiError } from '../lib/api';

interface LoginViewProps {
  authStatus: AuthStatus;
  onAuthenticated: (payload: { token: string; user: AuthUser; dbMode: 'turso' | 'local-libsql' }) => void;
}

const LOGIN_BACKDROP_URL = '/src/assets/images/fleet_login_backdrop_1796811824945.jpg';

export function LoginView({ authStatus, onAuthenticated }: LoginViewProps) {
  const isSetupMode = authStatus.needsAdminSetup;

  const [username, setUsername] = useState(isSetupMode ? 'admin' : '');
  const [fullName, setFullName] = useState(isSetupMode ? 'Fleet Administrator' : '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [backdropFailed, setBackdropFailed] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isSetupMode) {
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (isSetupMode) {
        const res = await apiFetch<{
          token: string;
          user: AuthUser;
          dbMode: 'turso' | 'local-libsql';
        }>('/api/auth/setup-admin', {
          method: 'POST',
          body: { username: username.trim(), full_name: fullName.trim(), password },
        });
        onAuthenticated(res);
      } else {
        const res = await apiFetch<{
          token: string;
          user: AuthUser;
          dbMode: 'turso' | 'local-libsql';
        }>('/api/auth/login', {
          method: 'POST',
          body: { username: username.trim(), password },
        });
        onAuthenticated(res);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach server. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 grid grid-cols-1 lg:grid-cols-12">
      {/* Left Architectural Visual Panel */}
      <div className="relative hidden lg:flex lg:col-span-7 flex-col justify-between overflow-hidden bg-slate-900 p-12 text-white">
        {!backdropFailed ? (
          <img
            src={LOGIN_BACKDROP_URL}
            alt="Commercial logistics fleet depot at dawn"
            referrerPolicy="no-referrer"
            onError={() => setBackdropFailed(true)}
            className="absolute inset-0 h-full w-full object-cover opacity-55"
          />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/55 to-slate-950/40" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-600 text-white">
            <Fuel className="h-5 w-5" />
          </div>
          <span className="text-lg font-semibold tracking-tight">FleetFuel Ledger</span>
        </div>

        <div className="relative z-10 max-w-xl space-y-5">
          <p className="text-sm font-medium text-teal-300">
            Fleet Fuel Consumption & Expense Management
          </p>
          <h1 className="text-4xl font-semibold tracking-tight leading-tight text-balance">
            Precision fuel accounting for every vehicle in your fleet.
          </h1>
          <p className="text-sm leading-relaxed text-slate-300">
            Track odometer mileage, per-liter fuel efficiency, verified receipt slips, and
            audit-ready Summary, Details, and Excel reports backed by Turso Database.
          </p>

          <div className="grid grid-cols-3 gap-6 pt-6 border-t border-white/15">
            <div>
              <div className="text-xs text-slate-400">Odometer Ledger</div>
              <div className="mt-1 text-sm font-medium text-white">Auto KM & km/L</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Slip Archive</div>
              <div className="mt-1 text-sm font-medium text-white">Instant Preview</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Exports</div>
              <div className="mt-1 text-sm font-medium text-white">Print, PDF & XLSX</div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="lg:col-span-5 flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-16 bg-white">
        <div className="mx-auto w-full max-w-md">
          <div className="mb-8 lg:hidden flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Fuel className="h-5 w-5" />
            </div>
            <span className="text-lg font-semibold tracking-tight text-slate-900">
              FleetFuel Ledger
            </span>
          </div>

          <div className="mb-8 space-y-2">
            <div className="text-xs font-medium text-slate-500">
              {isSetupMode ? 'Initial System Setup · First-Run Administrator' : 'Fleet Operations Portal · Sign In'}
            </div>
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
              {isSetupMode ? 'Create Administrator Account' : 'Sign in to your account'}
            </h2>
            <p className="text-sm text-slate-600">
              {isSetupMode
                ? 'Set up the primary administrator account to unlock fuel entry, user permissions, and activity audit logs.'
                : 'Enter your username and password to access the fleet portal.'}
            </p>
          </div>

          {authStatus.isVercelWithoutTurso && (
            <div
              role="status"
              className="mb-6 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900"
            >
              <strong>Turso Database not detected in Production:</strong> Open your Vercel{' '}
              <strong>Project → Settings → Environment Variables</strong>, add{' '}
              <code className="font-mono-num font-semibold">TURSO_DATABASE_URL</code> and{' '}
              <code className="font-mono-num font-semibold">TURSO_AUTH_TOKEN</code> with{' '}
              <strong>Production</strong> checked, then <strong>Redeploy</strong>.
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="login-username" className="block text-sm font-medium text-slate-700 mb-1.5">
                Username
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-username"
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. admin"
                  className="w-full rounded-lg border border-slate-300 bg-white pl-10 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
              </div>
            </div>

            {isSetupMode && (
              <div>
                <label htmlFor="setup-fullname" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Full Name
                </label>
                <input
                  id="setup-fullname"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Fleet Manager Name"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
              </div>
            )}

            <div>
              <label htmlFor="login-password" className="block text-sm font-medium text-slate-700 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isSetupMode ? 'Minimum 6 characters' : 'Enter your password'}
                  className="w-full rounded-lg border border-slate-300 bg-white pl-10 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {isSetupMode && (
              <div>
                <label htmlFor="setup-confirm" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Confirm Password
                </label>
                <input
                  id="setup-confirm"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:ring-offset-2 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {submitting
                ? isSetupMode
                  ? 'Creating Administrator...'
                  : 'Signing In...'
                : isSetupMode
                ? 'Initialize Admin Account'
                : 'Sign In'}
            </button>
          </form>

          <div className="mt-8 pt-6 border-t border-slate-200 space-y-2 text-xs text-slate-500">
            <div className="flex items-center gap-2 text-slate-600 font-medium">
              <ShieldCheck className="h-4 w-4 text-teal-600 shrink-0" />
              <span>Role-Based Access & Full Activity Logging</span>
            </div>
            <p className="leading-relaxed">
              User accounts receive Dashboard & Report access only. Admin accounts have full access
              to Data Entry, User Permissions, and Audit Logs. All sign-ins and actions are logged.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
