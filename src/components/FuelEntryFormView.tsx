import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Calculator, Car, Image as ImageIcon, Save, Settings2, Trash2, Upload, X } from 'lucide-react';
import type { FuelEntry, VehicleProfile, VehicleSummary } from '../types';
import { apiFetch, ApiError, fetchSlipBlobUrl } from '../lib/api';
import { formatKm, formatLiters, formatMMK, formatRate, prepareSlipImage, todayIsoDate } from '../lib/format';

interface FuelEntryFormViewProps {
  token: string;
  editingEntry: FuelEntry | null;
  vehicles: VehicleSummary[];
  vehicleProfiles: VehicleProfile[];
  knownShops: string[];
  onProfilesChanged: () => void;
  onSaved: () => void;
  onCancel: () => void;
}

export function FuelEntryFormView({
  token,
  editingEntry,
  vehicles,
  vehicleProfiles,
  knownShops,
  onProfilesChanged,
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
  const [totalLitersInput, setTotalLitersInput] = useState(
    editingEntry ? String(Number(editingEntry.total_liters.toFixed(2))) : ''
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

  // Inline quick vehicle setup state inside Consumption Calculator
  const [quickSetupOpen, setQuickSetupOpen] = useState(false);
  const [qsType, setQsType] = useState('');
  const [qsEngine, setQsEngine] = useState('');
  const [qsStdKmL, setQsStdKmL] = useState('');
  const [qsSaving, setQsSaving] = useState(false);
  const [qsError, setQsError] = useState<string | null>(null);

  const normalizedVehicleNo = vehicleNo.trim().toUpperCase();

  const allVehicleSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const v of vehicles) set.add(v.vehicle_no);
    for (const p of vehicleProfiles) set.add(p.vehicle_no);
    return Array.from(set).sort();
  }, [vehicles, vehicleProfiles]);

  const matchedVehicle = useMemo(() => {
    if (!normalizedVehicleNo) return null;
    return vehicles.find((v) => v.vehicle_no === normalizedVehicleNo) ?? null;
  }, [normalizedVehicleNo, vehicles]);

  const matchedProfile = useMemo(() => {
    if (!normalizedVehicleNo) return null;
    return vehicleProfiles.find((p) => p.vehicle_no.toUpperCase() === normalizedVehicleNo) ?? null;
  }, [normalizedVehicleNo, vehicleProfiles]);

  const handleOpenQuickSetup = () => {
    setQsError(null);
    setQsType(matchedProfile?.vehicle_type ?? '');
    setQsEngine(matchedProfile?.engine_power ?? '');
    setQsStdKmL(matchedProfile ? String(matchedProfile.standard_km_per_liter) : '');
    setQuickSetupOpen(true);
  };

  const handleSaveQuickSetup = async () => {
    if (!normalizedVehicleNo) {
      setQsError('Enter a Vehicle No first.');
      return;
    }
    const stdRate = Number(qsStdKmL);
    if (!qsType.trim() || !qsEngine.trim() || !Number.isFinite(stdRate) || stdRate <= 0) {
      setQsError('Fill Vehicle Type, Engine Power, and Standard km/L (> 0).');
      return;
    }
    setQsSaving(true);
    setQsError(null);
    try {
      await apiFetch('/api/vehicle-profiles', {
        method: 'POST',
        token,
        body: {
          vehicle_no: normalizedVehicleNo,
          vehicle_type: qsType.trim(),
          engine_power: qsEngine.trim(),
          standard_km_per_liter: stdRate,
          fuel_type: matchedProfile?.fuel_type ?? '',
          remark: matchedProfile?.remark ?? '',
        },
      });
      setQuickSetupOpen(false);
      onProfilesChanged();
    } catch (err) {
      setQsError(err instanceof ApiError ? err.message : 'Failed to save vehicle setup.');
    } finally {
      setQsSaving(false);
    }
  };

  const parsedStart = Number(startOdo);
  const parsedEnd = Number(endOdo);
  const parsedRate = Number(literAmountMmk);
  const parsedLiters = Number(totalLitersInput);
  const parsedTotal = Number(totalAmountMmk);

  const handleLiterRateChange = (val: string) => {
    setLiterAmountMmk(val);
    const rate = Number(val);
    if (!Number.isFinite(rate) || rate <= 0) return;
    const liters = Number(totalLitersInput);
    const total = Number(totalAmountMmk);
    if (totalLitersInput !== '' && Number.isFinite(liters) && liters > 0) {
      setTotalAmountMmk(String(Math.round(rate * liters)));
    } else if (totalAmountMmk !== '' && Number.isFinite(total) && total > 0) {
      setTotalLitersInput(String(Number((total / rate).toFixed(2))));
    }
  };

  const handleTotalLitersChange = (val: string) => {
    setTotalLitersInput(val);
    const liters = Number(val);
    const rate = Number(literAmountMmk);
    if (val !== '' && Number.isFinite(liters) && liters > 0 && Number.isFinite(rate) && rate > 0) {
      setTotalAmountMmk(String(Math.round(rate * liters)));
    }
  };

  const handleTotalAmountChange = (val: string) => {
    setTotalAmountMmk(val);
    const total = Number(val);
    const rate = Number(literAmountMmk);
    if (val !== '' && Number.isFinite(total) && total > 0 && Number.isFinite(rate) && rate > 0) {
      setTotalLitersInput(String(Number((total / rate).toFixed(2))));
    }
  };

  const totalKm =
    startOdo !== '' && endOdo !== '' && Number.isFinite(parsedStart) && Number.isFinite(parsedEnd)
      ? Number((parsedEnd - parsedStart).toFixed(2))
      : null;

  const calculatedLiters =
    totalLitersInput !== '' && Number.isFinite(parsedLiters) && parsedLiters > 0
      ? parsedLiters
      : Number.isFinite(parsedRate) && parsedRate > 0 && Number.isFinite(parsedTotal) && parsedTotal > 0
      ? parsedTotal / parsedRate
      : null;

  const expectedStandardLiters =
    matchedProfile && totalKm !== null && totalKm > 0 && matchedProfile.standard_km_per_liter > 0
      ? totalKm / matchedProfile.standard_km_per_liter
      : null;

  const litersVariance =
    calculatedLiters !== null && expectedStandardLiters !== null
      ? calculatedLiters - expectedStandardLiters
      : null;

  const expectedStandardCost =
    expectedStandardLiters !== null && Number.isFinite(parsedRate) && parsedRate > 0
      ? expectedStandardLiters * parsedRate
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
    if (totalLitersInput !== '' && (!Number.isFinite(parsedLiters) || parsedLiters <= 0)) {
      setError('Total Liters must be greater than 0.');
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
        total_liters:
          totalLitersInput !== '' && Number.isFinite(parsedLiters) && parsedLiters > 0
            ? parsedLiters
            : Number((parsedTotal / parsedRate).toFixed(3)),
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
                {allVehicleSuggestions.map((v) => (
                  <option key={v} value={v} />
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

          <div className="border-t border-slate-100 pt-5 grid grid-cols-1 sm:grid-cols-3 gap-5">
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
                onChange={(e) => handleLiterRateChange(e.target.value)}
                placeholder="3400"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono-num text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            {/* 8. Total Liters */}
            <div>
              <label htmlFor="entry-total-liters" className="block text-sm font-medium text-slate-700 mb-1.5">
                8. Total Liters (L) <span className="text-red-600">*</span>
              </label>
              <input
                id="entry-total-liters"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={totalLitersInput}
                onChange={(e) => handleTotalLitersChange(e.target.value)}
                placeholder="31.00"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono-num text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            {/* 9. Total Amount MMK */}
            <div>
              <label htmlFor="entry-total-amount" className="block text-sm font-medium text-slate-700 mb-1.5">
                9. Total Amount (MMK) <span className="text-red-600">*</span>
              </label>
              <input
                id="entry-total-amount"
                type="number"
                step="1"
                min="1"
                required
                value={totalAmountMmk}
                onChange={(e) => handleTotalAmountChange(e.target.value)}
                placeholder="105400"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono-num text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>
          </div>

          <div className="border-t border-slate-100 pt-5 grid grid-cols-1 sm:grid-cols-2 gap-5">
            {/* 10. Petrol Shop */}
            <div>
              <label htmlFor="entry-shop" className="block text-sm font-medium text-slate-700 mb-1.5">
                10. Petrol Shop <span className="text-red-600">*</span>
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

            {/* 11. Location */}
            <div>
              <label htmlFor="entry-location" className="block text-sm font-medium text-slate-700 mb-1.5">
                11. Location <span className="text-red-600">*</span>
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

          {/* 12. Remark */}
          <div>
            <label htmlFor="entry-remark" className="block text-sm font-medium text-slate-700 mb-1.5">
              12. Remark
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

        {/* Right Side: Consumption Calculator + Slip Attachment */}
        <div className="lg:col-span-4 space-y-6">
          {/* Consumption Calculator */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Calculator className="h-4 w-4 text-teal-700 shrink-0" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    Consumption Calculator
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  သတ်မှတ်နှုန်းဖြင့် ဆီလီတာ တွက်ချက်မှု
                </p>
              </div>
              {normalizedVehicleNo && !quickSetupOpen && (
                <button
                  type="button"
                  onClick={handleOpenQuickSetup}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  <span>{matchedProfile ? 'Edit Setup' : 'Set Up'}</span>
                </button>
              )}
            </div>

            {/* Vehicle Setup Info or Inline Quick Setup */}
            {quickSetupOpen ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">
                    Vehicle Setup — {normalizedVehicleNo}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuickSetupOpen(false)}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label="Close vehicle quick setup"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                {qsError && <div className="text-xs text-red-600">{qsError}</div>}
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Vehicle Type · ကားအမျိုးအစား
                    </label>
                    <input
                      type="text"
                      value={qsType}
                      onChange={(e) => setQsType(e.target.value)}
                      placeholder="e.g. SUV, Sedan, Box Truck"
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Engine Power
                      </label>
                      <input
                        type="text"
                        value={qsEngine}
                        onChange={(e) => setQsEngine(e.target.value)}
                        placeholder="e.g. 2000 cc"
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        1 Liter = km
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min="0.1"
                        value={qsStdKmL}
                        onChange={(e) => setQsStdKmL(e.target.value)}
                        placeholder="e.g. 10"
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num text-slate-900 focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={qsSaving}
                    onClick={handleSaveQuickSetup}
                    className="w-full rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                  >
                    {qsSaving ? 'Saving Setup...' : 'Save Vehicle Setup'}
                  </button>
                </div>
              </div>
            ) : matchedProfile ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                    <Car className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    <span>{matchedProfile.vehicle_type}</span>
                  </span>
                  <span className="font-mono-num text-slate-600">{matchedProfile.engine_power}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-slate-600">
                  <span>Standard Rate (Setup)</span>
                  <span className="font-mono-num font-semibold text-teal-700">
                    1 L = {formatRate(matchedProfile.standard_km_per_liter)} km
                  </span>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3.5 py-3 text-xs text-slate-600 space-y-1.5">
                <div className="font-medium text-slate-800">
                  {normalizedVehicleNo
                    ? `No Vehicle Setup for ${normalizedVehicleNo}`
                    : 'Enter a Vehicle No to load standard rate'}
                </div>
                <p className="text-[11px] leading-relaxed text-slate-500">
                  {normalizedVehicleNo
                    ? 'Click "Set Up" above or open Vehicle Setup to configure Vehicle Type, Engine Power, and km per 1 Liter.'
                    : 'Once a configured vehicle is selected, expected fuel liters will calculate automatically from Total KM.'}
                </p>
              </div>
            )}

            {/* Primary Expected Liters Result */}
            <div className="rounded-lg border border-teal-200 bg-teal-50/50 px-4 py-3">
              <div className="text-xs text-teal-900">
                Expected Fuel Liters (Standard) · သတ်မှတ်နှုန်းအရ ဆီလီတာ
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2 flex-wrap">
                <span className="text-xl font-bold font-mono-num text-teal-800 whitespace-nowrap">
                  {expectedStandardLiters !== null
                    ? `${formatLiters(expectedStandardLiters)} L`
                    : '—'}
                </span>
                {matchedProfile && totalKm !== null && totalKm > 0 && (
                  <span className="text-[11px] font-mono-num text-teal-700 whitespace-nowrap">
                    {formatKm(totalKm)} km ÷ {formatRate(matchedProfile.standard_km_per_liter)}
                  </span>
                )}
              </div>
              {expectedStandardCost !== null && (
                <div className="mt-1 text-[11px] font-mono-num text-teal-700">
                  Est. Standard Cost: {formatMMK(expectedStandardCost)} MMK
                </div>
              )}
            </div>

            {/* Detailed Comparison Rows */}
            <div className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between gap-3 py-2 border-b border-slate-100">
                <span className="text-slate-500">Total Distance</span>
                <span className="font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                  {totalKm !== null && totalKm >= 0 ? `${formatKm(totalKm)} km` : '—'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 py-2 border-b border-slate-100">
                <span className="text-slate-500">Actual Filled Liters</span>
                <span className="font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                  {calculatedLiters !== null ? `${formatLiters(calculatedLiters)} L` : '—'}
                </span>
              </div>

              {litersVariance !== null && (
                <div className="flex items-center justify-between gap-3 py-2 border-b border-slate-100">
                  <span className="text-slate-500">Variance (Actual vs Std)</span>
                  <span
                    className={`font-mono-num font-semibold whitespace-nowrap ${
                      litersVariance > 0.5
                        ? 'text-red-700'
                        : litersVariance < -0.5
                        ? 'text-emerald-700'
                        : 'text-slate-800'
                    }`}
                  >
                    {litersVariance > 0 ? '+' : ''}
                    {formatLiters(litersVariance)} L{' '}
                    <span className="font-sans text-xs font-medium">
                      {litersVariance > 0.5
                        ? '(Over)'
                        : litersVariance < -0.5
                        ? '(Under)'
                        : '(On Target)'}
                    </span>
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 py-2 border-b border-slate-100">
                <span className="text-slate-500">Actual Efficiency</span>
                <span className="font-mono-num font-semibold text-teal-700 whitespace-nowrap">
                  {calculatedEfficiency !== null ? `${formatRate(calculatedEfficiency)} km/L` : '—'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 py-1">
                <span className="text-slate-500">Cost per Kilometer</span>
                <span className="font-mono-num font-medium text-slate-700 whitespace-nowrap">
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
