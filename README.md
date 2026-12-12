# Taxi Trip Management & Journey Tracking System

Hệ thống quản lý chuyến xe taxi và truy xuất hành trình: quản lý phương tiện / tài xế / chuyến xe, thu nhận dữ liệu GPS, giám sát trực tuyến theo thời gian thực, phát lại hành trình và báo cáo.

| Thành phần | Công nghệ |
|---|---|
| Frontend | React 19 + TypeScript + Vite, Tailwind CSS, Ant Design 6, TanStack Query, React Router, Leaflet + OpenStreetMap, Recharts, Socket.IO client |
| Backend | Node.js 22 + Express 5 + TypeScript, Prisma (client + migration) và SQL tham số hoá cho truy vấn không gian, Zod, JWT, Socket.IO, Swagger/OpenAPI, pino |
| Database | PostgreSQL 17 + PostGIS 3.5 |
| Triển khai | Docker Compose (db, backend, frontend/nginx, GPS simulator) |

Tài liệu chi tiết:

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): kiến trúc, phân quyền, state machine chuyến xe, luồng GPS, xử lý hành trình, realtime, bảo mật
- [docs/ERD.md](docs/ERD.md): sơ đồ ERD (Mermaid)
- [docs/DATABASE.md](docs/DATABASE.md): schema, index, ràng buộc, đề xuất partition, retention, backup / restore
- [docs/API.md](docs/API.md): danh sách API và quyền truy cập (Swagger đầy đủ tại `/api/docs`)
- [scripts/gps-simulator/README.md](scripts/gps-simulator/README.md): công cụ giả lập thiết bị GPS
- [TASKS.md](TASKS.md): tiến độ và trạng thái kiểm thử

---

## 1. Chạy nhanh bằng Docker

Yêu cầu: Docker 24+ với Docker Compose v2.

```bash
cp .env.example .env
# BẮT BUỘC đổi các giá trị bí mật trong .env trước khi triển khai thật:
#   POSTGRES_PASSWORD (và mật khẩu trong DATABASE_URL), JWT_ACCESS_SECRET, JWT_REFRESH_SECRET,
#   SEED_DEFAULT_PASSWORD. Tạo secret: openssl rand -base64 48

docker compose up --build -d          # db → backend (tự chạy migration) → frontend
docker compose exec backend npm run seed   # nạp dữ liệu mẫu (bỏ qua nếu DB đã có dữ liệu)
```

| Dịch vụ | Địa chỉ mặc định |
|---|---|
| Giao diện web | http://localhost:8080 |
| API (qua nginx) | http://localhost:8080/api |
| Swagger UI | http://localhost:8080/api/docs (hoặc http://localhost:4000/api/docs) |
| Health check | http://localhost:8080/health, http://localhost:4000/health/live |
| PostgreSQL | localhost:5432 |

Container `backend` tự chạy `prisma migrate deploy` mỗi khi khởi động (tắt bằng `SKIP_MIGRATIONS=true`).
Đặt `SEED_ON_START=true` trong `.env` nếu muốn backend tự seed khi DB còn trống.

Seed lại từ đầu (xoá dữ liệu nghiệp vụ, giữ schema):

```bash
docker compose exec -e SEED_RESET=true backend npm run seed
```

### Tài khoản mẫu

Mật khẩu của mọi tài khoản seed = giá trị `SEED_DEFAULT_PASSWORD` trong `.env` (không hardcode trong mã nguồn).

| Vai trò | Tài khoản |
|---|---|
| ADMIN | `admin` |
| DISPATCHER | `dispatcher01`, `dispatcher02`, `dispatcher03` |
| DRIVER | `driver01` … `driver20` (gắn với tài xế TX001 … TX020) |

Dữ liệu seed: 3 vai trò, 24 tài khoản, 20 tài xế, 20 phương tiện, 20 thiết bị GPS, 200 chuyến xe (đủ các trạng thái) và khoảng 150.000 điểm GPS trên đường phố TP.HCM (tối thiểu `SEED_MIN_GPS_POINTS`, mặc định 50.000).

### GPS Simulator

```bash
# chạy trong Docker (dùng SIM_* và SIM_ADMIN_PASSWORD trong .env)
docker compose --profile simulator up -d --build simulator
docker compose logs -f simulator
docker compose stop simulator      # dừng: hoàn tất/huỷ các chuyến simulator đang chạy

# hoặc chạy trực tiếp bằng Node 20+ (không cần cài package)
cd scripts/gps-simulator
SIM_ADMIN_PASSWORD=... node index.js --vehicles 10 --interval 5000
```

Simulator giả lập nhiều xe đồng thời gửi GPS mỗi 5 giây theo tuyến đường, có dừng đèn đỏ, dừng lâu, mất tín hiệu, dữ liệu gửi trễ / sai thứ tự, và tạo – phân công – bắt đầu – hoàn thành chuyến xe qua API thật. Xem [scripts/gps-simulator/README.md](scripts/gps-simulator/README.md).

