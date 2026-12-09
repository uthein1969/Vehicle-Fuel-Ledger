import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Image as ImageIcon, Save, Trash2, Upload } from 'lucide-react';
import type { FuelEntry, VehicleSummary } from '../types';
import { apiFetch, ApiError, fetchSlipBlobUrl } from '../lib/api';
import { formatKm, formatLiters, formatMMK, formatRate, prepareSlipImage, todayIsoDate } from '../lib/format';

interface FuelEntryFormViewProps {
  token: string;
  editingEntry: FuelEntry | null;
  vehicles: VehicleSummary[];
  knownShops: string[];
  onSaved: () => void;
  onCancel: () => void;
}

export function FuelEntryFormView({
  token,
  editingEntry,
  vehicles,
  knownShops,
  onSaved,
  onCancel,
}: FuelEntryFormViewProps) {
  const isEditing = Boolean(editingEntry);

  const [vehicleNo, setVehicleNo] = useState(editingEntry?.vehicle_no ?? '');
  const [slipNo, setSlipNo] = useState(editingEntry?.slip_no ?? '');
  const [fillDate, setFillDate] = useState(editingEntry?.fill_date ?? todayIsoDate());
  const [startOdo, setStartOdo] = useState(editingEntry ? String(editingEntry.start_odo) : '');
  const [endOdo, setEndOdo] = useState(editingEntry ? String(editingEntry.end_odo) : '');
  const [literAmountMmk, setLiterAmountMmk] = useState(
    editingEntry ? String(editingEntry.liter_amount_mmk) : ''
  );
  const [totalAmountMmk, setTotalAmountMmk] = useState(
    editingEntry ? String(editingEntry.total_amount_mmk) : ''
  );
  const [petrolShop, setPetrolShop] = useState(editingEntry?.petrol_shop ?? '');
  const [location, setLocation] = useState(editingEntry?.location ?? '');
  const [remark, setRemark] = useState(editingEntry?.remark ?? '');

  // Slip attachment state
  const [newSlipDataUrl, setNewSlipDataUrl] = useState<string | null>(null);
  const [newSlipFilename, setNewSlipFilename] = useState<string | null>(null);
  const [existingSlipUrl, setExistingSlipUrl] = useState<string | null>(null);
  const [removeExistingSlip, setRemoveExistingSlip] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!editingEntry || !editingEntry.has_slip) {
      setExistingSlipUrl(null);
      return;
    }
    let active = true;
    let blobUrl: string | null = null;
    fetchSlipBlobUrl(editingEntry.id, token)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        blobUrl = url;
        setExistingSlipUrl(url);
      })
      .catch(() => {
        if (active) setExistingSlipUrl(null);
      });
    return () => {
      active = false;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [editingEntry, token]);

  const matchedVehicle = useMemo(() => {
    const cleaned = vehicleNo.trim().toUpperCase();
    if (!cleaned) return null;
    return vehicles.find((v) => v.vehicle_no === cleaned) ?? null;
  }, [vehicleNo, vehicles]);

  const parsedStart = Number(startOdo);
  const parsedEnd = Number(endOdo);
  const parsedRate = Number(literAmountMmk);
  const parsedTotal = Number(totalAmountMmk);

  const totalKm =
    startOdo !== '' && endOdo !== '' && Number.isFinite(parsedStart) && Number.isFinite(parsedEnd)
      ? Number((parsedEnd - parsedStart).toFixed(2))
      : null;

  const calculatedLiters =
    Number.isFinite(parsedRate) && parsedRate > 0 && Number.isFinite(parsedTotal) && parsedTotal > 0
      ? parsedTotal / parsedRate
      : null;

  const calculatedEfficiency =
    totalKm !== null && totalKm > 0 && calculatedLiters !== null && calculatedLiters > 0
      ? totalKm / calculatedLiters
      : null;

  const calculatedCostPerKm =
    totalKm !== null && totalKm > 0 && Number.isFinite(parsedTotal) && parsedTotal > 0
      ? parsedTotal / totalKm
      : null;

  const handleApplyLastOdo = () => {
    if (matchedVehicle) {
      setStartOdo(String(matchedVehicle.last_end_odo));
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const prepared = await prepareSlipImage(file);
      setNewSlipDataUrl(prepared.dataUrl);
      setNewSlipFilename(prepared.filename);
      setRemoveExistingSlip(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to attach image.');
    }
  };

  const handleRemoveSlip = () => {
    setNewSlipDataUrl(null);
    setNewSlipFilename(null);
    if (editingEntry?.has_slip) {
      setRemoveExistingSlip(true);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (totalKm === null || totalKm < 0) {
      setError('End ODO Meter must be greater than or equal to Start ODO Meter.');
      return;
    }
    if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
      setError('1 Liter Amount (MMK) must be greater than 0.');
      return;
    }
    if (!Number.isFinite(parsedTotal) || parsedTotal <= 0) {
      setError('Total Amount (MMK) must be greater than 0.');
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        vehicle_no: vehicleNo.trim().toUpperCase(),
        slip_no: slipNo.trim(),
        fill_date: fillDate,
        start_odo: parsedStart,
        end_odo: parsedEnd,
        liter_amount_mmk: parsedRate,
        total_amount_mmk: parsedTotal,
        petrol_shop: petrolShop.trim(),
        location: location.trim(),
        remark: remark.trim(),
      };

      if (newSlipDataUrl) {
        payload.slip_data_url = newSlipDataUrl;
        payload.slip_filename = newSlipFilename;
      } else if (isEditing && removeExistingSlip) {
        payload.remove_slip = true;
      }

      if (isEditing && editingEntry) {
        await apiFetch(`/api/entries/${editingEntry.id}`, {
          method: 'PUT',
          token,
          body: payload,
        });
      } else {
        await apiFetch('/api/entries', {
          method: 'POST',
          token,
          body: payload,
        });
      }

      onSaved();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Failed to save fuel entry. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const activePreviewUrl = newSlipDataUrl ?? (!removeExistingSlip ? existingSlipUrl : null);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 mb-1 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Dashboard</span>
          </button>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            {isEditing
              ? `Edit Fuel Entry — ${editingEntry?.vehicle_no}`
              : 'Fuel Data Entry Form · စက်သုံးဆီ ဖြည့်သွင်းမှု မှတ်တမ်း'}
          </h1>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main 11-Field Data Entry Card */}
        <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {/* 1. Vehicle No */}
            <div>
              <label htmlFor="entry-vehicle" className="block text-sm font-medium text-slate-700 mb-1.5">
                1. Vehicle No <span className="text-red-600">*</span>
              </label>
              <input
                id="entry-vehicle"
                list="known-vehicles-list"
                type="text"
                required
                value={vehicleNo}
                onChange={(e) => setVehicleNo(e.target.value)}
                placeholder="e.g. YGN-4K/8821"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm uppercase text-slate-900 placeholder:normal-case placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
              <datalist id="known-vehicles-list">
                {vehicles.map((v) => (
                  <option key={v.vehicle_no} value={v.vehicle_no} />
                ))}
              </datalist>
              {matchedVehicle && !isEditing && (
                <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500">
                  <span className="font-mono-num">
                    Last End ODO: {formatKm(matchedVehicle.last_end_odo)} km
                  </span>
                  <button
                    type="button"
                    onClick={handleApplyLastOdo}
                    className="font-medium text-teal-700 hover:underline cursor-pointer"
                  >
                    Use as Start ODO
                  </button>
                </div>
              )}
            </div>

            {/* 2. Slip No */}
            <div>
              <label htmlFor="entry-slip" className="block text-sm font-medium text-slate-700 mb-1.5">
                2. Slip No <span className="text-red-600">*</span>
              </label>
              <input
                id="entry-slip"
                type="text"
                required
                value={slipNo}
                onChange={(e) => setSlipNo(e.target.value)}
                placeholder="e.g. DNK-260412"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono-num text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            {/* 3. Fill Date */}
            <div>
              <label htmlFor="entry-date" className="block text-sm font-medium text-slate-700 mb-1.5">
                3. Fill Date <span className="text-red-600">*</span>
              </label>
              <input
                id="entry-date"
                type="date"
                required
                value={fillDate}
                onChange={(e) => setFillDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono-num text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            {/* 6. Total Kilometer (Auto-Calculated) placed in odometer section below */}
            <div className="hidden sm:block" aria-hidden="true" />
          </div>

          <div className="border-t border-slate-100 pt-5 grid grid-cols-1 sm:grid-cols-3 gap-5">
            {/* 4. Start ODO Meter */}
            <div>
              <label htmlFor="entry-start-odo" className="block text-sm font-medium text-slate-700 mb-1.5">
                4. Start ODO Meter (km) <span className="text-red-600">*</span>
              </label>
              <input
                id="entry-start-odo"
                type="number"
                step="0.1"
                min="0"
                required
                value={startOdo}
                onChange={(e) => setStartOdo(e.target.value)}
                placeholder="48120"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono-num text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            {/* 5. End ODO Meter */}
            <div>
              <label htmlFor="entry-end-odo" className="block text-sm font-medium text-slate-700 mb-1.5">
                5. End ODO Meter (km) <span className="text-red-600">*</span>
              </label>
              <input
                id="entry-end-odo"
                type="number"
                step="0.1"
                min="0"
                required
                value={endOdo}
                onChange={(e) => setEndOdo(e.target.value)}
                placeholder="48635"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono-num text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            {/* 6. Total Kilometer */}
            <div>
              <label htmlFor="entry-total-km" className="block text-sm font-medium text-slate-700 mb-1.5">
                6. Total Kilometer (End − Start)
              </label>
              <input
                id="entry-total-km"
                type="text"
                readOnly
                value={
                  totalKm === null
                    ? '0 km'
                    : totalKm < 0
                    ? `Invalid (${totalKm} km)`
                    : `${formatKm(totalKm)} km`
                }
                className={`w-full rounded-lg border px-3.5 py-2.5 text-sm font-mono-num font-semibold focus:outline-none ${
                  totalKm !== null && totalKm < 0
                    ? 'border-red-300 bg-red-50 text-red-700'
                    : 'border-slate-200 bg-slate-50 text-slate-900'
                }`}
              />
            </div>
          </div>

          <div className="border-t border-slate-100 pt-5 grid grid-cols-1 sm:grid-cols-2 gap-5">
            {/* 7. 1 Liter Amount MMK */}
            <div>
              <label htmlFor="entry-liter-rate" className="block text-sm font-medium text-slate-700 mb-1.5">
                7. 1 Liter Amount (MMK) <span className="text-red-600">*</span>
              </label>
              <input
                id="entry-liter-rate"
                type="number"
                step="1"
                min="1"
                required
                value={literAmountMmk}
                onChange={(e) => setLiterAmountMmk(e.target.value)}
                placeholder="3050"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono-num text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            {/* 8. Total Amount MMK */}
            <div>
              <label htmlFor="entry-total-amount" className="block text-sm font-medium text-slate-700 mb-1.5">
                8. Total Amount (MMK) <span className="text-red-600">*</span>
              </label>
              <input
                id="entry-total-amount"
                type="number"
                step="1"
                min="1"
                required
                value={totalAmountMmk}
                onChange={(e) => setTotalAmountMmk(e.target.value)}
                placeholder="137250"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono-num text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>
          </div>

          <div className="border-t border-slate-100 pt-5 grid grid-cols-1 sm:grid-cols-2 gap-5">
            {/* 9. Petrol Shop */}
            <div>
              <label htmlFor="entry-shop" className="block text-sm font-medium text-slate-700 mb-1.5">
                9. Petrol Shop <span className="text-red-600">*</span>
              </label>
              <input
                id="entry-shop"
                list="known-shops-list"
                type="text"
                required
                value={petrolShop}
                onChange={(e) => setPetrolShop(e.target.value)}
                placeholder="e.g. Denko Station #12"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
              <datalist id="known-shops-list">
                {knownShops.map((shop) => (
                  <option key={shop} value={shop} />
                ))}
              </datalist>
            </div>

            {/* 10. Location */}
            <div>
              <label htmlFor="entry-location" className="block text-sm font-medium text-slate-700 mb-1.5">
                10. Location <span className="text-red-600">*</span>
              </label>
              <input
                id="entry-location"
                type="text"
                required
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Hlaing Tharyar, Yangon"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>
          </div>

          {/* 11. Remark */}
          <div>
            <label htmlFor="entry-remark" className="block text-sm font-medium text-slate-700 mb-1.5">
              11. Remark
            </label>
            <textarea
              id="entry-remark"
              rows={3}
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              placeholder="Optional trip route, fuel grade, or driver note..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            />
          </div>

          {/* Submit Row */}
          <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>{submitting ? 'Saving...' : isEditing ? 'Update Fuel Entry' : 'Save Fuel Entry'}</span>
            </button>
          </div>
        </div>

        {/* Right Side: Live Calculation Summary + Slip Attachment */}
        <div className="lg:col-span-4 space-y-6">
          {/* Live Fuel Calculation */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Live Consumption Calculation
            </h2>
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Calculated Liters</span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {calculatedLiters !== null ? `${formatLiters(calculatedLiters)} L` : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Total Distance</span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {totalKm !== null && totalKm >= 0 ? `${formatKm(totalKm)} km` : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Fuel Efficiency</span>
                <span className="font-mono-num font-semibold text-teal-700">
                  {calculatedEfficiency !== null ? `${formatRate(calculatedEfficiency)} km/L` : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-slate-500">Cost per Kilometer</span>
                <span className="font-mono-num font-medium text-slate-700">
                  {calculatedCostPerKm !== null ? `${formatMMK(calculatedCostPerKm)} MMK/km` : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Slip Attachment Panel */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Fuel Slip Attachment · ဆီ Slip ပူးတွဲရန်
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  JPEG, PNG, or WebP receipt photo (auto-optimized).
                </p>
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => handleFileChange(e.target.files?.[0])}
              className="hidden"
            />

            {activePreviewUrl ? (
              <div className="space-y-3">
                <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                  <img
                    src={activePreviewUrl}
                    alt="Attached fuel slip preview"
                    referrerPolicy="no-referrer"
                    className="max-h-72 w-full object-contain bg-slate-100"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate text-slate-600">
                    {newSlipFilename ?? editingEntry?.slip_filename ?? 'Attached slip'}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="font-medium text-teal-700 hover:underline cursor-pointer"
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      onClick={handleRemoveSlip}
                      className="inline-flex items-center gap-1 font-medium text-red-600 hover:underline cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center hover:border-teal-600 hover:bg-teal-50/30 transition-colors cursor-pointer"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white border border-slate-200 text-slate-600">
                  <Upload className="h-4 w-4" />
                </div>
                <div className="text-sm font-medium text-slate-800">Upload Fuel Slip Photo</div>
                <div className="text-xs text-slate-500">
                  Click to choose a receipt image · Previewable on Dashboard
                </div>
              </button>
            )}

            {!activePreviewUrl && (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                <span>Optional — you can attach or update the slip anytime.</span>
              </div>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
