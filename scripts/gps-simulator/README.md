# Taxi GPS Simulator

Mô phỏng nhiều xe taxi chạy trong TP. Hồ Chí Minh và gửi dữ liệu GPS **thật** vào backend qua API nhận dữ liệu
(`POST /api/gps/positions/batch` với `X-API-Key` của từng thiết bị), đồng thời (tùy chọn) chạy vòng đời chuyến xe
qua API chuyến xe (tạo → phân công → bắt đầu → kết thúc).

- Node.js >= 20, ESM, **không có dependency npm** (dùng `fetch` có sẵn).
- Độc lập với `backend/` (logic sinh đường đi và danh sách địa điểm được chép sang `lib/geo.js`).

## Chạy nhanh

```bash
cd scripts/gps-simulator
export SIM_ADMIN_PASSWORD='<mật khẩu admin>'
node index.js --vehicles 3 --interval 2000 --duration 80
# hoặc: npm start
```

Chế độ kiểm thử chuyến ngắn (một vòng tạo → bắt đầu → kết thúc gọn trong ~1-1,5 phút):

```bash
node index.js --vehicles 3 --interval 2000 --duration 90 --short-trips
```

Docker (trong docker-compose đã có service `simulator`, profile `simulator`):

```bash
docker compose --profile simulator up -d simulator
# hoặc
docker build -t taxi-gps-simulator scripts/gps-simulator
docker run --rm -e SIM_API_URL=http://host.docker.internal:4000 -e SIM_ADMIN_PASSWORD=... taxi-gps-simulator
```

## Cấu hình

Cờ dòng lệnh ghi đè biến môi trường. Xem đầy đủ bằng `node index.js --help`.

| Biến môi trường | Cờ | Mặc định | Ý nghĩa |
|---|---|---|---|
| `SIM_API_URL` | `--api-url` | `http://localhost:4000` | URL backend |
| `SIM_ADMIN_USERNAME` | `--admin-username` | `admin` | Tài khoản ADMIN: đọc danh sách xe, xoay API key thiết bị |
| `SIM_ADMIN_PASSWORD` | — (chỉ env) | — | **Bắt buộc** |
| `SIM_DISPATCHER_USERNAME` | `--dispatcher-username` | (dùng admin) | Tài khoản dùng cho thao tác chuyến xe |
| `SIM_DISPATCHER_PASSWORD` | — (chỉ env) | — | Bắt buộc nếu có `SIM_DISPATCHER_USERNAME` |
| `SIM_VEHICLES` | `--vehicles` | `10` | Số xe mô phỏng |
| `SIM_INTERVAL_MS` | `--interval` | `5000` | Chu kỳ gửi GPS (ms) |
| `SIM_SIGNAL_LOSS_RATE` | `--signal-loss-rate` | `0.02` | Xác suất mỗi chu kỳ xe bắt đầu mất tín hiệu 60-180 s |
| `SIM_LATE_RATE` | `--late-rate` | `0.05` | Xác suất một điểm bị giữ lại, gửi trễ ở lô sau |
| `SIM_CREATE_TRIPS` | `--create-trips` / `--no-create-trips` | `true` | Chạy vòng đời chuyến xe qua API |
| `SIM_DURATION_SEC` | `--duration` | `0` | Thời gian chạy (giây), 0 = chạy mãi |
| `SIM_VEHICLE_CODES` | `--vehicle-codes` | — | Chỉ chọn các xe này (mã xe hoặc biển số, cách nhau dấu phẩy) |
| `SIM_SHORT_TRIPS` | `--short-trips` | `false` | Chế độ kiểm thử: chuyến ~250-450 m, chờ ngắn, không đèn đỏ / dừng lâu trong chuyến |
| `SIM_EXIT_TRIP_ACTION` | `--exit-trip-action` | `complete` | Khi dừng: `complete` hoặc `cancel` chuyến IN_PROGRESS do simulator bắt đầu |
| `SIM_SUMMARY_SEC` | `--summary-every` | `30` | Chu kỳ in dòng tổng kết |
| `SIM_SEED` | `--seed` | ngẫu nhiên | Seed PRNG để tái lập kịch bản |

Mật khẩu chỉ nhận qua biến môi trường (không có cờ) để không lộ trong danh sách tiến trình.

## Hoạt động

1. Chờ `GET /health`, đăng nhập admin (và dispatcher nếu có).
2. Lấy `GET /api/vehicles` và `GET /api/gps-devices?attached=true&status=ACTIVE`; chọn ngẫu nhiên N xe có thiết bị GPS
   ACTIVE đã gắn và không ở trạng thái `MAINTENANCE` / `OFFLINE`. Xe bắt đầu tại vị trí cuối cùng trên bản đồ
   (`/api/tracking/vehicles`) nếu nằm trong TP.HCM, nếu không thì tại một địa điểm ngẫu nhiên.
3. Gọi `POST /api/gps-devices/:id/rotate-key` cho từng thiết bị để có API key dùng được.
   **Lưu ý: key cũ của thiết bị mất hiệu lực.** Key chỉ giữ trong bộ nhớ, không bao giờ in ra log.
   Nếu backend trả 401 cho key (ví dụ có người xoay key khác), simulator tự xoay lại (tối đa 1 lần/phút).
