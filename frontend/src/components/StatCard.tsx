import { Card, Statistic } from 'antd';
import type { ReactNode } from 'react';

export function StatCard({
  title,
  value,
  icon,
  color = '#1d4ed8',
  suffix,
  loading,
  formatter,
}: {
  title: string;
  value: number | string | undefined;
  icon?: ReactNode;
  color?: string;
  suffix?: string;
  loading?: boolean;
  formatter?: (v: number | string) => ReactNode;
}) {
  return (
    <Card size="small" loading={loading} className="h-full">
      <div className="flex items-center gap-3">
        {icon && (
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-xl"
            style={{ background: `${color}18`, color }}
          >
            {icon}
          </div>
        )}
        <Statistic
          title={title}
          value={value ?? 0}
          suffix={suffix}
          formatter={formatter ? (v) => formatter(v as number) : undefined}
          styles={{ content: { fontSize: 22, fontWeight: 600 } }}
        />
      </div>
    </Card>
  );
}
