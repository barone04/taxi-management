import { DatePicker, Segmented } from 'antd';
import type { Dayjs } from 'dayjs';
import { dayjs } from '../utils/format';

export interface Range {
  from: Dayjs;
  to: Dayjs;
  groupBy: 'day' | 'month';
}

export const defaultRange = (): Range => ({ from: dayjs().subtract(29, 'day').startOf('day'), to: dayjs().endOf('day'), groupBy: 'day' });

export const rangeQuery = (r: Range) => ({ from: r.from.toISOString(), to: r.to.toISOString(), groupBy: r.groupBy });

export function RangeFilter({ value, onChange, showGroupBy = true }: { value: Range; onChange: (r: Range) => void; showGroupBy?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <DatePicker.RangePicker
        allowClear={false}
        value={[value.from, value.to]}
        format="DD/MM/YYYY"
        presets={[
          { label: '7 ngày', value: [dayjs().subtract(6, 'day').startOf('day'), dayjs().endOf('day')] },
          { label: '30 ngày', value: [dayjs().subtract(29, 'day').startOf('day'), dayjs().endOf('day')] },
          { label: 'Tháng này', value: [dayjs().startOf('month'), dayjs().endOf('day')] },
          { label: '12 tháng', value: [dayjs().subtract(11, 'month').startOf('month'), dayjs().endOf('day')] },
        ]}
        onChange={(v) => v?.[0] && v[1] && onChange({ ...value, from: v[0].startOf('day'), to: v[1].endOf('day') })}
      />
      {showGroupBy && (
        <Segmented
          value={value.groupBy}
          options={[
            { label: 'Theo ngày', value: 'day' },
            { label: 'Theo tháng', value: 'month' },
          ]}
          onChange={(g) => onChange({ ...value, groupBy: g as 'day' | 'month' })}
        />
      )}
    </div>
  );
}
