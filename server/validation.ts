export interface ValidatedSlip {
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  filename: string;
  base64: string;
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

  const startOdo = Number(body.start_odo);
  const endOdo = Number(body.end_odo);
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
  if (!Number.isFinite(startOdo) || startOdo < 0 || startOdo > 9_999_999) {
    return { ok: false, error: 'Start ODO Meter must be a valid non-negative number.' };
  }
  if (!Number.isFinite(endOdo) || endOdo < 0 || endOdo > 9_999_999) {
    return { ok: false, error: 'End ODO Meter must be a valid non-negative number.' };
  }
  if (endOdo < startOdo) {
    return { ok: false, error: 'End ODO Meter must be greater than or equal to Start ODO Meter.' };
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

  const totalKm = Number((endOdo - startOdo).toFixed(2));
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
  vehicle_type: string;
  engine_power: string;
  standard_km_per_liter: number;
  fuel_type: string;
  remark: string;
}

export function validateVehicleProfilePayload(
  body: Record<string, unknown>
): { ok: true; data: ValidatedVehicleProfileInput } | { ok: false; error: string } {
  const vehicleNo = typeof body.vehicle_no === 'string' ? body.vehicle_no.trim().toUpperCase() : '';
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
      vehicle_type: vehicleType,
      engine_power: enginePower,
      standard_km_per_liter: Number(standardKmPerLiter.toFixed(2)),
      fuel_type: fuelType,
      remark,
    },
  };
}

