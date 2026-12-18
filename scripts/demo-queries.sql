-- ============================================================
-- Truy vấn SQL demo - Taxi Trip Management
-- Chạy toàn bộ:  docker compose exec -T db psql -U taxi -d taxi_management < scripts/demo-queries.sql
-- Hoặc mở psql:  docker compose exec db psql -U taxi -d taxi_management   rồi copy từng câu
--
-- CƠ SỞ DỮ LIỆU: PostgreSQL 17 + PostGIS, 13 bảng nghiệp vụ
-- (không tính _prisma_migrations và spatial_ref_sys là bảng hệ thống).
--
--   Danh mục    : roles, users, drivers, vehicles, gps_devices
--   Nghiệp vụ   : trips, trip_status_histories, vehicle_assignments
--   GPS         : gps_positions (toàn bộ điểm GPS), vehicle_last_positions (vị trí mới nhất mỗi xe)
--   Hệ thống    : refresh_tokens, audit_logs, system_settings
--
-- LIÊN KẾT CHÍNH (khóa ngoại -> khóa chính):
--   users.role_id            -> roles.id         mỗi tài khoản có 1 vai trò
--   drivers.user_id          -> users.id         tài xế gắn với 1 tài khoản đăng nhập
--   gps_devices.vehicle_id   -> vehicles.id      thiết bị GPS lắp trên xe
--   trips.vehicle_id         -> vehicles.id      chuyến do xe nào chạy
--   trips.driver_id          -> drivers.id       chuyến do tài xế nào chạy
--   trips.created_by         -> users.id         ai tạo chuyến
--   trip_status_histories.trip_id -> trips.id    lịch sử đổi trạng thái của chuyến
--   gps_positions.vehicle_id / device_id / trip_id -> vehicles / gps_devices / trips
--   vehicle_last_positions.vehicle_id -> vehicles.id  (1 dòng / xe)
--   vehicle_assignments.vehicle_id / driver_id -> vehicles / drivers  (phân công xe cho tài xế)
--
--   Sơ đồ rút gọn:  roles -< users -< drivers -< trips >- vehicles -< gps_devices
--                                              trips -< gps_positions, trip_status_histories
-- ============================================================

-- 1. Số chuyến theo trạng thái
-- Chỉ dùng bảng trips, không nối bảng.
SELECT status AS trang_thai, count(*) AS so_chuyen
FROM trips
GROUP BY status
ORDER BY so_chuyen DESC;

-- 2. Top 10 tài xế theo doanh thu (chuyến đã hoàn thành)
-- Nối trips với drivers qua trips.driver_id = drivers.id.
SELECT d.driver_code, d.full_name,
       count(*)                                   AS so_chuyen,
       round(sum(t.distance_meters)::numeric / 1000, 1) AS tong_km,
       sum(t.fare_amount)                         AS doanh_thu
FROM trips t
JOIN drivers d ON d.id = t.driver_id
WHERE t.status = 'COMPLETED'
GROUP BY d.id
ORDER BY doanh_thu DESC
LIMIT 10;

