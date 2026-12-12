-- ============================================================================
-- Taxi Trip Management & Journey Tracking System - initial schema
-- All timestamps are TIMESTAMPTZ and stored in UTC.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------- enums
CREATE TYPE vehicle_status AS ENUM ('AVAILABLE', 'ON_TRIP', 'MAINTENANCE', 'OFFLINE');
CREATE TYPE driver_status  AS ENUM ('ACTIVE', 'ON_LEAVE', 'INACTIVE');
CREATE TYPE trip_status    AS ENUM ('PENDING', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');
CREATE TYPE device_status  AS ENUM ('ACTIVE', 'INACTIVE');
CREATE TYPE gps_source     AS ENUM ('DEVICE', 'DRIVER_APP');

-- ---------------------------------------------------------------- roles
CREATE TABLE roles (
  id          SMALLSERIAL PRIMARY KEY,
  name        VARCHAR(32) NOT NULL UNIQUE,
  description TEXT,
  CONSTRAINT roles_name_chk CHECK (name IN ('ADMIN', 'DISPATCHER', 'DRIVER'))
);

-- ---------------------------------------------------------------- users
CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username      VARCHAR(50)  NOT NULL,
  email         VARCHAR(255) NOT NULL,
  full_name     VARCHAR(120) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role_id       SMALLINT     NOT NULL REFERENCES roles(id),
  is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ(3),
  created_at    TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT users_username_key UNIQUE (username),
  CONSTRAINT users_email_key UNIQUE (email),
  CONSTRAINT users_username_chk CHECK (username ~ '^[a-zA-Z0-9_.-]{3,50}$')
);
CREATE INDEX users_role_id_idx ON users(role_id);

CREATE TABLE refresh_tokens (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL,
  expires_at TIMESTAMPTZ(3) NOT NULL,
  revoked_at TIMESTAMPTZ(3),
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  user_agent VARCHAR(255),
  CONSTRAINT refresh_tokens_token_hash_key UNIQUE (token_hash)
);
CREATE INDEX refresh_tokens_user_id_idx ON refresh_tokens(user_id);

-- ---------------------------------------------------------------- drivers
CREATE TABLE drivers (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID REFERENCES users(id) ON DELETE SET NULL,
  driver_code         VARCHAR(20)  NOT NULL,
  full_name           VARCHAR(120) NOT NULL,
  phone               VARCHAR(20)  NOT NULL,
  email               VARCHAR(255),
  license_number      VARCHAR(30)  NOT NULL,
  license_expiry_date DATE         NOT NULL,
  status              driver_status NOT NULL DEFAULT 'ACTIVE',
  created_at          TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT drivers_user_id_key UNIQUE (user_id),
  CONSTRAINT drivers_driver_code_key UNIQUE (driver_code),
  CONSTRAINT drivers_phone_key UNIQUE (phone),
  CONSTRAINT drivers_license_number_key UNIQUE (license_number),
  CONSTRAINT drivers_phone_chk CHECK (phone ~ '^\+?[0-9]{9,15}$')
);
CREATE INDEX drivers_status_idx ON drivers(status);
CREATE INDEX drivers_full_name_idx ON drivers(full_name);

-- ---------------------------------------------------------------- vehicles
CREATE TABLE vehicles (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_code     VARCHAR(20) NOT NULL,
  license_plate    VARCHAR(20) NOT NULL,
  brand            VARCHAR(50) NOT NULL,
  model            VARCHAR(50) NOT NULL,
  seat_capacity    SMALLINT    NOT NULL,
  manufacture_year SMALLINT    NOT NULL,
  color            VARCHAR(30),
  status           vehicle_status NOT NULL DEFAULT 'AVAILABLE',
  deactivated_at   TIMESTAMPTZ(3),
  created_at       TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT vehicles_vehicle_code_key UNIQUE (vehicle_code),
  CONSTRAINT vehicles_license_plate_key UNIQUE (license_plate),
  CONSTRAINT vehicles_seat_capacity_chk CHECK (seat_capacity BETWEEN 2 AND 50),
  CONSTRAINT vehicles_manufacture_year_chk CHECK (manufacture_year BETWEEN 1990 AND 2100)
);
CREATE INDEX vehicles_status_idx ON vehicles(status);

