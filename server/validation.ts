export interface ValidatedSlip {
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  filename: string;
  base64: string;
}

export type VehicleCategory = 'Office' | 'Rental' | 'Staff';
export type EntryMode = 'odometer' | 'daily_trips';

export interface DailyTripLog {
  date: string;
  start_odo?: number | null;
  end_odo?: number | null;
  km: number;
}

export interface ValidatedFuelEntryInput {
  vehicle_no: string;
  slip_no: string;
  fill_date: string;
  start_odo: number;
  end_odo: number;
  total_km: number;
  liter_amount_mmk: number;
  total_amount_mmk: number;
  total_liters: number;
  petrol_shop: string;
  location: string;
  remark: string;
  entry_mode: EntryMode;
  trip_logs: DailyTripLog[];
  trip_logs_json: string;
}

const MAX_SLIP_BYTES = 3 * 1024 * 1024; // 3MB decoded max

export function validateSlipImage(
  dataUrl: unknown,
  filename: unknown
): { ok: true; slip: ValidatedSlip } | { ok: false; error: string } {
  if (typeof dataUrl !== 'string' || !dataUrl.trim()) {
    return { ok: false, error: 'Slip image data is empty.' };
  }

  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return { ok: false, error: 'Slip attachment must be a valid JPEG, PNG, or WebP image.' };
  }

  const declaredMime = match[1] as 'image/jpeg' | 'image/png' | 'image/webp';
  const rawB64 = match[2];
  const buf = Buffer.from(rawB64, 'base64');

  if (buf.length === 0 || buf.length > MAX_SLIP_BYTES) {
    return { ok: false, error: 'Slip image must be smaller than 3 MB.' };
  }

  // Verify actual magic bytes match declared image MIME type
  const isJpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng =
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a;
  const isWebp =
    buf.length >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50;

  let verifiedMime: 'image/jpeg' | 'image/png' | 'image/webp' | null = null;
  if (isJpeg && declaredMime === 'image/jpeg') verifiedMime = 'image/jpeg';
  if (isPng && declaredMime === 'image/png') verifiedMime = 'image/png';
  if (isWebp && declaredMime === 'image/webp') verifiedMime = 'image/webp';

  if (!verifiedMime) {
    return { ok: false, error: 'Uploaded file signature does not match a valid JPEG, PNG, or WebP image.' };
  }

  const safeName =
    typeof filename === 'string' && filename.trim()
      ? filename
          .trim()
          .replace(/[^a-zA-Z0-9._-]/g, '_')
          .slice(0, 100)
      : `slip.${verifiedMime === 'image/png' ? 'png' : verifiedMime === 'image/webp' ? 'webp' : 'jpg'}`;

  return {
    ok: true,
    slip: {
      mime: verifiedMime,
      filename: safeName,
      base64: buf.toString('base64'),
    },
  };
}

