// Configuration from environment variables and CLI flags (flags override env).

const OPTIONS = [
  // [flag, env, type, default, description]
  ['api-url', 'SIM_API_URL', 'string', 'http://localhost:4000', 'URL gốc của backend API'],
  ['admin-username', 'SIM_ADMIN_USERNAME', 'string', 'admin', 'Tài khoản ADMIN (xoay API key thiết bị, đọc danh sách xe)'],
  ['dispatcher-username', 'SIM_DISPATCHER_USERNAME', 'string', '', 'Tài khoản điều hành cho thao tác chuyến xe (bỏ trống = dùng admin)'],
  ['vehicles', 'SIM_VEHICLES', 'int', 10, 'Số phương tiện mô phỏng'],
  ['interval', 'SIM_INTERVAL_MS', 'int', 5000, 'Chu kỳ gửi GPS (ms)'],
  ['signal-loss-rate', 'SIM_SIGNAL_LOSS_RATE', 'float', 0.02, 'Xác suất mỗi chu kỳ một xe bắt đầu mất tín hiệu 60-180 s'],
  ['late-rate', 'SIM_LATE_RATE', 'float', 0.05, 'Xác suất một điểm bị giữ lại và gửi trễ ở lô sau'],
  ['create-trips', 'SIM_CREATE_TRIPS', 'bool', true, 'Tạo / phân công / bắt đầu / kết thúc chuyến xe qua API'],
  ['duration', 'SIM_DURATION_SEC', 'int', 0, 'Thời gian chạy (giây), 0 = chạy mãi'],
  ['vehicle-codes', 'SIM_VEHICLE_CODES', 'string', '', 'Chỉ mô phỏng các xe này (mã xe hoặc biển số, phân tách bằng dấu phẩy)'],
  ['short-trips', 'SIM_SHORT_TRIPS', 'bool', false, 'Chế độ kiểm thử: chuyến ngắn (~250-450 m đường chim bay), chờ ngắn, không đèn đỏ / dừng lâu trong chuyến'],
  ['exit-trip-action', 'SIM_EXIT_TRIP_ACTION', 'string', 'complete', 'Khi dừng: complete | cancel chuyến đang IN_PROGRESS do simulator bắt đầu'],
  ['summary-every', 'SIM_SUMMARY_SEC', 'int', 30, 'Chu kỳ in dòng tổng kết (giây)'],
  ['seed', 'SIM_SEED', 'int', 0, 'Seed cho bộ sinh số ngẫu nhiên (0 = ngẫu nhiên)'],
];

export function helpText() {
  const lines = [
    'Taxi GPS Simulator — mô phỏng thiết bị GPS gửi dữ liệu thật vào backend.',
    '',
    'Cách dùng: node index.js [tùy chọn]',
    '',
    'Tùy chọn (cờ dòng lệnh ghi đè biến môi trường):',
  ];
  for (const [flag, env, type, def, desc] of OPTIONS) {
    const arg = type === 'bool' ? `--${flag} / --no-${flag}` : `--${flag} <${type}>`;
    lines.push(`  ${arg.padEnd(44)} ${env}`);
    lines.push(`  ${''.padEnd(44)} ${desc} (mặc định: ${def === '' ? '—' : def})`);
  }
  lines.push(
    '  --help, -h                                   In hướng dẫn này',
    '',
    'Mật khẩu chỉ đọc từ biến môi trường (không có cờ dòng lệnh để tránh lộ trong danh sách tiến trình):',
    '  SIM_ADMIN_PASSWORD          (bắt buộc)',
    '  SIM_DISPATCHER_PASSWORD     (khi dùng SIM_DISPATCHER_USERNAME)',
    '',
    'Ví dụ:',
    '  SIM_ADMIN_PASSWORD=*** node index.js --vehicles 3 --interval 2000 --duration 80',
    '  SIM_ADMIN_PASSWORD=*** node index.js --vehicles 2 --short-trips --duration 90',
  );
  return lines.join('\n');
}

function parseValue(type, raw, name) {
  if (type === 'string') return String(raw);
  if (type === 'bool') {
    const v = String(raw).trim().toLowerCase();
    if (['1', 'true', 'yes', 'on'].includes(v)) return true;
    if (['0', 'false', 'no', 'off'].includes(v)) return false;
    throw new Error(`Giá trị boolean không hợp lệ cho ${name}: ${raw}`);
  }
  const n = type === 'int' ? Number.parseInt(raw, 10) : Number.parseFloat(raw);
  if (!Number.isFinite(n)) throw new Error(`Giá trị số không hợp lệ cho ${name}: ${raw}`);
  return n;
}

const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

export function loadConfig(argv = process.argv.slice(2), env = process.env) {
  const cfg = {};
  for (const [flag, envName, type, def] of OPTIONS) {
    const raw = env[envName];
    cfg[camel(flag)] = raw !== undefined && raw !== '' ? parseValue(type, raw, envName) : def;
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') return { help: true };
    if (!arg.startsWith('--')) throw new Error(`Tham số không hợp lệ: ${arg}`);
    let [name, inline] = arg.slice(2).split(/=(.*)/s, 2);
    let negated = false;
    if (name.startsWith('no-') && OPTIONS.some((o) => o[0] === name.slice(3) && o[2] === 'bool')) {
      negated = true;
      name = name.slice(3);
    }
    const opt = OPTIONS.find((o) => o[0] === name);
    if (!opt) throw new Error(`Tùy chọn không xác định: --${name} (xem --help)`);
    const [, , type] = opt;
    let value;
    if (type === 'bool') {
      const nextIsBool = inline === undefined && /^(true|false|1|0|yes|no|on|off)$/i.test(argv[i + 1] ?? '');
      const raw = inline ?? (nextIsBool ? argv[++i] : undefined);
      value = negated ? false : raw !== undefined ? parseValue(type, raw, `--${name}`) : true;
    } else {
      const raw = inline ?? argv[++i];
      if (raw === undefined) throw new Error(`Thiếu giá trị cho --${name}`);
      value = parseValue(type, raw, `--${name}`);
    }
    cfg[camel(name)] = value;
  }

  cfg.apiUrl = cfg.apiUrl.replace(/\/+$/, '');
  cfg.adminPassword = env.SIM_ADMIN_PASSWORD ?? '';
  cfg.dispatcherPassword = env.SIM_DISPATCHER_PASSWORD ?? '';
  cfg.vehicleCodes = cfg.vehicleCodes
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);

  const errors = [];
  if (!cfg.adminPassword) errors.push('Thiếu SIM_ADMIN_PASSWORD');
  if (cfg.dispatcherUsername && !cfg.dispatcherPassword) errors.push('Thiếu SIM_DISPATCHER_PASSWORD cho SIM_DISPATCHER_USERNAME');
  if (cfg.vehicles < 1) errors.push('--vehicles phải >= 1');
  if (cfg.interval < 500) errors.push('--interval phải >= 500 ms');
  for (const k of ['signalLossRate', 'lateRate']) if (cfg[k] < 0 || cfg[k] > 1) errors.push(`${k} phải trong [0, 1]`);
  if (cfg.duration < 0) errors.push('--duration phải >= 0');
  if (!['complete', 'cancel'].includes(cfg.exitTripAction)) errors.push('--exit-trip-action phải là complete hoặc cancel');
  if (errors.length) throw new Error(errors.join('; '));
  if (!cfg.seed) cfg.seed = (Date.now() ^ (process.pid << 16)) >>> 0;
  return cfg;
}
