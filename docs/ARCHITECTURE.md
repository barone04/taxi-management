# Kiến trúc hệ thống

## 1. Tổng quan

```mermaid
flowchart LR
  subgraph Clients
    W[Web SPA<br/>Admin / Dispatcher / Driver]
    D[Thiết bị GPS<br/>X-API-Key]
    S[GPS Simulator]
  end
  subgraph Docker Compose
    N[nginx<br/>static SPA + reverse proxy]
    B[Backend API<br/>Express + Socket.IO]
    P[(PostgreSQL 17<br/>+ PostGIS 3.5)]
  end
  W -- HTTPS REST /api --> N
  W -- WebSocket /socket.io --> N
  N --> B
  D -- POST /api/gps/positions(/batch) --> B
  S -- REST (admin JWT + device key) --> B
  B -- Prisma / SQL tham số hoá<br/>connection pool --> P
```

- **Frontend** là SPA build tĩnh, được nginx phục vụ; nginx proxy `/api`, `/health`, `/socket.io` (có WebSocket upgrade) sang backend nên trình duyệt chỉ làm việc với **một origin**. Cookie refresh token vì vậy dùng `SameSite=Strict`.
- **Backend** là một tiến trình Node: REST API + Socket.IO trên cùng HTTP server, cộng các job nền (watchdog tín hiệu, retention, dọn token).
- **PostgreSQL/PostGIS** là nguồn dữ liệu duy nhất; không dùng mock, localStorage hay mảng hardcode thay cho DB.

## 2. Backend: phân lớp

```
routes  →  controller  →  service  →  repository  →  Prisma / SQL
  │           │              │
  │           │              └─ nghiệp vụ, transaction, khoá dòng, audit, realtime
  │           └─ đọc req, gọi service, trả response chuẩn
  └─ ApiRouter: xác thực → phân quyền → validate (Zod) → handler → response; đồng thời đăng ký OpenAPI
```

