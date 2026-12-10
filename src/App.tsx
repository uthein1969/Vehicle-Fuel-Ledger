import React, { useCallback, useEffect, useState } from 'react';
import {
  Car,
  ClipboardList,
  FilePlus2,
  FileSpreadsheet,
  Fuel,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Users,
  X,
} from 'lucide-react';
import type {
  AppView,
  AuthStatus,
  AuthUser,
  DashboardData,
  FuelEntry,
  FuelFilters,
  VehicleProfile,
} from './types';
import { apiFetch, ApiError, buildFilterQuery, downloadExcelReport } from './lib/api';
import { LoginView } from './components/LoginView';
import { DashboardView } from './components/DashboardView';
import { VehicleDetailView } from './components/VehicleDetailView';
import { FuelEntryFormView } from './components/FuelEntryFormView';
import { VehicleSetupView } from './components/VehicleSetupView';
import { ReportsView } from './components/ReportsView';
import { UsersView } from './components/UsersView';
import { LogsView } from './components/LogsView';
import { SlipPreviewModal } from './components/SlipPreviewModal';

const EMPTY_FILTERS: FuelFilters = {
  vehicleNo: '',
  startDate: '',
  endDate: '',
  petrolShop: '',
  search: '',
};

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Auth session token kept strictly in React memory (never persisted to localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [dbMode, setDbMode] = useState<'turso' | 'local-libsql'>('local-libsql');

  // App navigation state
  const [view, setView] = useState<AppView>('dashboard');
  const [selectedVehicleNo, setSelectedVehicleNo] = useState<string | null>(null);
  const [editingEntry, setEditingEntry] = useState<FuelEntry | null>(null);
  const [previewSlipEntry, setPreviewSlipEntry] = useState<FuelEntry | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Dashboard / report data & shared filters
  const [filters, setFilters] = useState<FuelFilters>(EMPTY_FILTERS);
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [vehicleProfiles, setVehicleProfiles] = useState<VehicleProfile[]>([]);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [sampleLoading, setSampleLoading] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const loadAuthStatus = useCallback(async () => {
    setStatusError(null);
    try {
      const status = await apiFetch<AuthStatus>('/api/auth/status');
      setAuthStatus(status);
      setDbMode(status.dbMode);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to connect to server.');
    }
  }, []);

  useEffect(() => {
    loadAuthStatus();
  }, [loadAuthStatus]);

  const handleSessionExpired = useCallback(() => {
    setToken(null);
    setUser(null);
    setDashboardData(null);
    setView('dashboard');
    loadAuthStatus();
  }, [loadAuthStatus]);

  const fetchDashboard = useCallback(async () => {
    if (!token) return;
    setDashboardLoading(true);
    setGlobalError(null);
    try {
      const qs = buildFilterQuery(filters);
      const data = await apiFetch<DashboardData>(`/api/dashboard${qs}`, { token });
      setDashboardData(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleSessionExpired();
        return;
      }
      setGlobalError(err instanceof Error ? err.message : 'Failed to load fleet data.');
    } finally {
      setDashboardLoading(false);
    }
  }, [token, filters, handleSessionExpired]);

  const fetchVehicleProfiles = useCallback(async () => {
    if (!token) return;
    try {
      const res = await apiFetch<{ profiles: VehicleProfile[] }>('/api/vehicle-profiles', { token });
      setVehicleProfiles(res.profiles);
    } catch {
      // Handled by main auth/dashboard error paths
    }
  }, [token]);

  useEffect(() => {
    if (token) {
      fetchDashboard();
      fetchVehicleProfiles();
    }
  }, [token, fetchDashboard, fetchVehicleProfiles, refreshKey]);

  const handleAuthenticated = (payload: {
    token: string;
    user: AuthUser;
    dbMode: 'turso' | 'local-libsql';
  }) => {
    setToken(payload.token);
    setUser(payload.user);
    setDbMode(payload.dbMode);
    setView('dashboard');
    setFilters(EMPTY_FILTERS);
    setRefreshKey((k) => k + 1);
  };

  const handleLogout = async () => {
    if (token) {
      try {
        await apiFetch('/api/auth/logout', { method: 'POST', token });
      } catch {
        // Proceed with local session teardown
      }
    }
    handleSessionExpired();
  };

  const handleDeleteEntry = async (entry: FuelEntry) => {
    if (!token) return;
    setGlobalError(null);
    try {
      await apiFetch(`/api/entries/${entry.id}`, { method: 'DELETE', token });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleSessionExpired();
        return;
      }
      setGlobalError(err instanceof Error ? err.message : 'Failed to delete entry.');
    }
  };

  const handleLoadSampleData = async () => {
    if (!token) return;
    setSampleLoading(true);
    setGlobalError(null);
    try {
      await apiFetch('/api/sample-data', { method: 'POST', token });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to load sample data.');
    } finally {
      setSampleLoading(false);
    }
  };

  const handleExportExcelFromDashboard = async () => {
    if (!token) return;
    setExportingExcel(true);
    setGlobalError(null);
    try {
      await downloadExcelReport(filters, token);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to export Excel.');
    } finally {
      setExportingExcel(false);
    }
  };

  const navigateTo = (nextView: AppView) => {
    // Enforce Menu Permission on client as well as backend
    const role = user?.role;
    if (role !== 'admin' && (nextView === 'users' || nextView === 'logs')) {
      return;
    }
    if (
      role !== 'admin' &&
      role !== 'super_user' &&
      (nextView === 'entry-form' || nextView === 'vehicle-setup')
    ) {
      return;
    }
    if (nextView === 'entry-form') {
      setEditingEntry(null);
    }
    setView(nextView);
    setMobileMenuOpen(false);
  };

  // Loading initial auth status
  if (!authStatus) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-sm w-full rounded-xl border border-slate-200 bg-white p-6 text-center space-y-3">
          {statusError ? (
            <>
              <div className="text-sm font-semibold text-red-700">Connection Error</div>
              <p className="text-xs text-slate-600">{statusError}</p>
              <button
                type="button"
                onClick={loadAuthStatus}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
              >
                Retry
              </button>
            </>
          ) : (
            <div className="text-sm text-slate-600">Connecting to FleetFuel Ledger...</div>
          )}
        </div>
      </div>
    );
  }

  // Unauthenticated -> Show Login or First-Run Admin Setup
  if (!token || !user) {
    return <LoginView authStatus={authStatus} onAuthenticated={handleAuthenticated} />;
  }

  const isAdmin = user.role === 'admin';
  const canManageOperations = user.role === 'admin' || user.role === 'super_user';
  const roleLabel =
    user.role === 'admin'
      ? 'Admin (All Functions)'
      : user.role === 'super_user'
        ? 'User (Super Level)'
        : 'User (View & Report)';

  // Menu items strictly scoped by Menu Permission
  const navItems: { id: AppView; label: string; icon: React.ComponentType<{ className?: string }> }[] = isAdmin
    ? [
        { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { id: 'entry-form', label: 'Fuel Data Entry', icon: FilePlus2 },
        { id: 'vehicle-setup', label: 'Vehicle Setup', icon: Car },
        { id: 'reports', label: 'Reports (A4 / Excel)', icon: FileSpreadsheet },
        { id: 'users', label: 'Users & Permissions', icon: Users },
        { id: 'logs', label: 'Activity Logs', icon: ClipboardList },
      ]
    : canManageOperations
      ? [
          { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
          { id: 'entry-form', label: 'Fuel Data Entry', icon: FilePlus2 },
          { id: 'vehicle-setup', label: 'Vehicle Setup', icon: Car },
          { id: 'reports', label: 'Reports (A4 / Excel)', icon: FileSpreadsheet },
        ]
      : [
          { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
          { id: 'reports', label: 'Reports (A4 / Excel)', icon: FileSpreadsheet },
        ];

  const breadcrumbLabel: Record<AppView, string> = {
    dashboard: 'Fleet Dashboard',
    'vehicle-detail': `Fleet Dashboard / ${selectedVehicleNo ?? 'Vehicle'}`,
    'entry-form': editingEntry ? `Fuel Data Entry / Edit #${editingEntry.id}` : 'Fuel Data Entry',
    'vehicle-setup': 'Vehicle Setup / Standard Consumption Rates',
    reports: 'Reports / A4 Landscape & Excel',
    users: 'Administration / Users & Permissions',
    logs: 'Administration / Activity Logs',
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white shrink-0">
            <Fuel className="h-4 w-4" />
          </div>
          <span className="text-base font-semibold tracking-tight text-slate-900 whitespace-nowrap">
            FleetFuel Ledger
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1" aria-label="Main navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              view === item.id || (item.id === 'dashboard' && view === 'vehicle-detail');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 space-y-3">
          <div className="text-xs">
            <div className="font-semibold text-slate-900 truncate">{user.full_name}</div>
            <div className="mt-0.5 text-slate-500 truncate">
              @{user.username} · {roleLabel}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              DB: {dbMode === 'turso' ? 'Turso Cloud' : 'libSQL Local'}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="no-print fixed inset-0 z-40 lg:hidden bg-slate-950/50"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="flex h-full w-64 flex-col bg-white border-r border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
              <span className="text-base font-semibold text-slate-900">FleetFuel Ledger</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active =
                  view === item.id || (item.id === 'dashboard' && view === 'vehicle-detail');
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                      active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-slate-200 p-4 space-y-2">
              <div className="text-xs text-slate-600">
                <div className="font-semibold text-slate-900">{user.full_name}</div>
                <div>{roleLabel}</div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Contextual Top Bar */}
        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="text-sm font-medium text-slate-700 truncate">
              {breadcrumbLabel[view]}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {canManageOperations && view !== 'entry-form' && (
              <button
                type="button"
                onClick={() => {
                  setEditingEntry(null);
                  setView('entry-form');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New Fuel Entry</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-[1440px] w-full mx-auto">
          {authStatus.isVercelWithoutTurso && (
            <div
              role="status"
              className="no-print mb-5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            >
              <strong>Turso Database not connected on Vercel:</strong> Add{' '}
              <code className="font-mono-num font-semibold">TURSO_DATABASE_URL</code> and{' '}
              <code className="font-mono-num font-semibold">TURSO_AUTH_TOKEN</code> in Vercel
              Project Settings → Environment Variables, then click <strong>Redeploy</strong>. Temporary
              local storage on Vercel resets between requests.
            </div>
          )}

          {globalError && (
            <div
              role="alert"
              className="no-print mb-5 flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              <span>{globalError}</span>
              <button
                type="button"
                onClick={() => setGlobalError(null)}
                className="text-red-500 hover:text-red-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {view === 'dashboard' && (
            <DashboardView
              data={dashboardData}
              loading={dashboardLoading}
              user={user}
              filters={filters}
              onChangeFilters={setFilters}
              onSelectVehicle={(vehicleNo) => {
                setSelectedVehicleNo(vehicleNo);
                setView('vehicle-detail');
              }}
              onPreviewSlip={(entry) => setPreviewSlipEntry(entry)}
              onAddNew={() => {
                setEditingEntry(null);
                setView('entry-form');
              }}
              onEditEntry={(entry) => {
                setEditingEntry(entry);
                setView('entry-form');
              }}
              onDeleteEntry={handleDeleteEntry}
              onLoadSampleData={handleLoadSampleData}
              onExportExcel={handleExportExcelFromDashboard}
              sampleLoading={sampleLoading}
              exportingExcel={exportingExcel}
            />
          )}

          {view === 'vehicle-detail' && selectedVehicleNo && (
            <VehicleDetailView
              vehicleNo={selectedVehicleNo}
              token={token}
              user={user}
              refreshKey={refreshKey}
              onBack={() => setView('dashboard')}
              onPreviewSlip={(entry) => setPreviewSlipEntry(entry)}
              onEditEntry={(entry) => {
                setEditingEntry(entry);
                setView('entry-form');
              }}
              onDeleteEntry={handleDeleteEntry}
              onOpenReportForVehicle={(vNo) => {
                setFilters({ ...EMPTY_FILTERS, vehicleNo: vNo });
                setView('reports');
              }}
            />
          )}

          {view === 'entry-form' && canManageOperations && (
            <FuelEntryFormView
              token={token}
              editingEntry={editingEntry}
              vehicles={dashboardData?.vehicles ?? []}
              vehicleProfiles={vehicleProfiles}
              knownShops={dashboardData?.filterOptions.petrolShops ?? []}
              onProfilesChanged={() => fetchVehicleProfiles()}
              onSaved={() => {
                setEditingEntry(null);
                setRefreshKey((k) => k + 1);
                setView('dashboard');
              }}
              onCancel={() => {
                setEditingEntry(null);
                setView('dashboard');
              }}
            />
          )}

          {view === 'vehicle-setup' && canManageOperations && (
            <VehicleSetupView
              token={token}
              profiles={vehicleProfiles}
              knownVehicleNos={dashboardData?.filterOptions.vehicles ?? []}
              onChanged={() => {
                fetchVehicleProfiles();
              }}
            />
          )}

          {view === 'reports' && (
            <ReportsView
              data={dashboardData}
              loading={dashboardLoading}
              user={user}
              token={token}
              filters={filters}
              onChangeFilters={setFilters}
            />
          )}

          {view === 'users' && isAdmin && (
            <UsersView token={token} currentUser={user} />
          )}

          {view === 'logs' && isAdmin && <LogsView token={token} />}
        </main>
      </div>

      {/* Fuel Slip Preview Lightbox Modal */}
      <SlipPreviewModal
        entry={previewSlipEntry}
        token={token}
        onClose={() => setPreviewSlipEntry(null)}
      />
    </div>
  );
}