export function validateFuelEntryPayload(
  body: Record<string, unknown>
): { ok: true; data: ValidatedFuelEntryInput } | { ok: false; error: string } {
  const vehicleNo = typeof body.vehicle_no === 'string' ? body.vehicle_no.trim().toUpperCase() : '';
  const slipNo = typeof body.slip_no === 'string' ? body.slip_no.trim() : '';
  const fillDate = typeof body.fill_date === 'string' ? body.fill_date.trim() : '';
  const petrolShop = typeof body.petrol_shop === 'string' ? body.petrol_shop.trim() : '';
  const location = typeof body.location === 'string' ? body.location.trim() : '';
  const remark = typeof body.remark === 'string' ? body.remark.trim() : '';

  const rawMode = typeof body.entry_mode === 'string' ? body.entry_mode.trim() : 'odometer';
  if (rawMode !== 'odometer' && rawMode !== 'daily_trips') {
    return { ok: false, error: 'Invalid fuel entry mode.' };
  }
  const entryMode: EntryMode = rawMode;

  const literAmountMmk = Number(body.liter_amount_mmk);
  const totalAmountMmk = Number(body.total_amount_mmk);
  const hasExplicitLiters = body.total_liters !== undefined && body.total_liters !== null && body.total_liters !== '';
  const explicitLiters = hasExplicitLiters ? Number(body.total_liters) : NaN;

  if (!vehicleNo || vehicleNo.length > 40) {
    return { ok: false, error: 'Vehicle No is required (max 40 characters).' };
  }
  if (!slipNo || slipNo.length > 60) {
    return { ok: false, error: 'Slip No is required (max 60 characters).' };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fillDate)) {
    return { ok: false, error: 'Fill Date must be in YYYY-MM-DD format.' };
  }

  let startOdo = 0;
  let endOdo = 0;
  let totalKm = 0;
  const validatedTrips: DailyTripLog[] = [];

  if (entryMode === 'odometer') {
    startOdo = Number(body.start_odo);
    endOdo = Number(body.end_odo);
    if (!Number.isFinite(startOdo) || startOdo < 0 || startOdo > 9_999_999) {
      return { ok: false, error: 'Start ODO Meter must be a valid non-negative number.' };
    }
    if (!Number.isFinite(endOdo) || endOdo < 0 || endOdo > 9_999_999) {
      return { ok: false, error: 'End ODO Meter must be a valid non-negative number.' };
    }
    if (endOdo < startOdo) {
      return { ok: false, error: 'End ODO Meter must be greater than or equal to Start ODO Meter.' };
    }
    totalKm = Number((endOdo - startOdo).toFixed(2));
  } else {
    const rawTrips = body.trip_logs;
    if (!Array.isArray(rawTrips) || rawTrips.length === 0) {
      return { ok: false, error: 'Add at least one daily trip row (Date and Kilometer).' };
    }
    if (rawTrips.length > 100) {
      return { ok: false, error: 'A single entry cannot exceed 100 daily trip rows.' };
    }
    let minStartOdo: number | null = null;
    let maxEndOdo: number | null = null;

    for (let i = 0; i < rawTrips.length; i++) {
      const item = rawTrips[i] as Record<string, unknown> | null;
      const tripDate = typeof item?.date === 'string' ? item.date.trim() : '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tripDate)) {
        return { ok: false, error: `Row #${i + 1}: Valid trip date is required.` };
      }

      const hasStart = item?.start_odo !== undefined && item?.start_odo !== null && item?.start_odo !== '';
      const hasEnd = item?.end_odo !== undefined && item?.end_odo !== null && item?.end_odo !== '';

      if (hasStart !== hasEnd) {
        return {
          ok: false,
          error: `Row #${i + 1}: Enter both Start ODO and End ODO, or leave both blank to enter KM directly.`,
        };
      }

      if (hasStart && hasEnd) {
        const rowStart = Number(item?.start_odo);
        const rowEnd = Number(item?.end_odo);
        if (!Number.isFinite(rowStart) || rowStart < 0 || rowStart > 9_999_999) {
          return { ok: false, error: `Row #${i + 1}: Start ODO must be a valid non-negative number.` };
        }
        if (!Number.isFinite(rowEnd) || rowEnd < 0 || rowEnd > 9_999_999) {
          return { ok: false, error: `Row #${i + 1}: End ODO must be a valid non-negative number.` };
        }
        if (rowEnd < rowStart) {
          return { ok: false, error: `Row #${i + 1}: End ODO must be greater than or equal to Start ODO.` };
        }
        const diffKm = Number((rowEnd - rowStart).toFixed(2));
        if (diffKm <= 0 || diffKm > 50_000) {
          return { ok: false, error: `Row #${i + 1}: Distance (End ODO - Start ODO) must be greater than 0.` };
        }
        const cleanStart = Number(rowStart.toFixed(2));
        const cleanEnd = Number(rowEnd.toFixed(2));
        validatedTrips.push({
          date: tripDate,
          start_odo: cleanStart,
          end_odo: cleanEnd,
          km: diffKm,
        });
        totalKm += diffKm;
        minStartOdo = minStartOdo === null ? cleanStart : Math.min(minStartOdo, cleanStart);
        maxEndOdo = maxEndOdo === null ? cleanEnd : Math.max(maxEndOdo, cleanEnd);
      } else {
        const tripKm = Number(item?.km);
        if (!Number.isFinite(tripKm) || tripKm <= 0 || tripKm > 50_000) {
          return { ok: false, error: `Row #${i + 1}: Kilometer must be greater than 0.` };
        }
        validatedTrips.push({ date: tripDate, km: Number(tripKm.toFixed(2)) });
        totalKm += tripKm;
      }
    }
    totalKm = Number(totalKm.toFixed(2));
    if (minStartOdo !== null && maxEndOdo !== null) {
      startOdo = minStartOdo;
      endOdo = maxEndOdo;
    }
  }

  if (!Number.isFinite(literAmountMmk) || literAmountMmk <= 0 || literAmountMmk > 10_000_000) {
    return { ok: false, error: '1 Liter Amount (MMK) must be greater than 0.' };
  }
  if (!Number.isFinite(totalAmountMmk) || totalAmountMmk <= 0 || totalAmountMmk > 1_000_000_000) {
    return { ok: false, error: 'Total Amount (MMK) must be greater than 0.' };
  }
  if (hasExplicitLiters && (!Number.isFinite(explicitLiters) || explicitLiters <= 0 || explicitLiters > 100_000)) {
    return { ok: false, error: 'Total Liters must be a valid number greater than 0.' };
  }
  if (!petrolShop || petrolShop.length > 120) {
    return { ok: false, error: 'Petrol Shop is required (max 120 characters).' };
  }
  if (!location || location.length > 120) {
    return { ok: false, error: 'Location is required (max 120 characters).' };
  }
  if (remark.length > 500) {
    return { ok: false, error: 'Remark cannot exceed 500 characters.' };
  }

  const totalLiters = hasExplicitLiters
    ? Number(explicitLiters.toFixed(3))
    : Number((totalAmountMmk / literAmountMmk).toFixed(3));

  return {
    ok: true,
    data: {
      vehicle_no: vehicleNo,
      slip_no: slipNo,
      fill_date: fillDate,
      start_odo: Number(startOdo.toFixed(2)),
      end_odo: Number(endOdo.toFixed(2)),
      total_km: totalKm,
      liter_amount_mmk: Number(literAmountMmk.toFixed(2)),
      total_amount_mmk: Number(totalAmountMmk.toFixed(2)),
      total_liters: totalLiters,
      petrol_shop: petrolShop,
      location,
      remark,
      entry_mode: entryMode,
      trip_logs: validatedTrips,
      trip_logs_json: JSON.stringify(validatedTrips),
    },
  };
}

