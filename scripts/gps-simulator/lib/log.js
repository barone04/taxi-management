// Concise structured console output: `<ISO time> <source> <event> key=value ...`

function fmt(v) {
  if (v === undefined || v === null) return '-';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2);
  const s = String(v);
  return /[\s="]/.test(s) ? JSON.stringify(s) : s;
}

export function log(source, event, fields = {}) {
  const kv = Object.entries(fields)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${fmt(v)}`)
    .join(' ');
  const line = `${new Date().toISOString()} ${source.padEnd(11)} ${event}${kv ? ` ${kv}` : ''}`;
  if (event.endsWith('error') || event.endsWith('failed')) console.error(line);
  else console.log(line);
}

export const stats = {
  generated: 0,
  sent: 0,
  accepted: 0,
  duplicates: 0,
  rejected: 0,
  dropped: 0,
  late: 0,
  batches: 0,
  errors: 0,
  tripsStarted: 0,
  tripsCompleted: 0,
  tripsCancelled: 0,
};

export function logSummary(label = 'summary', extra = {}) {
  log('simulator', label, {
    generated: stats.generated,
    sent: stats.sent,
    accepted: stats.accepted,
    duplicates: stats.duplicates,
    rejected: stats.rejected,
    dropped: stats.dropped,
    late: stats.late,
    batches: stats.batches,
    errors: stats.errors,
    tripsStarted: stats.tripsStarted,
    tripsCompleted: stats.tripsCompleted,
    tripsCancelled: stats.tripsCancelled,
    ...extra,
  });
}