-- ---------------------------------------------------------------- vehicle assignments
CREATE TABLE vehicle_assignments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id    UUID NOT NULL REFERENCES vehicles(id),
  driver_id     UUID NOT NULL REFERENCES drivers(id),
  assigned_at   TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  unassigned_at TIMESTAMPTZ(3),
  assigned_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  note          VARCHAR(255),
  CONSTRAINT vehicle_assignments_period_chk CHECK (unassigned_at IS NULL OR unassigned_at >= assigned_at)
);
CREATE INDEX vehicle_assignments_vehicle_id_assigned_at_idx ON vehicle_assignments(vehicle_id, assigned_at);
CREATE INDEX vehicle_assignments_driver_id_assigned_at_idx ON vehicle_assignments(driver_id, assigned_at);
-- A vehicle has at most one current driver, a driver at most one current vehicle
CREATE UNIQUE INDEX vehicle_assignments_current_vehicle_uq ON vehicle_assignments(vehicle_id) WHERE unassigned_at IS NULL;
CREATE UNIQUE INDEX vehicle_assignments_current_driver_uq  ON vehicle_assignments(driver_id)  WHERE unassigned_at IS NULL;

-- ---------------------------------------------------------------- gps devices
CREATE TABLE gps_devices (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id     UUID REFERENCES vehicles(id) ON DELETE SET NULL,
  device_code    VARCHAR(30) NOT NULL,
  imei           VARCHAR(20) NOT NULL,
  api_key_hash   CHAR(64),
  api_key_prefix VARCHAR(16),
  status         device_status NOT NULL DEFAULT 'ACTIVE',
  last_seen_at   TIMESTAMPTZ(3),
  created_at     TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT gps_devices_vehicle_id_key UNIQUE (vehicle_id),
  CONSTRAINT gps_devices_device_code_key UNIQUE (device_code),
  CONSTRAINT gps_devices_imei_key UNIQUE (imei),
  CONSTRAINT gps_devices_api_key_hash_key UNIQUE (api_key_hash),
  CONSTRAINT gps_devices_imei_chk CHECK (imei ~ '^[0-9]{14,17}$')
);

-- ---------------------------------------------------------------- trips
CREATE SEQUENCE trip_code_seq START 1;