- Mỗi module (`src/modules/<feature>`) gồm `*.routes.ts`, `*.controller.ts`, `*.service.ts`, `*.repository.ts`, `*.schema.ts`.
- `ApiRouter` (`src/utils/api-router.ts`) là điểm khai báo duy nhất của một endpoint: vai trò được phép, schema params/query/body, mô tả. Cùng khai báo đó sinh tài liệu Swagger (`/api/docs`, `/api/docs.json`) bằng `z.toJSONSchema`, nên tài liệu luôn khớp validation thật.
- Response chuẩn:
  - thành công `{ "success": true, "data": ..., "meta": { page, pageSize, total, totalPages } }`
  - lỗi `{ "success": false, "error": { "code", "message", "details" }, "requestId" }`
  - mã lỗi: `VALIDATION_ERROR` 400, `UNAUTHORIZED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `CONFLICT` 409 (vi phạm unique / partial unique index), `INVALID_STATE` 422 (chuyển trạng thái không hợp lệ), `RATE_LIMITED` 429.
- Truy vấn không gian (ghi/đọc `GEOGRAPHY`, `ST_*`, bulk insert GPS bằng `unnest`) dùng `prisma.$queryRaw` dạng **tagged template**, nên mọi giá trị đều là tham số, không nối chuỗi SQL.

## 3. Xác thực & phân quyền

| Cơ chế | Chi tiết |
|---|---|
| Mật khẩu | bcrypt (cost 10) |
| Access token | JWT HS256, TTL `JWT_ACCESS_TTL` (15 phút); frontend chỉ giữ trong bộ nhớ (không localStorage) |
| Refresh token | chuỗi ngẫu nhiên 256-bit, DB chỉ lưu SHA-256; gửi qua cookie `httpOnly` `tms_rt` (path `/api/auth`, `SameSite=Strict`, `Secure` khi `COOKIE_SECURE=true`). **Xoay vòng** mỗi lần refresh; dùng lại token đã thu hồi ⇒ thu hồi toàn bộ phiên của user (reuse detection) |
| Thiết bị GPS | header `X-API-Key: tgps_...`; DB chỉ lưu SHA-256 + prefix để nhận diện; key chỉ hiển thị một lần khi tạo / rotate |
| Socket.IO | JWT trong `auth.token` khi handshake |

Phân quyền luôn được kiểm tra ở backend, theo hai tầng:

1. **Theo vai trò** (khai báo trong route): request không đủ vai trò nhận `403`.
2. **Theo dữ liệu sở hữu** (trong service): tài xế chỉ xem/thao tác **chuyến của mình**, **xe đang được phân công cho mình**; danh sách chuyến của tài xế luôn bị lọc theo `driver_id` của tài khoản, bất kể query gửi lên.

| Chức năng | ADMIN | DISPATCHER | DRIVER |
|---|:-:|:-:|:-:|
| Người dùng, thiết bị GPS, audit log, sửa cài đặt | ✔ | | |
| Báo cáo chi tiết + xuất CSV | ✔ | | |
| Tổng quan (dashboard) | ✔ | ✔ | |
| Tạo / sửa xe, tài xế | ✔ | | |
| Xem xe / tài xế, phân công xe–tài xế | ✔ | ✔ | |
| Tạo / sửa / phân công chuyến | ✔ | ✔ | |
| Bắt đầu / hoàn thành chuyến | ✔ | ✔ | chuyến của mình |
| Huỷ chuyến | ✔ | ✔ | chuyến của mình, khi chưa bắt đầu |
| Giám sát trực tuyến toàn đội xe | ✔ | ✔ | |
| Vị trí / hành trình của xe | ✔ | ✔ | xe của mình |
| Gửi GPS bằng JWT (ứng dụng tài xế) | | | ✔ (xe đang phân công) |

## 4. State machine chuyến xe

```mermaid
stateDiagram-v2
  [*] --> PENDING: tạo chuyến
  PENDING --> ASSIGNED: assign (xe + tài xế)
  ASSIGNED --> ASSIGNED: assign lại
  ASSIGNED --> IN_PROGRESS: start
  IN_PROGRESS --> COMPLETED: complete
  PENDING --> CANCELLED: cancel (bắt buộc lý do)
  ASSIGNED --> CANCELLED: cancel (bắt buộc lý do)
  IN_PROGRESS --> CANCELLED: cancel (bắt buộc lý do)
  COMPLETED --> [*]
  CANCELLED --> [*]
```

- Bảng chuyển trạng thái nằm ở một chỗ (`TRANSITIONS` trong `trips.service.ts`); chuyển trạng thái sai trả `422 INVALID_STATE`.
- Mọi thao tác đổi trạng thái chạy trong transaction, **khoá dòng chuyến** (`SELECT … FOR UPDATE`) rồi mới kiểm tra, và ghi `trip_status_histories` + `audit_logs`.
- **Chống phân công trùng khi đồng thời**: ngoài kiểm tra trong service, DB có partial unique index `trips(vehicle_id)` / `trips(driver_id)` `WHERE status IN ('ASSIGNED','IN_PROGRESS')`. Hai dispatcher phân công cùng một xe cùng lúc thì một request thành công, request còn lại nhận `409 CONFLICT` (đã có test đồng thời).
- Không phân công xe `MAINTENANCE`/`OFFLINE`/đã ngừng hoạt động, hay tài xế không `ACTIVE`.
- **Hoàn thành chuyến**: gắn các điểm GPS trong khoảng `[started_at, ended_at]` vào chuyến, chạy Journey Processing để lấy quãng đường từ GPS, `duration = ended_at − started_at`, cước = `fare.baseAmount + km × fare.perKm + phút × fare.perMinute` (làm tròn 1.000 đ). Trạng thái xe được trả về `AVAILABLE`.

## 5. Luồng thu nhận GPS

```mermaid
sequenceDiagram
  participant Dev as Thiết bị / Simulator
  participant API as POST /api/gps/positions/batch
  participant DB as PostgreSQL
  participant IO as Socket.IO
  Dev->>API: X-API-Key + [points]
  API->>API: xác thực key → xe; validate toạ độ, thời gian (tương lai / quá cũ); loại trùng trong batch
  API->>DB: BEGIN
  API->>DB: tìm chuyến ứng viên của xe trong khoảng thời gian batch
  API->>DB: INSERT … SELECT unnest(...) ON CONFLICT (vehicle_id, recorded_at) DO NOTHING
  API->>DB: UPSERT vehicle_last_positions WHERE recorded_at cũ < recorded_at mới
  API->>DB: cập nhật gps_devices.last_seen_at; COMMIT
  API-->>Dev: { received, accepted, duplicates, rejected[], lastPositionUpdated }
  API-)IO: vehicle:position (room ops + vehicle:<id>), chỉ khi vị trí mới nhất thay đổi
