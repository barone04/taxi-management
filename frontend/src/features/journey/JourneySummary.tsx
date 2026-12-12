import { Card, Descriptions, Tooltip } from 'antd';
import type { JourneySummary as Summary } from '../../types';
import { fmtDateTime, fmtDistance, fmtDuration, fmtNumber, fmtSpeed } from '../../utils/format';

export function JourneySummaryCard({ s, tripDurationSeconds }: { s: Summary; tripDurationSeconds?: number | null }) {
  return (
    <Card size="small" title="Thông tin tổng hợp">
      <Descriptions
        size="small"
        column={1}
        items={[
          { label: 'Bắt đầu', children: fmtDateTime(s.startTime, true) },
          { label: 'Kết thúc', children: fmtDateTime(s.endTime, true) },
          {
            label: 'Tổng quãng đường',
            children: (
              <Tooltip title={`GPS thực tế ${fmtDistance(s.distanceMeters)} + ước tính qua đoạn mất tín hiệu ${fmtDistance(s.estimatedDistanceMeters)}`}>
                <b>{fmtDistance(s.totalDistanceMeters)}</b>
                {s.estimatedDistanceMeters > 0 && <span className="text-xs text-red-600"> (ước tính {fmtDistance(s.estimatedDistanceMeters)})</span>}
              </Tooltip>
            ),
          },
          { label: 'Tổng thời gian', children: fmtDuration(tripDurationSeconds ?? s.durationSeconds) },
          { label: 'Thời gian di chuyển', children: fmtDuration(s.movingSeconds) },
          { label: 'Thời gian dừng', children: `${fmtDuration(s.stoppedSeconds)} (${s.stopCount} điểm dừng)` },
          { label: 'Mất tín hiệu', children: s.gapCount ? <span className="text-red-600">{fmtDuration(s.signalLostSeconds)} ({s.gapCount} đoạn)</span> : 'Không' },
          { label: 'Tốc độ trung bình', children: `${fmtSpeed(s.avgMovingSpeedKmh)} (khi di chuyển) · ${fmtSpeed(s.avgSpeedKmh)} (toàn chuyến)` },
          { label: 'Tốc độ tối đa', children: fmtSpeed(s.maxSpeedKmh) },
          {
            label: 'Điểm GPS',
            children: (
              <span>
                {fmtNumber(s.totalPoints)} ghi nhận · {fmtNumber(s.validPoints)} hợp lệ
                {s.totalPoints - s.validPoints > 0 && (
                  <span className="text-xs text-slate-500">
                    {' '}
                    (loại: {s.duplicatePoints} trùng, {s.lowAccuracyPoints} sai số lớn, {s.outlierPoints} bất thường)
                  </span>
                )}
              </span>
            ),
          },
        ]}
      />
    </Card>
  );
}