CREATE TABLE trips (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_code        VARCHAR(24)  NOT NULL,
  vehicle_id       UUID REFERENCES vehicles(id),
  driver_id        UUID REFERENCES drivers(id),
  customer_name    VARCHAR(120),
  customer_phone   VARCHAR(20),
  pickup_address   VARCHAR(255) NOT NULL,
  dropoff_address  VARCHAR(255) NOT NULL,
  pickup_location  GEOGRAPHY(Point, 4326),
  dropoff_location GEOGRAPHY(Point, 4326),
  pickup_lat       DOUBLE PRECISION GENERATED ALWAYS AS (ST_Y(pickup_location::geometry)) STORED,
  pickup_lng       DOUBLE PRECISION GENERATED ALWAYS AS (ST_X(pickup_location::geometry)) STORED,
  dropoff_lat      DOUBLE PRECISION GENERATED ALWAYS AS (ST_Y(dropoff_location::geometry)) STORED,
  dropoff_lng      DOUBLE PRECISION GENERATED ALWAYS AS (ST_X(dropoff_location::geometry)) STORED,
  requested_at     TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  assigned_at      TIMESTAMPTZ(3),
  started_at       TIMESTAMPTZ(3),
  ended_at         TIMESTAMPTZ(3),
  cancelled_at     TIMESTAMPTZ(3),
  cancel_reason    VARCHAR(255),
  distance_meters  DOUBLE PRECISION,
  duration_seconds INTEGER,
  fare_amount      NUMERIC(12, 2),
  status           trip_status NOT NULL DEFAULT 'PENDING',
  notes            TEXT,
  created_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT trips_trip_code_key UNIQUE (trip_code),
  CONSTRAINT trips_distance_chk CHECK (distance_meters IS NULL OR distance_meters >= 0),
  CONSTRAINT trips_duration_chk CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  CONSTRAINT trips_fare_chk CHECK (fare_amount IS NULL OR fare_amount >= 0),
  CONSTRAINT trips_period_chk CHECK (ended_at IS NULL OR (started_at IS NOT NULL AND ended_at >= started_at)),
  CONSTRAINT trips_assignment_chk CHECK (
    status IN ('PENDING', 'CANCELLED') OR (vehicle_id IS NOT NULL AND driver_id IS NOT NULL)
  ),
  CONSTRAINT trips_started_chk CHECK (status NOT IN ('IN_PROGRESS', 'COMPLETED') OR started_at IS NOT NULL),
  CONSTRAINT trips_completed_chk CHECK (status <> 'COMPLETED' OR ended_at IS NOT NULL),
  CONSTRAINT trips_cancel_reason_chk CHECK (status <> 'CANCELLED' OR (cancel_reason IS NOT NULL AND length(trim(cancel_reason)) > 0))
);
CREATE INDEX trips_vehicle_id_started_at_idx ON trips(vehicle_id, started_at);
CREATE INDEX trips_driver_id_started_at_idx ON trips(driver_id, started_at);
CREATE INDEX trips_status_idx ON trips(status);
CREATE INDEX trips_requested_at_idx ON trips(requested_at);
CREATE INDEX trips_pickup_location_gix ON trips USING GIST (pickup_location);
-- Business rule enforced by the database: a vehicle / a driver can have at
-- most ONE active (assigned or in-progress) trip at any time.
CREATE UNIQUE INDEX trips_one_active_per_vehicle_uq ON trips(vehicle_id) WHERE status IN ('ASSIGNED', 'IN_PROGRESS');
CREATE UNIQUE INDEX trips_one_active_per_driver_uq  ON trips(driver_id)  WHERE status IN ('ASSIGNED', 'IN_PROGRESS');

-- ---------------------------------------------------------------- gps positions
CREATE TABLE gps_positions (
  id          BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  device_id   UUID REFERENCES gps_devices(id) ON DELETE SET NULL,
  vehicle_id  UUID NOT NULL REFERENCES vehicles(id),
  trip_id     UUID REFERENCES trips(id) ON DELETE SET NULL,
  location    GEOGRAPHY(Point, 4326) NOT NULL,
  speed_kmh   REAL,
  heading     REAL,
  altitude    REAL,
  accuracy    REAL,
  source      gps_source NOT NULL DEFAULT 'DEVICE',
  recorded_at TIMESTAMPTZ(3) NOT NULL,
  received_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT gps_positions_speed_chk CHECK (speed_kmh IS NULL OR (speed_kmh >= 0 AND speed_kmh <= 400)),
  CONSTRAINT gps_positions_heading_chk CHECK (heading IS NULL OR (heading >= 0 AND heading < 360)),
  CONSTRAINT gps_positions_accuracy_chk CHECK (accuracy IS NULL OR accuracy >= 0)
);
-- Deduplication key + the (vehicle_id, recorded_at) composite index
CREATE UNIQUE INDEX gps_positions_vehicle_recorded_uq ON gps_positions(vehicle_id, recorded_at);
CREATE INDEX gps_positions_trip_id_recorded_at_idx ON gps_positions(trip_id, recorded_at) WHERE trip_id IS NOT NULL;
CREATE INDEX gps_positions_recorded_at_idx ON gps_positions(recorded_at);
CREATE INDEX gps_positions_device_id_idx ON gps_positions(device_id);
CREATE INDEX gps_positions_location_gix ON gps_positions USING GIST (location);

