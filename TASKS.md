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
- [x] Unit test: journey processing, geo, fare, state machine
- [x] Integration test (PostgreSQL thật): auth, RBAC, trips, xung đột (kể cả phân công đồng thời), GPS, journey, realtime, sắp xếp danh sách, GPS retention — 154 test pass

## 5. Frontend
- [x] Khung: Vite + React + TS + Tailwind + AntD + TanStack Query + Router
- [x] Đăng nhập, layout, sidebar theo vai trò
- [x] Tổng quan, Giám sát trực tuyến, Chuyến xe, Truy xuất hành trình + Playback (1x/2x/5x/10x)
- [x] Phương tiện, Tài xế, Thiết bị GPS, Báo cáo, Người dùng, Cài đặt
- [x] Kiểm tra runtime bằng headless Chrome cho ADMIN / DISPATCHER / DRIVER (không lỗi JS)
- [~] Tự tải lại dữ liệu khi socket kết nối lại (đã code + typecheck, chưa kiểm thử runtime)

## 6. GPS Simulator
- [x] Nhiều xe đồng thời, 5s/lần, dừng, mất tín hiệu, dữ liệu trễ, tạo chuyến qua API (đã chạy thật, cả trong Docker)

## 7. Triển khai & tài liệu
- [x] Dockerfile backend/frontend (nginx), `docker compose up --build -d` từ volume trống: migration + seed + UI + WebSocket OK
- [x] Backup / restore bằng pg_dump / pg_restore (đã thử restore, số dòng khớp)
- [x] README, docs/ARCHITECTURE.md
- [ ] docs/ERD.md, docs/DATABASE.md, docs/API.md
