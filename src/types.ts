export type UserRole = 'admin' | 'super_user' | 'user';

export interface AuthUser {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
}

export interface AuthStatus {
  needsAdminSetup: boolean;
  hasEnvAdminPasscode: boolean;
  dbMode: 'turso' | 'local-libsql';
  isVercelWithoutTurso?: boolean;
}

export type VehicleCategory = 'Office' | 'Rental' | 'Staff';
export type EntryMode = 'odometer' | 'daily_trips';

export interface DailyTripLog {
  date: string;
  start_odo?: number | null;
  end_odo?: number | null;
  km: number;
}

export interface FuelEntry {
  id: number;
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
  has_slip: number;
  slip_filename: string | null;
  entry_mode: EntryMode;
  trip_logs: DailyTripLog[];
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

export interface VehicleSummary {
  vehicle_no: string;
  entry_count: number;
  total_km: number;
  total_liters: number;
  total_amount_mmk: number;
  avg_km_per_liter: number;
  cost_per_km_mmk: number;
  last_fill_date: string;
  last_end_odo: number;
  last_petrol_shop: string;
}

export interface MonthlyTrendPoint {
  month: string;
  total_km: number;
  total_liters: number;
  total_amount_mmk: number;
  count: number;
}

export interface DashboardData {
  kpis: {
    totalVehicles: number;
    totalEntries: number;
    totalKm: number;
    totalLiters: number;
    totalAmountMmk: number;
    avgKmPerLiter: number;
    avgCostPerKm: number;
  };
  vehicles: VehicleSummary[];
  entries: FuelEntry[];
  monthlyTrend: MonthlyTrendPoint[];
  filterOptions: {
    vehicles: string[];
    petrolShops: string[];
  };
}

export interface VehicleDetailData {
  vehicleNo: string;
  summary: VehicleSummary;
  entries: FuelEntry[];
}

export interface FuelFilters {
  vehicleNo: string;
  startDate: string;
  endDate: string;
  petrolShop: string;
  search: string;
}

export interface ManagedUser {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ActivityLog {
  id: number;
  user_id: number | null;
  username: string;
  user_role: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: string;
  ip_address: string;
  created_at: string;
}

export interface VehicleProfile {
  id: number;
  vehicle_no: string;
  vehicle_category: VehicleCategory;
  vehicle_type: string;
  engine_power: string;
  standard_km_per_liter: number;
  fuel_type: string;
  remark: string;
  created_at: string;
  updated_at: string;
}

export type AppView =
  | 'dashboard'
  | 'vehicle-detail'
  | 'entry-form'
  | 'vehicle-setup'
  | 'reports'
  | 'users'
  | 'logs';