-- ---------------------------------------------------------------- latest position per vehicle
CREATE TABLE vehicle_last_positions (
  vehicle_id      UUID PRIMARY KEY REFERENCES vehicles(id) ON DELETE CASCADE,
  gps_position_id BIGINT NOT NULL,
  device_id       UUID,
  trip_id         UUID,
  location        GEOGRAPHY(Point, 4326) NOT NULL,
  speed_kmh       REAL,
  heading         REAL,
  accuracy        REAL,
  recorded_at     TIMESTAMPTZ(3) NOT NULL,
  received_at     TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX vehicle_last_positions_location_gix ON vehicle_last_positions USING GIST (location);

-- ---------------------------------------------------------------- trip status history
CREATE TABLE trip_status_histories (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id         UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  previous_status trip_status,
  new_status      trip_status NOT NULL,
  changed_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_at      TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  reason          VARCHAR(255)
);
CREATE INDEX trip_status_histories_trip_id_changed_at_idx ON trip_status_histories(trip_id, changed_at);

-- ---------------------------------------------------------------- audit logs
CREATE TABLE audit_logs (
  id          BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  action      VARCHAR(50) NOT NULL,
  entity_type VARCHAR(50) NOT NULL,
  entity_id   VARCHAR(64),
  old_value   JSONB,
  new_value   JSONB,
  ip_address  VARCHAR(64),
  created_at  TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_entity_type_entity_id_idx ON audit_logs(entity_type, entity_id);
CREATE INDEX audit_logs_user_id_created_at_idx ON audit_logs(user_id, created_at);
CREATE INDEX audit_logs_created_at_idx ON audit_logs(created_at);

-- ---------------------------------------------------------------- system settings
CREATE TABLE system_settings (
  key         VARCHAR(64) PRIMARY KEY,
  value       JSONB NOT NULL,
  description VARCHAR(255),
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- reference data
INSERT INTO roles (name, description) VALUES
  ('ADMIN', 'Quản trị hệ thống'),
  ('DISPATCHER', 'Nhân viên điều hành'),
  ('DRIVER', 'Tài xế');

INSERT INTO system_settings (key, value, description) VALUES
  ('journey.stopSpeedKmh',        '3',      'Tốc độ (km/h) dưới ngưỡng này được xem là đứng yên'),
  ('journey.stopMinSeconds',      '120',    'Thời gian đứng yên tối thiểu (giây) để ghi nhận một điểm dừng'),
  ('journey.signalGapSeconds',    '60',     'Khoảng cách thời gian (giây) giữa 2 điểm GPS được xem là mất tín hiệu'),
  ('journey.maxAccuracyMeters',   '100',    'Điểm GPS có sai số lớn hơn ngưỡng này (m) bị loại khi tính toán'),
  ('journey.maxSpeedKmh',         '160',    'Tốc độ suy ra vượt ngưỡng này (km/h) được xem là điểm bất thường'),
  ('tracking.signalLostSeconds',  '120',    'Cảnh báo mất tín hiệu khi không nhận GPS quá số giây này'),
  ('gps.retentionDays',           '730',    'Số ngày lưu trữ dữ liệu GPS lịch sử (0 = không giới hạn)'),
  ('gps.maxFutureSkewSeconds',    '300',    'Từ chối điểm GPS có thời gian vượt quá thời điểm hiện tại quá số giây này'),
  ('fare.baseAmount',             '12000',  'Giá mở cửa (VND)'),
  ('fare.perKm',                  '15000',  'Đơn giá theo km (VND)'),
  ('fare.perMinute',              '500',    'Đơn giá theo phút (VND)');
