import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import type { ActivityLog } from '../types';
import { apiFetch } from '../lib/api';
import { formatTimestamp } from '../lib/format';

interface LogsViewProps {
  token: string;
}

const ACTION_LABELS: Record<string, string> = {
  ADMIN_SETUP: 'Admin Initialized',
  LOGIN_SUCCESS: 'Sign In',
  LOGIN_FAILED: 'Failed Sign In',
  LOGIN_BLOCKED: 'Blocked Sign In',
  LOGOUT: 'Sign Out',
  ENTRY_CREATED: 'Fuel Entry Created',
  ENTRY_UPDATED: 'Fuel Entry Updated',
  ENTRY_DELETED: 'Fuel Entry Deleted',
  REPORT_EXPORTED_EXCEL: 'Excel Exported',
  REPORT_PRINTED_A4: 'A4 Report Printed',
  USER_CREATED: 'User Created',
  USER_UPDATED: 'User Updated',
  USER_DELETED: 'User Deleted',
  VEHICLE_PROFILE_CREATED: 'Vehicle Setup Created',
  VEHICLE_PROFILE_UPDATED: 'Vehicle Setup Updated',
  VEHICLE_PROFILE_DELETED: 'Vehicle Setup Deleted',
  SAMPLE_DATA_LOADED: 'Sample Data Loaded',
};

export function LogsView({ token }: LogsViewProps) {
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [actionOptions, setActionOptions] = useState<string[]>([]);
  const [selectedAction, setSelectedAction] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (selectedAction) params.set('action', selectedAction);
      if (search.trim()) params.set('search', search.trim());
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await apiFetch<{ logs: ActivityLog[]; actionOptions: string[] }>(`/api/logs${qs}`, {
        token,
      });
      setLogs(res.logs);
      setActionOptions(res.actionOptions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load activity logs.');
    } finally {
      setLoading(false);
    }
  }, [token, selectedAction, search]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Activity Audit Logs
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Complete audit trail of sign-ins, fuel data entries, edits, deletions, exports, and permission changes.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchLogs}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Filter Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search username, vehicle no, slip no, or details..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
          />
        </div>

        <select
          value={selectedAction}
          onChange={(e) => setSelectedAction(e.target.value)}
          aria-label="Filter by log action"
          className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none sm:w-56"
        >
          <option value="">All Actions</option>
          {actionOptions.map((act) => (
            <option key={act} value={act}>
              {ACTION_LABELS[act] ?? act}
            </option>
          ))}
        </select>
      </section>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Audit Log Table */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">User / Role</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Details</th>
                <th className="px-4 py-3">Client IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading && logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-slate-500">
                    Loading audit logs...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-slate-500">
                    No activity logs match the current filter.
                  </td>
                </tr>
              ) : (
                logs.map((log) => {
                  const isAlert = log.action === 'LOGIN_FAILED' || log.action === 'LOGIN_BLOCKED' || log.action === 'ENTRY_DELETED' || log.action === 'USER_DELETED';
                  return (
                    <tr key={log.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-mono-num text-slate-600 whitespace-nowrap">
                        {formatTimestamp(log.created_at)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="font-semibold text-slate-900">{log.username}</span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span className="text-slate-500">
                          {log.user_role === 'admin'
                            ? 'Admin'
                            : log.user_role === 'super_user'
                              ? 'User (Super Level)'
                              : log.user_role === 'user'
                                ? 'User'
                                : log.user_role}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            isAlert ? 'text-red-700' : 'text-slate-800'
                          }`}
                        >
                          {ACTION_LABELS[log.action] ?? log.action}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-700 max-w-xl">{log.details}</td>
                      <td className="px-4 py-3 font-mono-num text-slate-500 whitespace-nowrap">
                        {log.ip_address || '-'}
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
  );
}
