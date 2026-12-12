import { CaretRightOutlined, PauseOutlined, ReloadOutlined } from '@ant-design/icons';
import { Button, Card, Segmented, Slider, Space, Tag, Tooltip } from 'antd';
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from 'recharts';
import { useMemo } from 'react';
import type { Journey } from '../../types';
import { fmtCoord, fmtDateTime, fmtSpeed, fmtTime, headingLabel } from '../../utils/format';
import { PLAYBACK_SPEEDS, type usePlayback } from './usePlayback';

type Playback = ReturnType<typeof usePlayback>;

export function PlaybackPanel({ journey, pb }: { journey: Journey; pb: Playback }) {
  const f = pb.frame;
  const chartData = useMemo(() => journey.points.map((p) => ({ t: new Date(p.t).getTime(), speed: p.speedKmh })), [journey.points]);
  const progress = pb.end > pb.start ? ((pb.t - pb.start) / (pb.end - pb.start)) * 100 : 0;

  return (
    <Card size="small" title="Phát lại hành trình" extra={<span className="text-xs text-slate-500">Theo thời gian GPS thực tế</span>}>
      <div className="flex flex-wrap items-center gap-2">
        <Space.Compact>
          {pb.playing ? (
            <Button icon={<PauseOutlined />} onClick={pb.pause}>
              Tạm dừng
            </Button>
          ) : (
            <Button type="primary" icon={<CaretRightOutlined />} onClick={pb.play} disabled={!journey.points.length}>
              Phát
            </Button>
          )}
          <Tooltip title="Phát lại từ đầu">
            <Button icon={<ReloadOutlined />} onClick={pb.replay} disabled={!journey.points.length}>
              Phát lại
            </Button>
          </Tooltip>
        </Space.Compact>
        <Segmented value={pb.speed} onChange={(v) => pb.setSpeed(Number(v))} options={PLAYBACK_SPEEDS.map((s) => ({ label: `${s}x`, value: s }))} />
        <div className="ml-auto flex flex-wrap gap-2 text-sm">
          <Tag color="blue">{f ? fmtDateTime(new Date(f.t), true) : '—'}</Tag>
          <Tag>{f ? fmtCoord(f.lat, f.lng) : '—'}</Tag>
          <Tag color="green">{f ? fmtSpeed(f.speedKmh) : '—'}</Tag>
          <Tag>{f ? headingLabel(f.heading) : '—'}</Tag>
          {f?.inGap && <Tag color="red">Mất tín hiệu GPS</Tag>}
        </div>
      </div>
      <Slider
        className="mt-3"
        min={pb.start}
        max={pb.end}
        value={pb.t}
        step={1000}
        onChange={(v) => pb.seek(v as number)}
        tooltip={{ formatter: (v) => (v ? fmtTime(new Date(v)) : '') }}
        disabled={!journey.points.length}
      />
      <div className="flex justify-between text-xs text-slate-500">
        <span>{fmtTime(new Date(pb.start))}</span>
        <span>{progress.toFixed(0)}%</span>
        <span>{fmtTime(new Date(pb.end))}</span>
      </div>
      <div style={{ height: 180 }} className="mt-2">
        <ResponsiveContainer>
          <LineChart
            data={chartData}
            onClick={(e) => {
              const v = (e as { activeLabel?: number | string } | null)?.activeLabel;
              if (v !== undefined) pb.seek(Number(v));
            }}
            margin={{ left: -10, right: 10 }}
          >
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="t" type="number" domain={[pb.start, pb.end]} tickFormatter={(v) => fmtTime(new Date(v)).slice(0, 5)} tick={{ fontSize: 11 }} scale="time" />
            <YAxis unit=" km/h" tick={{ fontSize: 11 }} width={70} />
            <RTooltip labelFormatter={(v) => fmtDateTime(new Date(Number(v)), true)} formatter={(v) => [fmtSpeed(Number(v)), 'Tốc độ']} />
            {journey.gaps.map((g, i) => (
              <ReferenceArea key={i} x1={new Date(g.startTime).getTime()} x2={new Date(g.endTime).getTime()} fill="#dc2626" fillOpacity={0.12} />
            ))}
            <Line type="monotone" dataKey="speed" stroke="#2563eb" dot={false} strokeWidth={1.5} isAnimationActive={false} />
            <ReferenceLine x={pb.t} stroke="#16a34a" strokeWidth={2} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="text-xs text-slate-500">Nhấp vào biểu đồ để tua đến thời điểm tương ứng. Vùng đỏ: mất tín hiệu GPS.</div>
    </Card>
  );
}