export function validateUsername(username: unknown): string | null {
  if (typeof username !== 'string') return null;
  const cleaned = username.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(cleaned)) return null;
  return cleaned;
}

export function validatePasswordStrength(password: unknown): string | null {
  if (typeof password !== 'string') return null;
  if (password.length < 6 || password.length > 128) return null;
  return password;
}

export interface ValidatedVehicleProfileInput {
  vehicle_no: string;
  vehicle_category: VehicleCategory;
  vehicle_type: string;
  engine_power: string;
  standard_km_per_liter: number;
  fuel_type: string;
  remark: string;
}

export function normalizeVehicleCategory(value: unknown): VehicleCategory {
  if (value === 'Rental') return 'Rental';
  if (value === 'Staff') return 'Staff';
  return 'Office';
}

export function validateVehicleProfilePayload(
  body: Record<string, unknown>
): { ok: true; data: ValidatedVehicleProfileInput } | { ok: false; error: string } {
  const vehicleNo = typeof body.vehicle_no === 'string' ? body.vehicle_no.trim().toUpperCase() : '';
  const rawCategory = body.vehicle_category === undefined || body.vehicle_category === '' ? 'Office' : body.vehicle_category;
  if (rawCategory !== 'Office' && rawCategory !== 'Rental' && rawCategory !== 'Staff') {
    return { ok: false, error: 'Vehicle Category must be Office, Rental, or Staff.' };
  }
  const vehicleCategory: VehicleCategory = rawCategory;
  const vehicleType = typeof body.vehicle_type === 'string' ? body.vehicle_type.trim() : '';
  const enginePower = typeof body.engine_power === 'string' ? body.engine_power.trim() : '';
  const fuelType = typeof body.fuel_type === 'string' ? body.fuel_type.trim() : '';
  const remark = typeof body.remark === 'string' ? body.remark.trim() : '';
  const standardKmPerLiter = Number(body.standard_km_per_liter);

  if (!vehicleNo || vehicleNo.length > 40) {
    return { ok: false, error: 'Vehicle No is required (max 40 characters).' };
  }
  if (!vehicleType || vehicleType.length > 60) {
    return { ok: false, error: 'Vehicle Type is required (max 60 characters).' };
  }
  if (!enginePower || enginePower.length > 40) {
    return { ok: false, error: 'Engine Power is required (max 40 characters).' };
  }
  if (!Number.isFinite(standardKmPerLiter) || standardKmPerLiter <= 0 || standardKmPerLiter > 200) {
    return { ok: false, error: 'Standard km per Liter must be a valid number greater than 0 (max 200).' };
  }
  if (fuelType.length > 40) {
    return { ok: false, error: 'Fuel Type cannot exceed 40 characters.' };
  }
  if (remark.length > 300) {
    return { ok: false, error: 'Remark cannot exceed 300 characters.' };
  }

  return {
    ok: true,
    data: {
      vehicle_no: vehicleNo,
      vehicle_category: vehicleCategory,
      vehicle_type: vehicleType,
      engine_power: enginePower,
      standard_km_per_liter: Number(standardKmPerLiter.toFixed(2)),
      fuel_type: fuelType,
      remark,
    },
  };
}

