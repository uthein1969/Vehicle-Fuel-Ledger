import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Trash2, UserPlus, X } from 'lucide-react';
import type { AuthUser, ManagedUser, UserRole } from '../types';
import { apiFetch, ApiError } from '../lib/api';
import { formatTimestamp } from '../lib/format';

interface UsersViewProps {
  token: string;
  currentUser: AuthUser;
}

export function UsersView({ token, currentUser }: UsersViewProps) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Create user form state
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('user');
  const [creating, setCreating] = useState(false);

  // Password reset inline modal
  const [resetTarget, setResetTarget] = useState<ManagedUser | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetting, setResetting] = useState(false);

  // Delete confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ users: ManagedUser[] }>('/api/users', { token });
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setCreating(true);
    try {
      await apiFetch('/api/users', {
        method: 'POST',
        token,
        body: {
          username: username.trim(),
          full_name: fullName.trim(),
          password,
          role,
        },
      });
      setUsername('');
      setFullName('');
      setPassword('');
      setRole('user');
      setSuccessMsg('User account created successfully.');
      await loadUsers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create user.');
    } finally {
      setCreating(false);
    }
  };

  const handleRoleChange = async (target: ManagedUser, nextRole: UserRole) => {
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/users/${target.id}`, {
        method: 'PATCH',
        token,
        body: { role: nextRole },
      });
      setSuccessMsg(`Updated menu permissions for ${target.username}.`);
      await loadUsers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update role.');
    }
  };

  const handleToggleActive = async (target: ManagedUser) => {
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/users/${target.id}`, {
        method: 'PATCH',
        token,
        body: { is_active: !target.is_active },
      });
      setSuccessMsg(
        `${target.username} is now ${!target.is_active ? 'active' : 'disabled'}.`
      );
      await loadUsers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update user status.');
    }
  };

  const handleSubmitResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setError(null);
    setSuccessMsg(null);
    setResetting(true);
    try {
      await apiFetch(`/api/users/${resetTarget.id}`, {
        method: 'PATCH',
        token,
        body: { password: resetPassword },
      });
      setSuccessMsg(`Password updated for ${resetTarget.username}.`);
      setResetTarget(null);
      setResetPassword('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to reset password.');
    } finally {
      setResetting(false);
    }
  };

  const handleDeleteUser = async (id: number) => {
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/users/${id}`, { method: 'DELETE', token });
      setConfirmDeleteId(null);
      setSuccessMsg('User deleted.');
      await loadUsers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete user.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">
          Users & Menu Permissions
        </h1>
        <p className="mt-0.5 text-xs text-slate-500">
          Assign User (Dashboard & Report Only), User (Super Level), or Admin (All Functions).
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {successMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {successMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Create User Panel */}
        <section className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-teal-700" />
            <h2 className="text-sm font-semibold text-slate-900">Add New Account</h2>
          </div>

          <form onSubmit={handleCreateUser} className="space-y-4">
            <div>
              <label htmlFor="new-username" className="block text-xs font-medium text-slate-700 mb-1">
                Username
              </label>
              <input
                id="new-username"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. fleet_viewer"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="new-fullname" className="block text-xs font-medium text-slate-700 mb-1">
                Full Name
              </label>
              <input
                id="new-fullname"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. U Kyaw Zin"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="new-password" className="block text-xs font-medium text-slate-700 mb-1">
                Initial Password
              </label>
              <input
                id="new-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="new-role" className="block text-xs font-medium text-slate-700 mb-1">
                Menu Permission
              </label>
              <select
                id="new-role"
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                <option value="user">User — Dashboard & Report Only</option>
                <option value="super_user">User (Super Level) — Dashboard, Entry, Setup & Reports</option>
                <option value="admin">Admin — All Functions</option>
              </select>
              <p className="mt-1.5 text-xs text-slate-500">
                {role === 'user'
                  ? 'Can view Dashboard, Vehicle Details, Slip Previews, A4 Landscape Reports, and Excel Export.'
                  : role === 'super_user'
                    ? 'Access to Dashboard, Fuel Data Entry, Vehicle Setup, and Reports (A4 / Excel).'
                    : 'Full access including Fuel Data Entry, Vehicle Setup, User Management, and Activity Logs.'}
              </p>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              {creating ? 'Creating Account...' : 'Create User'}
            </button>
          </form>
        </section>

        {/* User List Table */}
        <section className="lg:col-span-8 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Registered Accounts ({users.length})
            </h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="px-5 py-3">User</th>
                  <th className="px-4 py-3">Menu Permission</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-slate-500">
                      Loading users...
                    </td>
                  </tr>
                ) : (
                  users.map((u) => {
                    const isSelf = u.id === currentUser.id;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/90">
                        <td className="px-5 py-3.5">
                          <div className="font-semibold text-slate-900">
                            {u.full_name} {isSelf ? '(You)' : ''}
                          </div>
                          <div className="font-mono-num text-slate-500">@{u.username}</div>
                        </td>
                        <td className="px-4 py-3.5">
                          <select
                            value={u.role}
                            onChange={(e) => handleRoleChange(u, e.target.value as UserRole)}
                            aria-label={`Menu permission for ${u.username}`}
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
                          >
                            <option value="user">User (Dashboard & Report Only)</option>
                            <option value="super_user">User (Super Level)</option>
                            <option value="admin">Admin (All Functions)</option>
                          </select>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleToggleActive(u)}
                            className={`text-xs font-medium hover:underline cursor-pointer ${
                              u.is_active ? 'text-emerald-700' : 'text-red-600'
                            }`}
                          >
                            {u.is_active ? 'Active' : 'Disabled'}
                          </button>
                        </td>
                        <td className="px-4 py-3.5 font-mono-num text-slate-500 whitespace-nowrap">
                          {formatTimestamp(u.created_at)}
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          {confirmDeleteId === u.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDeleteUser(u.id)}
                                className="rounded bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700 cursor-pointer"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded border border-slate-200 px-2 py-1 text-xs text-slate-600 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setResetTarget(u);
                                  setResetPassword('');
                                }}
                                title="Reset password"
                                className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                              </button>
                              {!isSelf && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(u.id)}
                                  title="Delete account"
                                  className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Reset Password Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setResetTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-slate-900">
                Reset Password — @{resetTarget.username}
              </h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded p-1 text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitResetPassword} className="space-y-4">
              <div>
                <label htmlFor="reset-pwd-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                  New Password
                </label>
                <input
                  id="reset-pwd-input"
                  type="password"
                  required
                  minLength={6}
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resetting}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  {resetting ? 'Updating...' : 'Save Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