-- 3. Doanh thu theo ngày (giờ Việt Nam)
-- Chỉ dùng bảng trips. Thời gian lưu UTC, đổi sang giờ VN bằng AT TIME ZONE.
SELECT (t.ended_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS ngay,
       count(*)           AS so_chuyen,
       sum(t.fare_amount) AS doanh_thu,
       round(avg(t.duration_seconds) / 60.0, 1) AS thoi_gian_tb_phut
FROM trips t
WHERE t.status = 'COMPLETED'
GROUP BY 1
ORDER BY 1 DESC;

-- 4. Vị trí hiện tại của từng xe và chuyến đang chạy (nếu có)
-- vehicle_last_positions nối vehicles qua vehicle_id = vehicles.id;
-- LEFT JOIN trips qua vehicle_last_positions.trip_id = trips.id (xe rảnh thì trip_id rỗng).
SELECT v.vehicle_code, v.license_plate,
       round(ST_Y(p.location::geometry)::numeric, 6) AS lat,
       round(ST_X(p.location::geometry)::numeric, 6) AS lng,
       p.speed_kmh,
       p.recorded_at AT TIME ZONE 'Asia/Ho_Chi_Minh' AS luc,
       t.trip_code, t.status
FROM vehicle_last_positions p
JOIN vehicles v   ON v.id = p.vehicle_id
LEFT JOIN trips t ON t.id = p.trip_id
ORDER BY p.recorded_at DESC;

-- 5. (PostGIS) Xe đang trong bán kính 3 km quanh chợ Bến Thành, gần nhất trước
-- vehicle_last_positions nối vehicles qua vehicle_id = vehicles.id; lọc theo cột location (geography).
SELECT v.vehicle_code, v.license_plate,
       round(ST_Distance(p.location, ST_MakePoint(106.6981, 10.7725)::geography)) AS cach_m
FROM vehicle_last_positions p
JOIN vehicles v ON v.id = p.vehicle_id
WHERE ST_DWithin(p.location, ST_MakePoint(106.6981, 10.7725)::geography, 3000)
ORDER BY cach_m;

-- 6. (PostGIS) Phát lại hành trình: quãng đường tính lại từ điểm GPS so với số liệu lưu của chuyến
-- trips nối gps_positions qua gps_positions.trip_id = trips.id; nối các điểm theo thời gian thành đường đi.
SELECT t.trip_code,
       count(g.id)                                  AS so_diem_gps,
       round(t.distance_meters)                     AS quang_duong_luu_m,
       round(ST_Length(ST_MakeLine(g.location::geometry ORDER BY g.recorded_at)::geography)) AS quang_duong_gps_m,
       round(max(g.speed_kmh)::numeric, 1)          AS toc_do_max
FROM trips t
JOIN gps_positions g ON g.trip_id = t.id
WHERE t.status = 'COMPLETED'
GROUP BY t.id
ORDER BY t.ended_at DESC
LIMIT 10;

-- 7. Lịch sử trạng thái của chuyến hoàn thành gần nhất
-- trip_status_histories nối trips qua trip_id = trips.id;
-- LEFT JOIN users qua trip_status_histories.changed_by = users.id (ai đổi trạng thái).
SELECT t.trip_code, h.previous_status, h.new_status,
       h.changed_at AT TIME ZONE 'Asia/Ho_Chi_Minh' AS luc,
       u.username AS nguoi_doi, h.reason
FROM trip_status_histories h
JOIN trips t      ON t.id = h.trip_id
LEFT JOIN users u ON u.id = h.changed_by
WHERE t.id = (SELECT id FROM trips WHERE status = 'COMPLETED' ORDER BY ended_at DESC LIMIT 1)
ORDER BY h.changed_at;

-- 8. Xe vượt tốc độ (> 50 km/h): số lần và tốc độ cao nhất
-- gps_positions nối vehicles qua gps_positions.vehicle_id = vehicles.id.
SELECT v.vehicle_code, v.license_plate,
       count(*)                          AS so_lan_vuot,
       round(max(g.speed_kmh)::numeric, 1) AS toc_do_max
FROM gps_positions g
JOIN vehicles v ON v.id = g.vehicle_id
WHERE g.speed_kmh > 50
GROUP BY v.id
ORDER BY so_lan_vuot DESC;

-- 9. Thiết bị GPS mất tín hiệu (không gửi dữ liệu > 5 phút)
-- gps_devices LEFT JOIN vehicles qua gps_devices.vehicle_id = vehicles.id.
SELECT d.device_code, v.license_plate, d.status,
       d.last_seen_at AT TIME ZONE 'Asia/Ho_Chi_Minh' AS lan_cuoi,
       now() - d.last_seen_at AS da_mat
FROM gps_devices d
LEFT JOIN vehicles v ON v.id = d.vehicle_id
WHERE d.last_seen_at IS NULL OR d.last_seen_at < now() - interval '5 minutes'
ORDER BY d.last_seen_at NULLS FIRST;

-- 10. Hiệu năng: truy vấn hành trình 1 xe trong 1 giờ có dùng index không
-- Chỉ dùng gps_positions (lọc theo vehicle_id + recorded_at, có index trên 2 cột này).
EXPLAIN (ANALYZE, BUFFERS)
SELECT recorded_at, speed_kmh, location
FROM gps_positions
WHERE vehicle_id = (SELECT vehicle_id FROM vehicle_last_positions ORDER BY recorded_at DESC LIMIT 1)
  AND recorded_at >= now() - interval '1 hour'
ORDER BY recorded_at;