---

## 2. Phát triển local (không Docker cho app)

Yêu cầu: Node.js 20+ (khuyến nghị 22), Docker để chạy PostgreSQL/PostGIS.

```bash
cp .env.example .env
docker compose up -d db                       # chỉ chạy PostgreSQL + PostGIS

# Backend
cd backend
cp ../.env .env                               # rồi sửa DATABASE_URL: host "db" → "localhost", NODE_ENV=development
npm ci
npx prisma migrate deploy                     # áp dụng migration
npm run seed:dev                              # seed (tsx)
npm run dev                                   # http://localhost:4000

# Frontend (terminal khác)
cd frontend
npm ci
npm run dev                                   # http://localhost:5173 (proxy /api và /socket.io → :4000)
```

### Cấu hình

Mọi cấu hình đọc từ biến môi trường (xem `.env.example`, có chú thích từng biến). Backend kiểm tra cấu hình khi khởi động bằng Zod và dừng nếu thiếu/sai (ví dụ JWT secret < 32 ký tự).
Các ngưỡng nghiệp vụ (ngưỡng dừng, mất tín hiệu, outlier, cước phí, retention…) được lưu trong bảng `system_settings` và chỉnh sửa tại trang **Cài đặt hệ thống** (ADMIN), không cần khởi động lại.

### Migration

```bash
cd backend
npx prisma migrate deploy      # áp dụng migration (production / CI)
npx prisma migrate status      # kiểm tra trạng thái
npx prisma migrate dev --name <ten>   # tạo migration mới khi đổi schema (môi trường dev)
```

Migration nằm tại `backend/prisma/migrations/` (SQL thuần, gồm PostGIS, generated column, partial unique index, CHECK constraint).

---

## 3. Kiểm thử

Integration test chạy trên **PostgreSQL thật** (database riêng `taxi_management_test`, được tạo tự động bởi `docker/db-init`); test từ chối chạy nếu tên database không kết thúc bằng `_test`.

```bash
docker compose up -d db
cd backend
npm test                    # toàn bộ (unit + integration)
npm run test:unit
npm run test:integration
npm run typecheck

cd ../frontend
npm run build               # tsc -b + vite build
```

Phạm vi kiểm thử tự động (152 test): xử lý hành trình (lọc trùng / nhiễu / outlier, điểm dừng, mất tín hiệu, RDP), hàm địa lý, tính cước và state machine; đăng nhập / refresh rotation / reuse detection; phân quyền theo vai trò và theo dữ liệu sở hữu; xung đột phân công đồng thời; thu nhận GPS (API key, trùng lặp, sai thứ tự, tương lai, toạ độ không hợp lệ, liên kết chuyến); journey API; Socket.IO realtime; sắp xếp danh sách; GPS retention.

---

## 4. Vận hành

- **Health check:** `GET /health/live` (liveness), `GET /health` (readiness: kiểm tra DB + PostGIS).
- **Log:** JSON có cấu trúc (pino) ra stdout, kèm `requestId`; token, mật khẩu, API key và cookie bị che (`redact`). `docker compose logs -f backend`.
- **GPS retention:** backend tự xoá điểm GPS cũ hơn `gps.retentionDays` (mặc định 730 ngày, `0` = tắt) mỗi ngày; chạy thủ công: `docker compose exec backend npm run gps:retention`.
- **Backup / restore:** xem [docs/DATABASE.md](docs/DATABASE.md#7-backup--restore). Nhanh:

```bash
# backup (file lưu tại ./backups trên host)
docker compose exec db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f /backups/taxi_$(date +%Y%m%d_%H%M%S).dump'
# restore
docker compose stop backend
docker compose exec db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner /backups/<file>.dump'
docker compose start backend
```

---

## 5. Cấu trúc thư mục

```
backend/                 Express API
  prisma/                schema.prisma + migrations SQL
  src/
    config/              env (Zod), logger
    middlewares/         auth (JWT / device key / RBAC), error, rate limit
    modules/<feature>/   controller · service · repository · routes · schema
    services/            journey processing, settings, realtime, audit, jobs
    sockets/             Socket.IO (xác thực JWT, room theo vai trò)
    database/            seed, retention, sinh tuyến đường
    docs/                OpenAPI registry
  tests/                 unit + integration (PostgreSQL thật)
frontend/                React SPA (+ nginx.conf cho Docker)
  src/api · features · pages · components · hooks · layouts · routes
scripts/gps-simulator/   GPS simulator (Node, không dependency)
docker/db-init/          khởi tạo PostGIS + database test
docs/                    tài liệu kiến trúc, ERD, database, API
backups/                 thư mục chứa file backup (bị git ignore)
```
