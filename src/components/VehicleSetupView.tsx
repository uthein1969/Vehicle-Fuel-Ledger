import React, { useMemo, useState } from 'react';
import { Car, Edit3, Save, Trash2, X } from 'lucide-react';
import type { VehicleCategory, VehicleProfile } from '../types';
import { apiFetch, ApiError } from '../lib/api';
import { formatLiters, formatRate } from '../lib/format';

interface VehicleSetupViewProps {
  token: string;
  profiles: VehicleProfile[];
  knownVehicleNos: string[];
  onChanged: () => void;
}

const VEHICLE_TYPE_SUGGESTIONS = [
  'Sedan',
  'Saloon',
  'SUV',
  'Pickup',
  'Van',
  'Light Truck',
  'Box Truck',
  'Highway Truck',
  'Minibus',
];

const ENGINE_POWER_SUGGESTIONS = [
  '1300 cc',
  '1500 cc',
  '1800 cc',
  '2000 cc',
  '2400 cc',
  '2500 cc',
  '2800 cc',
  '3000 cc',
  '4000 cc',
];

const FUEL_TYPE_SUGGESTIONS = ['92 Octane', '95 Octane', 'Diesel', 'Premium Diesel'];

export function VehicleSetupView({
  token,
  profiles,
  knownVehicleNos,
  onChanged,
}: VehicleSetupViewProps) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [vehicleNo, setVehicleNo] = useState('');
  const [vehicleCategory, setVehicleCategory] = useState<VehicleCategory>('Office');
  const [vehicleType, setVehicleType] = useState('');
  const [enginePower, setEnginePower] = useState('');
  const [standardKmPerLiter, setStandardKmPerLiter] = useState('');
  const [fuelType, setFuelType] = useState('');
  const [remark, setRemark] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | VehicleCategory>('All');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const unconfiguredVehicles = useMemo(() => {
    const existing = new Set(profiles.map((p) => p.vehicle_no.toUpperCase()));
    return knownVehicleNos.filter((v) => !existing.has(v.toUpperCase()));
  }, [profiles, knownVehicleNos]);

  const filteredProfiles = useMemo(() => {
    if (categoryFilter === 'All') return profiles;
    return profiles.filter((p) => p.vehicle_category === categoryFilter);
  }, [profiles, categoryFilter]);

  const resetForm = () => {
    setEditingId(null);
    setVehicleNo('');
    setVehicleCategory('Office');
    setVehicleType('');
    setEnginePower('');
    setStandardKmPerLiter('');
    setFuelType('');
    setRemark('');
  };

  const handleStartEdit = (p: VehicleProfile) => {
    setError(null);
    setSuccessMsg(null);
    setEditingId(p.id);
    setVehicleNo(p.vehicle_no);
    setVehicleCategory(p.vehicle_category ?? 'Office');
    setVehicleType(p.vehicle_type);
    setEnginePower(p.engine_power);
    setStandardKmPerLiter(String(p.standard_km_per_liter));
    setFuelType(p.fuel_type);
    setRemark(p.remark);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const parsedStd = Number(standardKmPerLiter);
    if (!Number.isFinite(parsedStd) || parsedStd <= 0) {
      setError('Standard km per 1 Liter must be greater than 0.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        vehicle_no: vehicleNo.trim().toUpperCase(),
        vehicle_category: vehicleCategory,
        vehicle_type: vehicleType.trim(),
        engine_power: enginePower.trim(),
        standard_km_per_liter: parsedStd,
        fuel_type: fuelType.trim(),
        remark: remark.trim(),
      };

      if (editingId !== null) {
        await apiFetch(`/api/vehicle-profiles/${editingId}`, {
          method: 'PUT',
          token,
          body: payload,
        });
        setSuccessMsg(`Updated standard consumption setup for ${payload.vehicle_no}.`);
      } else {
        await apiFetch('/api/vehicle-profiles', {
          method: 'POST',
          token,
          body: payload,
        });
        setSuccessMsg(`Saved standard consumption setup for ${payload.vehicle_no}.`);
      }

      resetForm();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save vehicle setup.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/vehicle-profiles/${id}`, { method: 'DELETE', token });
      setConfirmDeleteId(null);
      if (editingId === id) resetForm();
      setSuccessMsg('Vehicle setup removed.');
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete vehicle setup.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">
          Vehicle Consumption Setup
        </h1>
        <p className="mt-0.5 text-xs text-slate-500">
          Configure Vehicle Type, Engine Power, and Standard km per 1 Liter for each vehicle. The
          Consumption Calculator automatically reads this setup to calculate expected fuel liters from
          total kilometers driven.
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
        {/* Setup Form */}
        <section className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Car className="h-4 w-4 text-teal-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                {editingId !== null ? 'Edit Vehicle Setup' : 'Add Vehicle Setup'}
              </h2>
            </div>
            {editingId !== null && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                <span>Cancel</span>
              </button>
            )}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="vs-vehicle-no" className="block text-xs font-medium text-slate-700 mb-1">
                Vehicle No <span className="text-red-600">*</span>
              </label>
              <input
                id="vs-vehicle-no"
                list="unconfigured-vehicles-list"
                type="text"
                required
                value={vehicleNo}
                onChange={(e) => setVehicleNo(e.target.value)}
                placeholder="e.g. YGN-6Q/2788"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm uppercase text-slate-900 placeholder:normal-case focus:border-teal-600 focus:outline-none"
              />
              <datalist id="unconfigured-vehicles-list">
                {unconfiguredVehicles.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            </div>

            <div>
              <label htmlFor="vs-category" className="block text-xs font-medium text-slate-700 mb-1">
                Vehicle Category <span className="text-red-600">*</span>
              </label>
              <select
                id="vs-category"
                value={vehicleCategory}
                onChange={(e) => setVehicleCategory(e.target.value as VehicleCategory)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                <option value="Office">Office</option>
                <option value="Rental">Rental</option>
                <option value="Staff">Staff</option>
              </select>
              <p className="mt-1 text-[11px] text-slate-500">
                {vehicleCategory === 'Office'
                  ? 'Office Car: Uses Start & End ODO Meter on Fuel Data Entry.'
                  : `${vehicleCategory} Car: Uses Daily Official Trip Log (Date + KM rows) on Fuel Data Entry.`}
              </p>
            </div>

            <div>
              <label htmlFor="vs-type" className="block text-xs font-medium text-slate-700 mb-1">
                Vehicle Type <span className="text-red-600">*</span>
              </label>
              <input
                id="vs-type"
                list="vehicle-type-suggestions"
                type="text"
                required
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value)}
                placeholder="e.g. SUV, Sedan, Box Truck"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
              <datalist id="vehicle-type-suggestions">
                {VEHICLE_TYPE_SUGGESTIONS.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="vs-engine" className="block text-xs font-medium text-slate-700 mb-1">
                  Engine Power <span className="text-red-600">*</span>
                </label>
                <input
                  id="vs-engine"
                  list="engine-power-suggestions"
                  type="text"
                  required
                  value={enginePower}
                  onChange={(e) => setEnginePower(e.target.value)}
                  placeholder="e.g. 2000 cc"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
                <datalist id="engine-power-suggestions">
                  {ENGINE_POWER_SUGGESTIONS.map((ep) => (
                    <option key={ep} value={ep} />
                  ))}
                </datalist>
              </div>

              <div>
                <label htmlFor="vs-std-km" className="block text-xs font-medium text-slate-700 mb-1">
                  1 Liter = km <span className="text-red-600">*</span>
                </label>
                <input
                  id="vs-std-km"
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="200"
                  required
                  value={standardKmPerLiter}
                  onChange={(e) => setStandardKmPerLiter(e.target.value)}
                  placeholder="e.g. 10"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono-num text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="vs-fuel-type" className="block text-xs font-medium text-slate-700 mb-1">
                Fuel Type (Optional)
              </label>
              <input
                id="vs-fuel-type"
                list="fuel-type-suggestions"
                type="text"
                value={fuelType}
                onChange={(e) => setFuelType(e.target.value)}
                placeholder="e.g. 92 Octane, Diesel"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
              <datalist id="fuel-type-suggestions">
                {FUEL_TYPE_SUGGESTIONS.map((f) => (
                  <option key={f} value={f} />
                ))}
              </datalist>
            </div>

            <div>
              <label htmlFor="vs-remark" className="block text-xs font-medium text-slate-700 mb-1">
                Remark (Optional)
              </label>
              <input
                id="vs-remark"
                type="text"
                value={remark}
                onChange={(e) => setRemark(e.target.value)}
                placeholder="e.g. City route standard"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>
                {submitting
                  ? 'Saving...'
                  : editingId !== null
                  ? 'Update Vehicle Setup'
                  : 'Save Vehicle Setup'}
              </span>
            </button>
          </form>
        </section>

        {/* Configured Vehicles Table */}
        <section className="lg:col-span-8 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Configured Vehicles ({filteredProfiles.length})
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Category and standard km/L rates used by Fuel Data Entry and Consumption Calculator.
              </p>
            </div>

            <div className="inline-flex items-center rounded-lg bg-slate-100 p-1">
              {(['All', 'Office', 'Rental', 'Staff'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    categoryFilter === cat
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="px-5 py-3">Vehicle No</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Vehicle Type</th>
                  <th className="px-4 py-3">Engine Power</th>
                  <th className="px-4 py-3 text-right">Standard Rate</th>
                  <th className="px-4 py-3 text-right">Per 100 km</th>
                  <th className="px-4 py-3">Fuel / Remark</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredProfiles.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-10 text-center text-sm text-slate-500">
                      {profiles.length === 0
                        ? 'No vehicle consumption standards configured yet. Add your first vehicle on the left.'
                        : `No ${categoryFilter} vehicles configured yet.`}
                    </td>
                  </tr>
                ) : (
                  filteredProfiles.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/90">
                      <td className="px-5 py-3.5 font-semibold text-slate-900 whitespace-nowrap">
                        {p.vehicle_no}
                      </td>
                      <td className="px-4 py-3.5 font-medium text-slate-700 whitespace-nowrap">
                        {p.vehicle_category}
                      </td>
                      <td className="px-4 py-3.5 text-slate-700 whitespace-nowrap">
                        {p.vehicle_type}
                      </td>
                      <td className="px-4 py-3.5 font-mono-num text-slate-700 whitespace-nowrap">
                        {p.engine_power}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono-num font-semibold text-teal-700 whitespace-nowrap">
                        {formatRate(p.standard_km_per_liter)} km/L
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono-num text-slate-600 whitespace-nowrap">
                        {formatLiters(100 / p.standard_km_per_liter)} L
                      </td>
                      <td className="px-4 py-3.5 text-slate-500 max-w-[180px] truncate">
                        {[p.fuel_type, p.remark].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        {confirmDeleteId === p.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDelete(p.id)}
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
                              onClick={() => handleStartEdit(p)}
                              title="Edit vehicle setup"
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(p.id)}
                              title="Delete vehicle setup"
                              className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
