import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Edit3,
  FileSpreadsheet,
  Image as ImageIcon,
  Printer,
  Trash2,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AuthUser, FuelEntry, VehicleDetailData } from '../types';
import { apiFetch, downloadExcelReport } from '../lib/api';
import { formatDateDMY, formatKm, formatLiters, formatMMK, formatRate } from '../lib/format';

interface VehicleDetailViewProps {
  vehicleNo: string;
  token: string;
  user: AuthUser;
  refreshKey: number;
  onBack: () => void;
  onPreviewSlip: (entry: FuelEntry) => void;
  onEditEntry: (entry: FuelEntry) => void;
  onDeleteEntry: (entry: FuelEntry) => Promise<void>;
  onOpenReportForVehicle: (vehicleNo: string) => void;
}

export function VehicleDetailView({
  vehicleNo,
  token,
  user,
  refreshKey,
  onBack,
  onPreviewSlip,
  onEditEntry,
  onDeleteEntry,
  onOpenReportForVehicle,
}: VehicleDetailViewProps) {
  const [data, setData] = useState<VehicleDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const canManageEntries = user.role === 'admin' || user.role === 'super_user';

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<VehicleDetailData>(`/api/vehicles/${encodeURIComponent(vehicleNo)}`, { token })
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load vehicle details.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [vehicleNo, token, refreshKey]);

  const handleExportVehicleExcel = async () => {
    setExporting(true);
    try {
      await downloadExcelReport({ vehicleNo }, token);
    } finally {
      setExporting(false);
    }
  };

  const summary = data?.summary;
  const entries = data?.entries ?? [];

  const trendData = [...entries]
    .reverse()
    .map((e) => ({
      date: e.fill_date,
      slip: e.slip_no,
      kmPerLiter: e.total_liters > 0 ? Number((e.total_km / e.total_liters).toFixed(2)) : 0,
      amount: Math.round(e.total_amount_mmk),
    }));

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 mb-1.5 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Fleet Dashboard</span>
          </button>
          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              {vehicleNo}
            </h1>
            <span className="text-xs text-slate-500">
              Vehicle Fuel Consumption Details
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onOpenReportForVehicle(vehicleNo)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Open Report</span>
          </button>
          <button
            type="button"
            disabled={exporting || entries.length === 0}
            onClick={handleExportVehicleExcel}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>{exporting ? 'Exporting...' : 'Export Excel'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Vehicle KPI Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Total Kilometers Used</div>
          <div className="mt-2 text-2xl font-semibold font-mono-num text-slate-900">
            {loading ? '—' : `${formatKm(summary?.total_km ?? 0)} km`}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono-num">
            Latest ODO: {formatKm(summary?.last_end_odo ?? 0)} km
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Total Fuel Liters Used</div>
          <div className="mt-2 text-2xl font-semibold font-mono-num text-slate-900">
            {loading ? '—' : `${formatLiters(summary?.total_liters ?? 0)} L`}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Across {summary?.entry_count ?? 0} refills
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Total Fuel Cost (MMK)</div>
          <div className="mt-2 text-2xl font-semibold font-mono-num text-teal-700">
            {loading ? '—' : `${formatMMK(summary?.total_amount_mmk ?? 0)} MMK`}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono-num">
            Avg {formatMMK(summary?.cost_per_km_mmk ?? 0)} MMK / km
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Average Fuel Efficiency</div>
          <div className="mt-2 text-2xl font-semibold font-mono-num text-slate-900">
            {loading ? '—' : `${formatRate(summary?.avg_km_per_liter ?? 0)} km/L`}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Last fill: {summary?.last_fill_date || '—'}
          </div>
        </div>
      </section>

      {/* Efficiency Chart */}
      {trendData.length > 1 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-slate-900">
            Fuel Efficiency Trend (km / Liter)
          </h2>
          <p className="mt-0.5 mb-4 text-xs text-slate-500">
            Chronological consumption performance across refills for {vehicleNo}.
          </p>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trendData} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  unit=" km/L"
                />
                <Tooltip
                  formatter={(value) => [`${formatRate(Number(value ?? 0))} km/L`, 'Efficiency']}
                  contentStyle={{ borderRadius: '8px', borderColor: '#e2e8f0', fontSize: '12px' }}
                />
                <Line
                  type="monotone"
                  dataKey="kmPerLiter"
                  stroke="#0f766e"
                  strokeWidth={2}
                  dot={{ r: 3.5, fill: '#0f766e' }}
                  activeDot={{ r: 5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Detailed Transaction History for This Vehicle */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            Refill History ({entries.length} Transactions)
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="px-4 py-3">Fill Date</th>
                <th className="px-4 py-3">Slip No</th>
                <th className="px-4 py-3 text-right">Start ODO</th>
                <th className="px-4 py-3 text-right">End ODO</th>
                <th className="px-4 py-3 text-right">Total KM</th>
                <th className="px-4 py-3 text-right">1L Rate (MMK)</th>
                <th className="px-4 py-3 text-right">Liters</th>
                <th className="px-4 py-3 text-right">Total MMK</th>
                <th className="px-4 py-3 text-right">km/L</th>
                <th className="px-4 py-3">Petrol Shop / Location</th>
                <th className="px-4 py-3">Remark</th>
                <th className="px-4 py-3 text-center">Slip</th>
                {canManageEntries && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={canManageEntries ? 13 : 12} className="px-5 py-10 text-center text-slate-500">
                    Loading vehicle transactions...
                  </td>
                </tr>
              ) : entries.length === 0 ? (
                <tr>
                  <td colSpan={canManageEntries ? 13 : 12} className="px-5 py-10 text-center text-slate-500">
                    No transactions recorded for {vehicleNo}.
                  </td>
                </tr>
              ) : (
                entries.map((entry) => {
                  const kmPerL = entry.total_liters > 0 ? entry.total_km / entry.total_liters : 0;
                  return (
                    <tr key={entry.id} className="hover:bg-slate-50/90">
                      <td className="px-4 py-3 font-mono-num text-slate-700 whitespace-nowrap">
                        {entry.fill_date}
                      </td>
                      <td className="px-4 py-3 font-mono-num font-medium text-slate-900 whitespace-nowrap">
                        {entry.slip_no}
                      </td>
                      <td
                        className="px-4 py-3 text-right font-mono-num text-slate-600 whitespace-nowrap"
                        title={
                          entry.entry_mode === 'daily_trips' && entry.trip_logs.length > 0
                            ? entry.trip_logs
                                .map((t) =>
                                  t.start_odo !== undefined &&
                                  t.start_odo !== null &&
                                  t.end_odo !== undefined &&
                                  t.end_odo !== null
                                    ? `${formatDateDMY(t.date)}: ${formatKm(t.start_odo)} → ${formatKm(t.end_odo)} (${formatKm(t.km)} km)`
                                    : `${formatDateDMY(t.date)}: ${formatKm(t.km)} km`
                                )
                                .join('\n')
                            : undefined
                        }
                      >
                        {entry.entry_mode === 'daily_trips' && entry.start_odo === 0 && entry.end_odo === 0
                          ? `Daily (${entry.trip_logs.length})`
                          : formatKm(entry.start_odo)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-slate-600 whitespace-nowrap">
                        {entry.entry_mode === 'daily_trips' && entry.start_odo === 0 && entry.end_odo === 0
                          ? '—'
                          : formatKm(entry.end_odo)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num font-medium text-slate-900 whitespace-nowrap">
                        {formatKm(entry.total_km)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-slate-600 whitespace-nowrap">
                        {formatMMK(entry.liter_amount_mmk)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-slate-900 whitespace-nowrap">
                        {formatLiters(entry.total_liters)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                        {formatMMK(entry.total_amount_mmk)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-teal-700 font-medium whitespace-nowrap">
                        {formatRate(kmPerL)}
                      </td>
                      <td className="px-4 py-3 max-w-[180px]">
                        <div className="font-medium text-slate-800 truncate">{entry.petrol_shop}</div>
                        <div className="text-slate-500 truncate">{entry.location}</div>
                      </td>
                      <td className="px-4 py-3 max-w-[160px] text-slate-600 truncate" title={entry.remark}>
                        {entry.remark || '—'}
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
                                onClick={async () => {
                                  await onDeleteEntry(entry);
                                  setConfirmDeleteId(null);
                                }}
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
                                onClick={() => onEditEntry(entry)}
                                className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                                title="Edit"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(entry.id)}
                                className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                                title="Delete"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      )}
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