4. Mỗi xe chạy song song, độc lập:
   - Đường đi giống đường phố (các đoạn hình chữ L lệch nhẹ) giữa các địa danh TP.HCM.
   - Tốc độ: bước ngẫu nhiên hồi quy về tốc độ hành trình, trong khoảng ~10-55 km/h; hướng tính từ chuyển động.
   - Dừng đèn đỏ 15-75 s, thỉnh thoảng dừng lâu > 2 phút, nghỉ giữa các chuyến.
   - Nhiễu GPS ~3 m, `accuracy` 3-15 m, `altitude` dao động 1-20 m.
   - Mỗi chu kỳ gửi một **lô** (batch) gồm điểm hiện tại + các điểm trễ đến hạn (sau điểm hiện tại, tức sai thứ tự).
   - **Mất tín hiệu**: trong 60-180 s không gửi gì, các điểm bị bỏ (khoảng trống thật trên hành trình).
   - **Dữ liệu trễ**: điểm bị giữ lại 2-6 chu kỳ rồi gửi kèm lô sau với `recordedAt` trong quá khứ.
   - Lỗi mạng / 429 / 5xx: giữ điểm trong bộ đệm (tối đa 2000) và thử lại với backoff tăng dần (tới 60 s).
5. Chuyến xe (nếu bật, chỉ với xe có tài xế đang được phân công):
   tìm chuyến ASSIGNED/IN_PROGRESS sẵn có của xe → nếu có thì tiếp tục chuyến đó; nếu không thì
   `POST /api/trips` (địa chỉ + tọa độ điểm đón/trả, tên khách) → `POST /:id/assign {vehicleId}` → xe chạy tới điểm đón
   → chờ khách → `POST /:id/start` → chạy tới điểm trả → gửi hết điểm còn giữ → `POST /:id/complete` (in quãng đường,
   thời gian, cước từ response) → nghỉ / chạy rảnh rồi lặp lại.
   Khi phân công bị xung đột (409/422): hủy chuyến vừa tạo, nhận chuyến đang có của xe hoặc tắt chuyến cho xe đó.
   Lỗi của một xe không làm dừng cả simulator (thử lại sau 15 s, sau 3 lần thì tắt chuyến cho xe đó).
6. Token truy cập (15 phút) được làm mới bằng refresh token khi gặp 401, nếu thất bại thì đăng nhập lại.
7. Dừng (`SIGINT` / `SIGTERM` / hết `--duration`): gửi lô cuối, sau đó **kết thúc** (hoặc hủy với lý do
   "Simulator dừng" khi `--exit-trip-action cancel`) các chuyến IN_PROGRESS do simulator bắt đầu, và **hủy** các
   chuyến simulator đã tạo nhưng chưa bắt đầu. Chuyến có sẵn chưa được simulator bắt đầu thì giữ nguyên.
   Nhấn Ctrl+C lần hai để thoát ngay.

## Log

Mỗi dòng: `<thời gian ISO> <biển số|simulator> <sự kiện> key=value ...`

```
2026-12-12T04:08:10.715Z 51G-211.49  trip.started trip=TR261212-000213 from="Gần Chợ Bến Thành, Quận 1" to="Gần Dinh Độc Lập, Quận 1" routeM=356
2026-12-12T04:08:42.672Z 51G-211.49  late.sent late=1 batch=2 oldestAgeSec=12 accepted=2 duplicates=0
2026-12-12T04:08:45.197Z 51A-174.36  signal.lost forSec=175 speed=21.10
2026-12-12T04:09:22.714Z 51G-211.49  trip.completed trip=TR261212-000213 distanceKm=0.37 durationSec=72 fare=18000
2026-12-12T04:08:57.456Z simulator   summary generated=90 sent=83 accepted=83 duplicates=0 rejected=0 dropped=7 late=2 batches=81 errors=0 tripsStarted=3 tripsCompleted=0 tripsCancelled=0 vehicles=3
```

Sự kiện: `vehicle.ready`, `trip.assigned`, `trip.adopted`, `trip.started`, `trip.completed`, `trip.cancelled`,
`trip.assign-conflict`, `trip.error`, `trip.disabled`, `signal.lost`, `signal.restored`, `late.sent`, `gps.error`,
`gps.rejected`, `device.key-rotated`, `summary`, `final`.

## Cấu trúc

```
index.js         điều phối: cấu hình, đăng nhập, chọn xe, vòng lặp từng xe, tổng kết, dừng an toàn
lib/config.js    biến môi trường + cờ dòng lệnh, --help
lib/api.js       HTTP client (fetch): envelope, retry/backoff, làm mới token, gửi lô GPS
lib/geo.js       hàm địa lý, PRNG, sinh đường đi, địa danh TP.HCM
lib/vehicle.js   mô hình chuyển động, hành vi thiết bị GPS, vòng đời chuyến xe
lib/log.js       log có cấu trúc + bộ đếm
```
