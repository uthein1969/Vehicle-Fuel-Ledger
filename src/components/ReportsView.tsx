import React, { useState } from 'react';
import { FileSpreadsheet, Printer, X } from 'lucide-react';
import type { AuthUser, DashboardData, FuelFilters } from '../types';
import { apiFetch, downloadExcelReport } from '../lib/api';
import { formatDateDMY, formatKm, formatLiters, formatMMK, formatRate, todayIsoDate } from '../lib/format';
import { DateInputDMY } from './DateInputDMY';

interface ReportsViewProps {
  data: DashboardData | null;
  loading: boolean;
  user: AuthUser;
  token: string;
  filters: FuelFilters;
  onChangeFilters: (next: FuelFilters) => void;
}

export type ReportOption = 'summary' | 'details' | 'all';

export function ReportsView({
  data,
  loading,
  user,
  token,
  filters,
  onChangeFilters,
}: ReportsViewProps) {
  const [reportOption, setReportOption] = useState<ReportOption>('all');
  const [showDailyTripLogs, setShowDailyTripLogs] = useState(true);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const vehicles = data?.vehicles ?? [];
  const entries = data?.entries ?? [];
  const kpis = data?.kpis;

  const showSummary = reportOption === 'summary' || reportOption === 'all';
  const showDetails = reportOption === 'details' || reportOption === 'all';

  const reportOptionLabel =
    reportOption === 'summary'
      ? 'Summary Report'
      : reportOption === 'details'
        ? 'Details Report'
        : 'Summary & Details Report';

  const hasFilters = Boolean(
    filters.vehicleNo || filters.startDate || filters.endDate || filters.petrolShop || filters.search
  );

  const handlePrintReport = async () => {
    const scopeParts: string[] = [reportOptionLabel];
    if (filters.vehicleNo) scopeParts.push(`Vehicle ${filters.vehicleNo}`);
    if (filters.startDate || filters.endDate) {
      scopeParts.push(
        `${filters.startDate ? formatDateDMY(filters.startDate) : 'Start'} to ${filters.endDate ? formatDateDMY(filters.endDate) : 'Present'}`
      );
    }
    if (filters.petrolShop) scopeParts.push(`Shop: ${filters.petrolShop}`);
    const scope = scopeParts.join(', ');

    try {
      await apiFetch('/api/reports/log-print', {
        method: 'POST',
        token,
        body: { scope },
      });
    } catch {
      // Non-blocking audit log call; still open print preview
    }
    window.print();
  };

  const handleExportExcel = async () => {
    setExportError(null);
    setExportingExcel(true);
    try {
      await downloadExcelReport(filters, token, reportOption);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to export Excel workbook.');
    } finally {
      setExportingExcel(false);
    }
  };

  const filterScopeText = [
    filters.vehicleNo ? `Vehicle: ${filters.vehicleNo}` : 'Vehicle: All Fleet',
    filters.startDate || filters.endDate
      ? `Period: ${filters.startDate ? formatDateDMY(filters.startDate) : 'Beginning'} to ${formatDateDMY(filters.endDate || todayIsoDate())}`
      : 'Period: All Dates',
    filters.petrolShop ? `Station: ${filters.petrolShop}` : null,
  ]
    .filter(Boolean)
    .join('  ·  ');

  return (
    <div className="space-y-6">
      {/* Screen-only Filter & Action Controls */}
      <section className="no-print rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              Fuel Consumption Reports
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Select Summary Report, Details Report, or both. Filter by vehicle, station, or date range to print or export Excel.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={exportingExcel || entries.length === 0}
              onClick={handleExportExcel}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
              <span>{exportingExcel ? 'Generating Excel...' : 'Export to Excel (.xlsx)'}</span>
            </button>
            <button
              type="button"
              disabled={entries.length === 0}
              onClick={handlePrintReport}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              <span>Print / Save PDF</span>
            </button>
          </div>
        </div>

        {/* Report Type Option Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-600">Report Option:</span>
            <div
              role="radiogroup"
              aria-label="Select report type"
              className="inline-flex items-center rounded-lg bg-slate-100 p-1"
            >
              <button
                type="button"
                role="radio"
                aria-checked={reportOption === 'summary'}
                onClick={() => setReportOption('summary')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  reportOption === 'summary'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Summary Report
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={reportOption === 'details'}
                onClick={() => setReportOption('details')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  reportOption === 'details'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Details Report
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={reportOption === 'all'}
                onClick={() => setReportOption('all')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  reportOption === 'all'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Summary & Details
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {showDetails && (
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showDailyTripLogs}
                  onChange={(e) => setShowDailyTripLogs(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>Show Daily Trip Logs</span>
              </label>
            )}
            <span className="text-xs text-slate-500">
              Active output: <strong className="text-slate-800">{reportOptionLabel}</strong>
            </span>
          </div>
        </div>

        {exportError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
            {exportError}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-100">
          <select
            value={filters.vehicleNo}
            onChange={(e) => onChangeFilters({ ...filters, vehicleNo: e.target.value })}
            aria-label="Report vehicle filter"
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
            aria-label="Report station filter"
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
            ariaLabel="Report start date"
            placeholder="DD/MM/YYYY"
          />

          <DateInputDMY
            value={filters.endDate}
            onChange={(next) => onChangeFilters({ ...filters, endDate: next })}
            ariaLabel="Report end date"
            placeholder="DD/MM/YYYY"
          />

          <div className="flex items-center justify-end">
            {hasFilters ? (
              <button
                type="button"
                onClick={() =>
                  onChangeFilters({ vehicleNo: '', startDate: '', endDate: '', petrolShop: '', search: '' })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                <span>Reset Filters</span>
              </button>
            ) : (
              <span className="text-xs text-slate-400">Print Preview Ready</span>
            )}
          </div>
        </div>
      </section>

      {/* Printable Document Sheet */}
      <article className="print-sheet rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6">
        {/* Document Header */}
        <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
          <div>
            <div className="text-xs font-medium text-slate-500">
              FLEETFUELEDGER · {reportOptionLabel.toUpperCase()}
            </div>
            <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900">
              {reportOption === 'summary'
                ? 'Vehicle Fuel Consumption — Summary Report'
                : reportOption === 'details'
                  ? 'Vehicle Fuel Consumption — Details Report'
                  : 'Vehicle Fuel Consumption & Expense Report'}
            </h2>
            <p className="mt-1 text-xs text-slate-600">{filterScopeText}</p>
          </div>
          <div className="text-right text-xs text-slate-600 space-y-0.5 font-mono-num">
            <div>Print Date: {formatDateDMY(todayIsoDate())}</div>
            <div>Prepared By: {user.full_name}</div>
            <div>Records: {entries.length} entries · {vehicles.length} vehicles</div>
          </div>
        </header>

        {/* Summary KPI Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-b border-slate-200 pb-4 text-xs">
          <div>
            <div className="text-slate-500">Total Kilometers</div>
            <div className="mt-1 text-base font-bold font-mono-num text-slate-900">
              {formatKm(kpis?.totalKm ?? 0)} km
            </div>
          </div>
          <div>
            <div className="text-slate-500">Total Fuel Liters</div>
            <div className="mt-1 text-base font-bold font-mono-num text-slate-900">
              {formatLiters(kpis?.totalLiters ?? 0)} L
            </div>
          </div>
          <div>
            <div className="text-slate-500">Total Fuel Cost (MMK)</div>
            <div className="mt-1 text-base font-bold font-mono-num text-slate-900">
              {formatMMK(kpis?.totalAmountMmk ?? 0)} MMK
            </div>
          </div>
          <div>
            <div className="text-slate-500">Fleet Average Consumption</div>
            <div className="mt-1 text-base font-bold font-mono-num text-slate-900">
              {formatRate(kpis?.avgKmPerLiter ?? 0)} km/L ({formatMMK(kpis?.avgCostPerKm ?? 0)} MMK/km)
            </div>
          </div>
        </div>

        {/* Section 1: Summary Report Table */}
        {showSummary && (
        <div className="space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900">
            {reportOption === 'all' ? '01. Summary Report — Vehicle Consumption' : 'Summary Report — Vehicle Consumption'}
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs border border-slate-300">
              <thead>
                <tr className="bg-slate-100 text-slate-800 font-semibold">
                  <th className="border border-slate-300 px-2.5 py-2">Vehicle No</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">Refills</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">Total KM</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">Total Liters (L)</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">Total Fuel Cost (MMK)</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">Avg km/L</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">MMK / km</th>
                  <th className="border border-slate-300 px-2.5 py-2">Last Fill Date</th>
                </tr>
              </thead>
              <tbody>
                {loading && !data ? (
                  <tr>
                    <td colSpan={8} className="border border-slate-300 px-3 py-6 text-center text-slate-500">
                      Loading report data...
                    </td>
                  </tr>
                ) : vehicles.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="border border-slate-300 px-3 py-6 text-center text-slate-500">
                      No records available for the selected filters.
                    </td>
                  </tr>
                ) : (
                  <>
                    {vehicles.map((v) => (
                      <tr key={v.vehicle_no}>
                        <td className="border border-slate-300 px-2.5 py-1.5 font-semibold text-slate-900">
                          {v.vehicle_no}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono-num">
                          {v.entry_count}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono-num">
                          {formatKm(v.total_km)}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono-num">
                          {formatLiters(v.total_liters)}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono-num font-semibold">
                          {formatMMK(v.total_amount_mmk)}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono-num">
                          {formatRate(v.avg_km_per_liter)}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono-num">
                          {formatMMK(v.cost_per_km_mmk)}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 font-mono-num whitespace-nowrap">
                          {formatDateDMY(v.last_fill_date)}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-slate-100 font-bold">
                      <td className="border border-slate-300 px-2.5 py-2">
                        GRAND TOTAL ({vehicles.length} Vehicles)
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 text-right font-mono-num">
                        {kpis?.totalEntries ?? 0}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 text-right font-mono-num">
                        {formatKm(kpis?.totalKm ?? 0)}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 text-right font-mono-num">
                        {formatLiters(kpis?.totalLiters ?? 0)}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 text-right font-mono-num">
                        {formatMMK(kpis?.totalAmountMmk ?? 0)}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 text-right font-mono-num">
                        {formatRate(kpis?.avgKmPerLiter ?? 0)}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 text-right font-mono-num">
                        {formatMMK(kpis?.avgCostPerKm ?? 0)}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2" />
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
        )}

        {/* Section 2: Details Report Table */}
        {showDetails && (
        <div className="space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900">
            {reportOption === 'all' ? '02. Details Report — Fuel Entry Ledger' : 'Details Report — Fuel Entry Ledger'}
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[11px] border border-slate-300">
              <thead>
                <tr className="bg-slate-100 text-slate-800 font-semibold">
                  <th className="border border-slate-300 px-2 py-2 text-center">#</th>
                  <th className="border border-slate-300 px-2 py-2">Fill Date</th>
                  <th className="border border-slate-300 px-2 py-2">Vehicle No</th>
                  <th className="border border-slate-300 px-2 py-2">Slip No</th>
                  <th className="border border-slate-300 px-2 py-2 text-right">Start ODO</th>
                  <th className="border border-slate-300 px-2 py-2 text-right">End ODO</th>
                  <th className="border border-slate-300 px-2 py-2 text-right">Total KM</th>
                  <th className="border border-slate-300 px-2 py-2 text-right">1L MMK</th>
                  <th className="border border-slate-300 px-2 py-2 text-right">Liters</th>
                  <th className="border border-slate-300 px-2 py-2 text-right">Total MMK</th>
                  <th className="border border-slate-300 px-2 py-2 text-right">km/L</th>
                  <th className="border border-slate-300 px-2 py-2">Petrol Shop</th>
                  <th className="border border-slate-300 px-2 py-2">Location</th>
                  <th className="border border-slate-300 px-2 py-2">Remark</th>
                </tr>
              </thead>
              <tbody>
                {entries.length === 0 ? (
                  <tr>
                    <td colSpan={14} className="border border-slate-300 px-3 py-6 text-center text-slate-500">
                      No fuel entries in this report scope.
                    </td>
                  </tr>
                ) : (
                  <>
                    {entries.map((e, idx) => {
                      const kmPerL = e.total_liters > 0 ? e.total_km / e.total_liters : 0;
                      const hasDailyTrips = e.entry_mode === 'daily_trips' && e.trip_logs.length > 0;
                      return (
                        <React.Fragment key={e.id}>
                          <tr>
                            <td className="border border-slate-300 px-2 py-1.5 text-center font-mono-num">
                              {idx + 1}
                            </td>
                            <td className="border border-slate-300 px-2 py-1.5 font-mono-num whitespace-nowrap">
                              {formatDateDMY(e.fill_date)}
                            </td>
                            <td className="border border-slate-300 px-2 py-1.5 font-semibold whitespace-nowrap">
                              {e.vehicle_no}
                            </td>
                            <td className="border border-slate-300 px-2 py-1.5 font-mono-num whitespace-nowrap">
                              {e.slip_no}
                            </td>
                            <td className="border border-slate-300 px-2 py-1.5 text-right font-mono-num whitespace-nowrap">
                              {hasDailyTrips && e.start_odo === 0 && e.end_odo === 0
                                ? `Daily (${e.trip_logs.length})`
                                : formatKm(e.start_odo)}
                            </td>
                            <td className="border border-slate-300 px-2 py-1.5 text-right font-mono-num whitespace-nowrap">
                              {hasDailyTrips && e.start_odo === 0 && e.end_odo === 0
                                ? '—'
                                : formatKm(e.end_odo)}
                            </td>
                            <td className="border border-slate-300 px-2 py-1.5 text-right font-mono-num font-medium">
                              {formatKm(e.total_km)}
                            </td>
                            <td className="border border-slate-300 px-2 py-1.5 text-right font-mono-num">
                              {formatMMK(e.liter_amount_mmk)}
                            </td>
                            <td className="border border-slate-300 px-2 py-1.5 text-right font-mono-num">
                              {formatLiters(e.total_liters)}
                            </td>
                            <td className="border border-slate-300 px-2 py-1.5 text-right font-mono-num font-semibold">
                              {formatMMK(e.total_amount_mmk)}
                            </td>
                            <td className="border border-slate-300 px-2 py-1.5 text-right font-mono-num">
                              {formatRate(kmPerL)}
                            </td>
                            <td className="border border-slate-300 px-2 py-1.5">{e.petrol_shop}</td>
                            <td className="border border-slate-300 px-2 py-1.5">{e.location}</td>
                            <td className="border border-slate-300 px-2 py-1.5">{e.remark || '-'}</td>
                          </tr>
                          {showDailyTripLogs && hasDailyTrips && (
                            <tr className="bg-slate-50/70">
                              <td colSpan={14} className="border border-slate-300 px-3 py-2">
                                <div className="space-y-1.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold text-slate-700">
                                    <span>
                                      Daily Official Trip Log — {e.vehicle_no} (Slip: {e.slip_no})
                                    </span>
                                    <span className="font-mono-num text-slate-800">
                                      {e.trip_logs.length} trips · Total {formatKm(e.total_km)} km
                                    </span>
                                  </div>
                                  <table className="w-full max-w-2xl border-collapse text-[10px] bg-white border border-slate-200">
                                    <thead>
                                      <tr className="bg-slate-100/80 text-slate-600 font-semibold">
                                        <th className="border border-slate-200 px-2 py-1 text-center w-10">#</th>
                                        <th className="border border-slate-200 px-2 py-1">Trip Date</th>
                                        <th className="border border-slate-200 px-2 py-1 text-right">Start ODO (km)</th>
                                        <th className="border border-slate-200 px-2 py-1 text-right">End ODO (km)</th>
                                        <th className="border border-slate-200 px-2 py-1 text-right">Distance (km)</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {e.trip_logs.map((trip, tIdx) => (
                                        <tr key={`${e.id}-rpt-trip-${tIdx}`}>
                                          <td className="border border-slate-200 px-2 py-1 text-center font-mono-num text-slate-500">
                                            {tIdx + 1}
                                          </td>
                                          <td className="border border-slate-200 px-2 py-1 font-mono-num whitespace-nowrap">
                                            {formatDateDMY(trip.date)}
                                          </td>
                                          <td className="border border-slate-200 px-2 py-1 text-right font-mono-num">
                                            {trip.start_odo !== undefined && trip.start_odo !== null
                                              ? formatKm(trip.start_odo)
                                              : '—'}
                                          </td>
                                          <td className="border border-slate-200 px-2 py-1 text-right font-mono-num">
                                            {trip.end_odo !== undefined && trip.end_odo !== null
                                              ? formatKm(trip.end_odo)
                                              : '—'}
                                          </td>
                                          <td className="border border-slate-200 px-2 py-1 text-right font-mono-num font-semibold">
                                            {formatKm(trip.km)}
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
                    })}
                    <tr className="bg-slate-100 font-bold">
                      <td colSpan={6} className="border border-slate-300 px-2 py-2 text-right">
                        TOTAL
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-right font-mono-num">
                        {formatKm(kpis?.totalKm ?? 0)}
                      </td>
                      <td className="border border-slate-300 px-2 py-2" />
                      <td className="border border-slate-300 px-2 py-2 text-right font-mono-num">
                        {formatLiters(kpis?.totalLiters ?? 0)}
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-right font-mono-num">
                        {formatMMK(kpis?.totalAmountMmk ?? 0)}
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-right font-mono-num">
                        {formatRate(kpis?.avgKmPerLiter ?? 0)}
                      </td>
                      <td colSpan={3} className="border border-slate-300 px-2 py-2" />
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
        )}

        {/* Approval / Signature Block */}
        <footer className="grid grid-cols-3 gap-8 pt-8 text-xs text-slate-600">
          <div className="border-t border-slate-400 pt-2">
            <div className="font-semibold text-slate-900">Prepared By</div>
            <div className="mt-0.5">{user.full_name}</div>
          </div>
          <div className="border-t border-slate-400 pt-2">
            <div className="font-semibold text-slate-900">Checked By (Fleet Supervisor)</div>
            <div className="mt-0.5">Name & Signature</div>
          </div>
          <div className="border-t border-slate-400 pt-2">
            <div className="font-semibold text-slate-900">Approved By (Management)</div>
            <div className="mt-0.5">Name & Signature</div>
          </div>
        </footer>
      </article>
    </div>
  );
}
