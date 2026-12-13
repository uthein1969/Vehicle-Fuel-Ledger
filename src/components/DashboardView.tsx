import React, { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Database,
  Edit3,
  FileSpreadsheet,
  Image as ImageIcon,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AuthUser, DashboardData, FuelEntry, FuelFilters } from '../types';
import { formatDateDMY, formatKm, formatLiters, formatMMK, formatRate } from '../lib/format';
import { DateInputDMY } from './DateInputDMY';

interface DashboardViewProps {
  data: DashboardData | null;
  loading: boolean;
  user: AuthUser;
  filters: FuelFilters;
  onChangeFilters: (next: FuelFilters) => void;
  onSelectVehicle: (vehicleNo: string) => void;
  onPreviewSlip: (entry: FuelEntry) => void;
  onAddNew: () => void;
  onEditEntry: (entry: FuelEntry) => void;
  onDeleteEntry: (entry: FuelEntry) => Promise<void>;
  onLoadSampleData: () => Promise<void>;
  onExportExcel: () => Promise<void>;
  sampleLoading: boolean;
  exportingExcel: boolean;
}

export function DashboardView({
  data,
  loading,
  user,
  filters,
  onChangeFilters,
  onSelectVehicle,
  onPreviewSlip,
  onAddNew,
  onEditEntry,
  onDeleteEntry,
  onLoadSampleData,
  onExportExcel,
  sampleLoading,
  exportingExcel,
}: DashboardViewProps) {
  const [chartTab, setChartTab] = useState<'vehicles' | 'monthly'>('vehicles');
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [expandedTripIds, setExpandedTripIds] = useState<Record<number, boolean>>({});

  const toggleTripExpand = (entryId: number) => {
    setExpandedTripIds((prev) => ({ ...prev, [entryId]: !prev[entryId] }));
  };

  const canManageEntries = user.role === 'admin' || user.role === 'super_user';
  const hasFilters = Boolean(
    filters.vehicleNo || filters.startDate || filters.endDate || filters.petrolShop || filters.search
  );

  const handleClearFilters = () => {
    onChangeFilters({ vehicleNo: '', startDate: '', endDate: '', petrolShop: '', search: '' });
  };

  const handleConfirmDelete = async (entry: FuelEntry) => {
    setDeletingId(entry.id);
    try {
      await onDeleteEntry(entry);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const kpis = data?.kpis;
  const vehicles = data?.vehicles ?? [];
  const entries = data?.entries ?? [];
  const monthlyTrend = data?.monthlyTrend ?? [];

  return (
    <div className="space-y-6">
      {/* Filter Toolbar */}
      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <div className="sm:col-span-2 md:col-span-3 xl:col-span-2 relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={filters.search}
              onChange={(e) => onChangeFilters({ ...filters, search: e.target.value })}
              placeholder="Search vehicle, slip no, shop, location..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
            />
          </div>

          <select
            value={filters.vehicleNo}
            onChange={(e) => onChangeFilters({ ...filters, vehicleNo: e.target.value })}
            aria-label="Filter by vehicle"
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
          >
            <option value="">All Vehicles</option>
            {(data?.filterOptions.vehicles ?? []).map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>

          <select
            value={filters.petrolShop}
            onChange={(e) => onChangeFilters({ ...filters, petrolShop: e.target.value })}
            aria-label="Filter by petrol shop"
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
          >
            <option value="">All Petrol Shops</option>
            {(data?.filterOptions.petrolShops ?? []).map((shop) => (
              <option key={shop} value={shop}>
                {shop}
              </option>
            ))}
          </select>

          <DateInputDMY
            value={filters.startDate}
            onChange={(next) => onChangeFilters({ ...filters, startDate: next })}
            ariaLabel="From date"
            placeholder="DD/MM/YYYY"
          />

          <div className="flex items-center gap-2">
            <DateInputDMY
              value={filters.endDate}
              onChange={(next) => onChangeFilters({ ...filters, endDate: next })}
              ariaLabel="To date"
              placeholder="DD/MM/YYYY"
              className="w-full"
            />
            {hasFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                title="Clear filters"
                aria-label="Clear filters"
                className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 shrink-0 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 4-Column KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Total Kilometers</div>
          <div className="mt-2 text-2xl font-semibold font-mono-num text-slate-900">
            {loading && !data ? '—' : `${formatKm(kpis?.totalKm ?? 0)} km`}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {kpis?.totalVehicles ?? 0} vehicles · {kpis?.totalEntries ?? 0} refills
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Total Fuel Used</div>
          <div className="mt-2 text-2xl font-semibold font-mono-num text-slate-900">
            {loading && !data ? '—' : `${formatLiters(kpis?.totalLiters ?? 0)} L`}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            Total liters filled across fleet
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Total Fuel Cost</div>
          <div className="mt-2 text-2xl font-semibold font-mono-num text-teal-700">
            {loading && !data ? '—' : `${formatMMK(kpis?.totalAmountMmk ?? 0)} MMK`}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 font-mono-num">
            Avg {formatMMK(kpis?.avgCostPerKm ?? 0)} MMK / km
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Fleet Efficiency</div>
          <div className="mt-2 text-2xl font-semibold font-mono-num text-slate-900">
            {loading && !data ? '—' : `${formatRate(kpis?.avgKmPerLiter ?? 0)} km/L`}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            Weighted fleet average
          </div>
        </div>
      </section>

      {/* Empty State when no records at all */}
      {!loading && data && entries.length === 0 && !hasFilters ? (
        <section className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
          <div className="mx-auto max-w-md space-y-3">
            <h3 className="text-lg font-semibold text-slate-900">
              No fuel transactions recorded yet
            </h3>
            <p className="text-sm text-slate-600">
              Start logging vehicle odometer readings, fuel costs, and receipt slips to track per-vehicle
              consumption and export Summary, Details, or Excel reports.
            </p>
            {canManageEntries && (
              <div className="pt-3 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onAddNew}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add First Fuel Entry</span>
                </button>
                <button
                  type="button"
                  disabled={sampleLoading}
                  onClick={onLoadSampleData}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Database className="h-4 w-4" />
                  <span>{sampleLoading ? 'Loading Sample Data...' : 'Load Sample Fleet Data'}</span>
                </button>
              </div>
            )}
          </div>
        </section>
      ) : (
        <>
          {/* Vehicle Summary Table (Clickable Vehicle No -> Details) */}
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Vehicle Fuel Summary
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Click any Vehicle No to inspect full trip history, efficiency trend, and slips.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={exportingExcel || entries.length === 0}
                  onClick={onExportExcel}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                  <span>{exportingExcel ? 'Exporting...' : 'Export Excel'}</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                    <th className="px-5 py-3">Vehicle No</th>
                    <th className="px-4 py-3 text-right">Refills</th>
                    <th className="px-4 py-3 text-right">Total KM</th>
                    <th className="px-4 py-3 text-right">Total Liters</th>
                    <th className="px-4 py-3 text-right">Total Cost (MMK)</th>
                    <th className="px-4 py-3 text-right">Avg km/L</th>
                    <th className="px-4 py-3 text-right">MMK / km</th>
                    <th className="px-4 py-3">Last Fill Date</th>
                    <th className="px-5 py-3 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {vehicles.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-5 py-10 text-center text-sm text-slate-500">
                        No vehicles match the active filters.
                      </td>
                    </tr>
                  ) : (
                    vehicles.map((v) => (
                      <tr
                        key={v.vehicle_no}
                        className="hover:bg-slate-50/90 transition-colors"
                      >
                        <td className="px-5 py-3.5">
                          <button
                            type="button"
                            onClick={() => onSelectVehicle(v.vehicle_no)}
                            className="font-semibold text-teal-700 hover:text-teal-900 hover:underline text-left cursor-pointer whitespace-nowrap"
                          >
                            {v.vehicle_no}
                          </button>
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono-num text-slate-700">
                          {v.entry_count}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono-num font-medium text-slate-900">
                          {formatKm(v.total_km)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono-num text-slate-900">
                          {formatLiters(v.total_liters)} L
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono-num font-semibold text-slate-900">
                          {formatMMK(v.total_amount_mmk)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono-num text-slate-700">
                          {formatRate(v.avg_km_per_liter)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono-num text-slate-600">
                          {formatMMK(v.cost_per_km_mmk)}
                        </td>
                        <td className="px-4 py-3.5 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                          {v.last_fill_date}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => onSelectVehicle(v.vehicle_no)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-teal-700 whitespace-nowrap cursor-pointer"
                          >
                            <span>View Details</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Visual Consumption Chart */}
          {vehicles.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Consumption Comparison
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Fuel spend (MMK) and kilometers covered across filtered records.
                  </p>
                </div>

                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setChartTab('vehicles')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      chartTab === 'vehicles'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    By Vehicle
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartTab('monthly')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      chartTab === 'monthly'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Monthly Trend
                  </button>
                </div>
              </div>

              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  {chartTab === 'vehicles' ? (
                    <BarChart
                      data={vehicles.slice(0, 12)}
                      margin={{ top: 8, right: 16, left: 8, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="vehicle_no"
                        tick={{ fontSize: 12, fill: '#475569' }}
                        axisLine={{ stroke: '#cbd5e1' }}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(val: number) =>
                          val >= 1000 ? `${Math.round(val / 1000)}k` : String(val)
                        }
                      />
                      <Tooltip
                        formatter={(value, name) => {
                          const num = Number(value ?? 0);
                          return [
                            name === 'total_amount_mmk'
                              ? `${formatMMK(num)} MMK`
                              : `${formatKm(num)} km`,
                            name === 'total_amount_mmk' ? 'Fuel Cost (MMK)' : 'Total KM',
                          ];
                        }}
                        contentStyle={{
                          borderRadius: '8px',
                          borderColor: '#e2e8f0',
                          fontSize: '12px',
                        }}
                      />
                      <Bar
                        dataKey="total_amount_mmk"
                        name="total_amount_mmk"
                        fill="#0f766e"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={44}
                      />
                    </BarChart>
                  ) : (
                    <BarChart
                      data={monthlyTrend}
                      margin={{ top: 8, right: 16, left: 8, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="month"
                        tick={{ fontSize: 12, fill: '#475569' }}
                        axisLine={{ stroke: '#cbd5e1' }}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(val: number) =>
                          val >= 1000 ? `${Math.round(val / 1000)}k` : String(val)
                        }
                      />
                      <Tooltip
                        formatter={(value, name) => {
                          const num = Number(value ?? 0);
                          return [
                            name === 'total_amount_mmk'
                              ? `${formatMMK(num)} MMK`
                              : `${formatLiters(num)} L`,
                            name === 'total_amount_mmk' ? 'Fuel Cost (MMK)' : 'Liters',
                          ];
                        }}
                        contentStyle={{
                          borderRadius: '8px',
                          borderColor: '#e2e8f0',
                          fontSize: '12px',
                        }}
                      />
                      <Bar
                        dataKey="total_amount_mmk"
                        name="total_amount_mmk"
                        fill="#0f172a"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={48}
                      />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            </section>
          )}

          {/* Dashboard Transactions Table with Slip Preview */}
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Dashboard Transactions
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Showing {entries.length} fuel entries. Click Daily Trips on any row to view date-by-date mileage, or preview receipt slips.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {entries.some((e) => e.entry_mode === 'daily_trips' && e.trip_logs.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      const dailyIds = entries
                        .filter((e) => e.entry_mode === 'daily_trips' && e.trip_logs.length > 0)
                        .map((e) => e.id);
                      const allOpen = dailyIds.every((id) => Boolean(expandedTripIds[id]));
                      const next: Record<number, boolean> = { ...expandedTripIds };
                      for (const id of dailyIds) next[id] = !allOpen;
                      setExpandedTripIds(next);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {entries
                      .filter((e) => e.entry_mode === 'daily_trips' && e.trip_logs.length > 0)
                      .every((e) => Boolean(expandedTripIds[e.id])) ? (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" />
                        <span>Hide All Daily Trips</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-3.5 w-3.5" />
                        <span>Show All Daily Trips</span>
                      </>
                    )}
                  </button>
                )}
                {canManageEntries && (
                  <button
                    type="button"
                    onClick={onAddNew}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>New Fuel Entry</span>
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                    <th className="px-4 py-3">Fill Date</th>
                    <th className="px-4 py-3">Vehicle No</th>
                    <th className="px-4 py-3">Slip No</th>
                    <th className="px-4 py-3 text-right">Start → End ODO</th>
                    <th className="px-4 py-3 text-right">Total KM</th>
                    <th className="px-4 py-3 text-right">Liters</th>
                    <th className="px-4 py-3 text-right">1L Rate</th>
                    <th className="px-4 py-3 text-right">Total MMK</th>
                    <th className="px-4 py-3">Petrol Shop / Location</th>
                    <th className="px-4 py-3 text-center">Slip</th>
                    {canManageEntries && <th className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {entries.length === 0 ? (
                    <tr>
                      <td colSpan={canManageEntries ? 11 : 10} className="px-5 py-10 text-center text-sm text-slate-500">
                        No transactions found for the selected filter criteria.
                      </td>
                    </tr>
                  ) : (
                    entries.map((entry) => {
                      const hasDailyTrips = entry.entry_mode === 'daily_trips' && entry.trip_logs.length > 0;
                      const isExpanded = hasDailyTrips && Boolean(expandedTripIds[entry.id]);

                      return (
                        <React.Fragment key={entry.id}>
                          <tr className="hover:bg-slate-50/90 transition-colors">
                            <td className="px-4 py-3 font-mono-num text-slate-700 whitespace-nowrap">
                              {formatDateDMY(entry.fill_date)}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => onSelectVehicle(entry.vehicle_no)}
                                className="font-semibold text-teal-700 hover:underline cursor-pointer"
                              >
                                {entry.vehicle_no}
                              </button>
                            </td>
                            <td className="px-4 py-3 font-mono-num text-slate-700 whitespace-nowrap">
                              {entry.slip_no}
                            </td>
                            <td className="px-4 py-3 text-right font-mono-num text-slate-600 whitespace-nowrap">
                              {hasDailyTrips ? (
                                <div className="inline-flex flex-col items-end gap-0.5">
                                  {(entry.start_odo > 0 || entry.end_odo > 0) && (
                                    <div>
                                      {formatKm(entry.start_odo)} → {formatKm(entry.end_odo)}
                                    </div>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => toggleTripExpand(entry.id)}
                                    className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50/70 px-2 py-0.5 font-sans text-[11px] font-medium text-teal-800 hover:bg-teal-100 cursor-pointer"
                                  >
                                    <span>Daily Trips ({entry.trip_logs.length})</span>
                                    {isExpanded ? (
                                      <ChevronUp className="h-3 w-3" />
                                    ) : (
                                      <ChevronDown className="h-3 w-3" />
                                    )}
                                  </button>
                                </div>
                              ) : (
                                `${formatKm(entry.start_odo)} → ${formatKm(entry.end_odo)}`
                              )}
                            </td>
                            <td className="px-4 py-3 text-right font-mono-num font-medium text-slate-900 whitespace-nowrap">
                              {formatKm(entry.total_km)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono-num text-slate-900 whitespace-nowrap">
                              {formatLiters(entry.total_liters)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono-num text-slate-600 whitespace-nowrap">
                              {formatMMK(entry.liter_amount_mmk)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                              {formatMMK(entry.total_amount_mmk)}
                            </td>
                            <td className="px-4 py-3 max-w-[220px]">
                              <div className="font-medium text-slate-800 truncate">{entry.petrol_shop}</div>
                              <div className="text-slate-500 truncate">{entry.location}</div>
                              {entry.remark && (
                                <div className="text-slate-400 truncate" title={entry.remark}>
                                  {entry.remark}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-center whitespace-nowrap">
                              {entry.has_slip ? (
                                <button
                                  type="button"
                                  onClick={() => onPreviewSlip(entry)}
                                  className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50/60 px-2.5 py-1 text-xs font-medium text-teal-800 hover:bg-teal-100 cursor-pointer"
                                >
                                  <ImageIcon className="h-3.5 w-3.5" />
                                  <span>Preview</span>
                                </button>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            {canManageEntries && (
                              <td className="px-4 py-3 text-right whitespace-nowrap">
                                {confirmDeleteId === entry.id ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={deletingId === entry.id}
                                      onClick={() => handleConfirmDelete(entry)}
                                      className="rounded-md bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700 cursor-pointer"
                                    >
                                      {deletingId === entry.id ? '...' : 'Confirm'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => onEditEntry(entry)}
                                      aria-label={`Edit entry ${entry.slip_no}`}
                                      title="Edit entry"
                                      className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                                    >
                                      <Edit3 className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(entry.id)}
                                      aria-label={`Delete entry ${entry.slip_no}`}
                                      title="Delete entry"
                                      className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                )}
                              </td>
                            )}
                          </tr>
                          {isExpanded && (
                            <tr className="bg-slate-50/80">
                              <td colSpan={canManageEntries ? 11 : 10} className="px-5 py-3">
                                <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3.5 py-2">
                                    <span className="text-xs font-semibold text-slate-800">
                                      Daily Official Trip Log — {entry.vehicle_no} (Slip: {entry.slip_no})
                                    </span>
                                    <span className="text-xs font-mono-num text-teal-800 font-semibold">
                                      Total: {formatKm(entry.total_km)} km ({entry.trip_logs.length} trips)
                                    </span>
                                  </div>
                                  <table className="w-full text-left border-collapse text-xs">
                                    <thead>
                                      <tr className="border-b border-slate-100 text-[11px] font-medium text-slate-500">
                                        <th className="px-3.5 py-1.5 w-12 text-center">#</th>
                                        <th className="px-3.5 py-1.5">Trip Date</th>
                                        <th className="px-3.5 py-1.5 text-right">Start ODO (km)</th>
                                        <th className="px-3.5 py-1.5 text-right">End ODO (km)</th>
                                        <th className="px-3.5 py-1.5 text-right">Distance (km)</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {entry.trip_logs.map((trip, tIdx) => (
                                        <tr key={`${entry.id}-trip-${tIdx}`}>
                                          <td className="px-3.5 py-1.5 text-center font-mono-num text-slate-500">
                                            {tIdx + 1}
                                          </td>
                                          <td className="px-3.5 py-1.5 font-mono-num text-slate-800">
                                            {formatDateDMY(trip.date)}
                                          </td>
                                          <td className="px-3.5 py-1.5 text-right font-mono-num text-slate-600">
                                            {trip.start_odo !== undefined && trip.start_odo !== null
                                              ? formatKm(trip.start_odo)
                                              : '—'}
                                          </td>
                                          <td className="px-3.5 py-1.5 text-right font-mono-num text-slate-600">
                                            {trip.end_odo !== undefined && trip.end_odo !== null
                                              ? formatKm(trip.end_odo)
                                              : '—'}
                                          </td>
                                          <td className="px-3.5 py-1.5 text-right font-mono-num font-semibold text-slate-900">
                                            {formatKm(trip.km)} km
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