```

- **Trùng lặp**: khoá tự nhiên `(vehicle_id, recorded_at)` là unique index; gửi lại cả batch là an toàn (idempotent), kết quả trả về số điểm trùng.
- **Sai thứ tự / gửi trễ**: điểm cũ vẫn được lưu vào lịch sử nhưng **không** ghi đè vị trí hiện tại nhờ điều kiện `WHERE` trong upsert `vehicle_last_positions`; hành trình luôn sắp xếp theo `recorded_at`.
- **Liên kết chuyến**: điểm có `recorded_at` nằm trong khoảng `[started_at, ended_at ?? now]` của chuyến của xe được gán `trip_id`.
- **Từ chối**: toạ độ ngoài phạm vi hoặc (0,0) → `INVALID_COORDINATES`; thời gian vượt `gps.maxFutureSkewSeconds` → `TIMESTAMP_IN_FUTURE`; cũ hơn cửa sổ retention → `TIMESTAMP_TOO_OLD`; key bị vô hiệu / sai → `401`.
- Bảng `vehicle_last_positions` (1 dòng / xe) giúp màn hình giám sát không phải quét bảng GPS lớn.

## 6. Journey Processing Service

`src/services/journey-processing.service.ts`: hàm thuần, xác định (deterministic), có unit test. Dữ liệu GPS gốc **không bao giờ bị sửa**; cờ được tính khi đọc.

1. Sắp xếp theo `recorded_at`.
2. Gắn cờ từng điểm: `DUPLICATE` (trùng thời điểm `recorded_at` với điểm trước), `INVALID` (toạ độ sai), `LOW_ACCURACY` (`accuracy > journey.maxAccuracyMeters`), `OUTLIER` (vận tốc suy ra từ điểm hợp lệ trước > `journey.maxSpeedKmh`). Nếu 3 điểm liên tiếp đều "outlier" thì coi như xe thực sự đã ở vị trí mới và **neo lại** (tránh loại bỏ cả đoạn sau một bước nhảy thật).
3. Quãng đường: tổng Haversine giữa các điểm hợp lệ liên tiếp; đoạn qua khoảng mất tín hiệu được tính là **ước lượng** (đường thẳng), báo riêng (`estimatedDistanceMeters`) và cộng vào tổng quãng đường.
4. **Điểm dừng**: chuỗi điểm có vận tốc ≤ `journey.stopSpeedKmh` kéo dài ≥ `journey.stopMinSeconds` (vị trí, bắt đầu, kết thúc, thời lượng).
5. **Mất tín hiệu**: khoảng cách thời gian giữa 2 điểm hợp lệ > `journey.signalGapSeconds`.
6. Thống kê: tổng thời gian, thời gian di chuyển / dừng / mất tín hiệu, tốc độ trung bình (khi di chuyển và toàn chuyến), tốc độ tối đa, số điểm.
7. Đầu ra: danh sách điểm (có cờ), `GeoJSON` (LineString các đoạn + Point điểm dừng), đoạn mất tín hiệu; với hành trình dài, polyline được giản lược bằng **Ramer–Douglas–Peucker** và giới hạn `maxPoints` (chỉ ảnh hưởng hiển thị, thống kê luôn tính trên toàn bộ điểm).

Các ngưỡng lấy từ `system_settings` (cache 10 giây), sửa tại trang Cài đặt:

| Khoá | Mặc định | Ý nghĩa |
|---|---|---|
| `journey.stopSpeedKmh` | 3 | vận tốc coi như đứng yên |
| `journey.stopMinSeconds` | 120 | thời gian tối thiểu để thành một điểm dừng |
| `journey.signalGapSeconds` | 60 | khoảng trống để coi là mất tín hiệu trong hành trình |
| `journey.maxAccuracyMeters` | 100 | điểm có sai số lớn hơn bị loại |
| `journey.maxSpeedKmh` | 160 | vận tốc suy ra lớn hơn ⇒ outlier |
| `tracking.signalLostSeconds` | 120 | giám sát: xe không gửi GPS quá ngưỡng ⇒ "mất tín hiệu" |
| `gps.retentionDays` | 730 | thời gian lưu điểm GPS (0 = không xoá) |
| `gps.maxFutureSkewSeconds` | 300 | độ lệch đồng hồ cho phép về tương lai |
| `fare.baseAmount` / `fare.perKm` / `fare.perMinute` | 12.000 / 15.000 / 500 | công thức cước (VND) |

## 7. Realtime (Socket.IO)

| Room | Thành viên |
|---|---|
| `ops` | ADMIN, DISPATCHER |
| `vehicle:<id>` | tài xế đang được phân công xe đó |
| `user:<id>` | từng người dùng |

| Sự kiện | Khi nào |
|---|---|
| `vehicle:position` | vị trí mới nhất của xe thay đổi |
| `vehicle:status` | trạng thái xe đổi (bắt đầu / kết thúc chuyến, bảo trì…) |
| `vehicle:signal` | watchdog (15 giây/lần) phát hiện xe chuyển ONLINE ↔ LOST theo `tracking.signalLostSeconds` |
| `trip:updated` | chuyến được tạo / phân công / bắt đầu / hoàn thành / huỷ |

Frontend cập nhật cache TanStack Query trực tiếp từ sự kiện (không reload trang); khi mất kết nối socket sẽ tự kết nối lại và tải lại các truy vấn đang hiển thị.

## 8. Phát lại hành trình (frontend)

- Đồng hồ ảo chạy theo **thời gian GPS thực** (`recorded_at`), tốc độ 1x / 2x / 5x / 10x; vị trí xe được nội suy tuyến tính giữa hai điểm, hướng xe theo `heading`/bearing.
- Qua đoạn mất tín hiệu: xe không nội suy qua khoảng trống, timeline và biểu đồ tốc độ tô đỏ vùng mất tín hiệu.
- Tua bằng thanh trượt hoặc bấm vào biểu đồ tốc độ; hiển thị thời gian thực, toạ độ, vận tốc, hướng tại vị trí hiện tại; điểm dừng / điểm đón / điểm trả trên bản đồ.

## 9. Bảo mật & vận hành

- `helmet`, CORS whitelist (`CORS_ORIGINS`), giới hạn body JSON, `trust proxy` sau nginx.
- Rate limit: chung (`RATE_LIMIT_MAX`/phút/IP), đăng nhập (`AUTH_RATE_LIMIT_MAX`), GPS theo thiết bị (`GPS_RATE_LIMIT_MAX`).
- Validation mọi input bằng Zod (kể cả query, params); lỗi trả 400 kèm chi tiết từng trường.
- Không hardcode secret: tất cả lấy từ biến môi trường; JWT secret bắt buộc ≥ 32 ký tự; mật khẩu seed lấy từ `SEED_DEFAULT_PASSWORD`.
- Log có cấu trúc (pino + pino-http, `requestId`), che `authorization`, `cookie`, `x-api-key`, `set-cookie`, `password`, token.
- Audit log cho thao tác ghi quan trọng (tạo/sửa/xoá, phân công, đổi trạng thái chuyến, đổi cài đặt, rotate key, đăng nhập).
- Xuất CSV có BOM UTF-8 và chống CSV/formula injection.
- Connection pool Prisma (`connection_limit`, `pool_timeout` trong `DATABASE_URL`); graceful shutdown (đóng HTTP, Socket.IO, job, pool).
- Health check `/health/live` và `/health` (kiểm tra DB + phiên bản PostGIS), dùng cho Docker healthcheck.
- Job nền: watchdog tín hiệu (15 s), GPS retention (hằng ngày, xoá theo lô 10.000 dòng, giữ điểm đang là vị trí cuối của xe), dọn refresh token hết hạn.
