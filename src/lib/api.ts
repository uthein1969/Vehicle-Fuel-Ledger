import type { FuelFilters } from '../types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const payload = await res.json();
      if (payload && typeof payload.error === 'string') {
        message = payload.error;
      }
    } catch {
      // ignore non-json error bodies
    }
    throw new ApiError(message, res.status);
  }

  return res.json() as Promise<T>;
}

export function buildFilterQuery(filters: Partial<FuelFilters>): string {
  const params = new URLSearchParams();
  if (filters.vehicleNo) params.set('vehicleNo', filters.vehicleNo);
  if (filters.startDate) params.set('startDate', filters.startDate);
  if (filters.endDate) params.set('endDate', filters.endDate);
  if (filters.petrolShop) params.set('petrolShop', filters.petrolShop);
  if (filters.search) params.set('search', filters.search);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export async function fetchSlipBlobUrl(entryId: number, token: string): Promise<string> {
  const res = await fetch(`/api/entries/${entryId}/slip`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new ApiError('Unable to load fuel slip image.', res.status);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function downloadExcelReport(
  filters: Partial<FuelFilters>,
  token: string,
  reportType?: 'all' | 'summary' | 'details'
): Promise<void> {
  const params = new URLSearchParams();
  if (filters.vehicleNo) params.set('vehicleNo', filters.vehicleNo);
  if (filters.startDate) params.set('startDate', filters.startDate);
  if (filters.endDate) params.set('endDate', filters.endDate);
  if (filters.petrolShop) params.set('petrolShop', filters.petrolShop);
  if (filters.search) params.set('search', filters.search);
  if (reportType) params.set('reportType', reportType);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await fetch(`/api/reports/export-excel${qs}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    let msg = 'Failed to export Excel report.';
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      // ignore
    }
    throw new ApiError(msg, res.status);
  }

  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') ?? '';
  const nameMatch = disposition.match(/filename="([^"]+)"/);
  const filename = nameMatch ? nameMatch[1] : `FleetFuel_Report_${new Date().toISOString().slice(0, 10)}.xlsx`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
