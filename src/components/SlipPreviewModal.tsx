import React, { useEffect, useState } from 'react';
import { Download, FileImage, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { FuelEntry } from '../types';
import { fetchSlipBlobUrl } from '../lib/api';
import { formatKm, formatLiters, formatMMK } from '../lib/format';

interface SlipPreviewModalProps {
  entry: FuelEntry | null;
  token: string;
  onClose: () => void;
}

export function SlipPreviewModal({ entry, token, onClose }: SlipPreviewModalProps) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(1);

  useEffect(() => {
    if (!entry) return;
    let active = true;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(null);
    setImageUrl(null);
    setZoom(1);

    fetchSlipBlobUrl(entry.id, token)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setImageUrl(url);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load fuel slip preview.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [entry, token]);

  useEffect(() => {
    if (!entry) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [entry, onClose]);

  if (!entry) return null;

  const handleDownload = () => {
    if (!imageUrl) return;
    const a = document.createElement('a');
    a.href = imageUrl;
    a.download = entry.slip_filename || `slip_${entry.vehicle_no}_${entry.slip_no}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 sm:p-6 no-print"
      role="dialog"
      aria-modal="true"
      aria-label={`Fuel slip preview for ${entry.vehicle_no}`}
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Fuel Slip Attachment</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">{entry.fill_date}</span>
              <span aria-hidden="true">·</span>
              <span>{entry.petrol_shop}</span>
            </div>
            <h3 className="mt-0.5 text-base font-semibold text-slate-900 truncate">
              {entry.vehicle_no} — Slip {entry.slip_no}
            </h3>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
              aria-label="Zoom out"
              title="Zoom out"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <span className="w-12 text-center text-xs font-mono-num text-slate-600">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
              aria-label="Zoom in"
              title="Zoom in"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            {imageUrl && (
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              aria-label="Close preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-b border-slate-200 bg-slate-50 px-5 py-3 text-xs">
          <div>
            <div className="text-slate-500">Distance</div>
            <div className="mt-0.5 font-mono-num font-semibold text-slate-900">
              {formatKm(entry.total_km)} km
            </div>
          </div>
          <div>
            <div className="text-slate-500">Fuel Volume</div>
            <div className="mt-0.5 font-mono-num font-semibold text-slate-900">
              {formatLiters(entry.total_liters)} L
            </div>
          </div>
          <div>
            <div className="text-slate-500">1L Rate</div>
            <div className="mt-0.5 font-mono-num font-semibold text-slate-900">
              {formatMMK(entry.liter_amount_mmk)} MMK
            </div>
          </div>
          <div>
            <div className="text-slate-500">Total Amount</div>
            <div className="mt-0.5 font-mono-num font-semibold text-teal-700">
              {formatMMK(entry.total_amount_mmk)} MMK
            </div>
          </div>
        </div>

        {/* Image Stage */}
        <div className="flex-1 overflow-auto bg-slate-100 p-6 flex items-center justify-center min-h-[360px]">
          {loading && (
            <div className="text-sm text-slate-500">Loading attached fuel slip...</div>
          )}

          {!loading && error && (
            <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-8 py-10 text-center">
              <FileImage className="h-8 w-8 text-slate-400" />
              <div className="text-sm font-medium text-slate-900">Preview Unavailable</div>
              <p className="text-xs text-slate-500">{error}</p>
            </div>
          )}

          {!loading && !error && imageUrl && (
            <img
              src={imageUrl}
              alt={`Fuel receipt slip ${entry.slip_no} for vehicle ${entry.vehicle_no}`}
              referrerPolicy="no-referrer"
              style={{ transform: `scale(${zoom})`, transformOrigin: 'center top' }}
              className="max-h-[62vh] max-w-full rounded-lg border border-slate-200 bg-white shadow-sm transition-transform duration-150"
            />
          )}
        </div>
      </div>
    </div>
  );
}
