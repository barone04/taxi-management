# TASKS – Taxi Trip Management & Journey Tracking System

Trạng thái: `[x]` xong & đã kiểm thử · `[~]` đang làm · `[ ]` chưa làm

## 1. Phân tích & thiết kế
- [x] Phân tích nghiệp vụ, RBAC, state machine chuyến xe (docs/ARCHITECTURE.md)
- [x] Thiết kế ERD (docs/ERD.md – Mermaid) và schema PostgreSQL/PostGIS
- [x] Khởi tạo monorepo, `.env.example`, `docker-compose.yml`

## 2. Database
- [x] Migration SQL: enum, PK/FK/UNIQUE/CHECK, GEOGRAPHY(Point,4326), generated columns
- [x] Index: (vehicle_id, recorded_at) unique, (trip_id, recorded_at), GiST location, recorded_at
- [x] Partial unique index: 1 chuyến ASSIGNED/IN_PROGRESS / xe & / tài xế; 1 phân công mở / xe & / tài xế
- [x] Bảng `vehicle_last_positions`, `system_settings`, `audit_logs`, `refresh_tokens`
- [x] Seed: 3 vai trò, 24 tài khoản, 20 tài xế, 20 xe, 20 thiết bị, 200 chuyến, ~150k điểm GPS (TP.HCM)
- [x] Đề xuất partition bảng GPS (docs/DATABASE.md)

## 3. Backend
- [x] Auth: login / refresh (rotation + reuse detection) / logout / me / change-password
- [x] RBAC kiểm tra tại backend cho mọi route (ApiRouter: auth → role → zod → handler → response)
- [x] Users, Vehicles, Drivers, Vehicle assignments (lịch sử phân công)
- [x] Trips: create / patch / assign / start / complete / cancel / route / statistics / status-history
- [x] GPS ingestion: đơn lẻ + batch, API key thiết bị (SHA-256), JWT tài xế, trùng lặp, sai thứ tự, liên kết chuyến
- [x] Journey Processing Service (lọc trùng/nhiễu/outlier, Haversine, điểm dừng, mất tín hiệu, GeoJSON, RDP)
- [x] Tracking (live + 1 xe + trail), Socket.IO có xác thực, watchdog mất tín hiệu
- [x] Reports + CSV export, Settings (ngưỡng cấu hình), Audit logs, GPS devices (rotate key)
- [x] Swagger `/api/docs`, health `/health`, structured logging (pino), rate limit, helmet, CORS
- [x] Kiểm thử thủ công E2E vòng đời chuyến + GPS (smoke test)

## 4. Kiểm thử tự động
- [ ] Unit test: journey processing, geo, fare, state machine
- [ ] Integration test (PostgreSQL thật): auth, RBAC, trips, xung đột, GPS, journey, realtime

## 5. Frontend
- [ ] Khung: Vite + React + TS + Tailwind + AntD + TanStack Query + Router
- [ ] Đăng nhập, layout, sidebar theo vai trò
- [ ] Tổng quan, Giám sát trực tuyến, Chuyến xe, Truy xuất hành trình + Playback
- [ ] Phương tiện, Tài xế, Thiết bị GPS, Báo cáo, Người dùng, Cài đặt

## 6. GPS Simulator
- [ ] Nhiều xe đồng thời, 5s/lần, dừng, mất tín hiệu, dữ liệu trễ, tạo chuyến qua API

## 7. Triển khai & tài liệu
- [ ] Dockerfile backend/frontend, compose chạy `docker compose up --build -d`
- [ ] README, ARCHITECTURE, ERD, DATABASE (partition, backup/restore), API
