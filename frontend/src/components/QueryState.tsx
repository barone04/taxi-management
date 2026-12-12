import { Button, Empty, Result, Skeleton } from 'antd';
import type { ReactNode } from 'react';
import { getErrorMessage } from '../api/client';

/** Uniform loading / error / empty states for query-driven blocks. */
export function QueryState({
  loading,
  error,
  empty,
  emptyText = 'Không có dữ liệu',
  onRetry,
  children,
  rows = 4,
}: {
  loading?: boolean;
  error?: unknown;
  empty?: boolean;
  emptyText?: ReactNode;
  onRetry?: () => void;
  children: ReactNode;
  rows?: number;
}) {
  if (loading) return <Skeleton active paragraph={{ rows }} />;
  if (error)
    return (
      <Result
        status="error"
        title="Không tải được dữ liệu"
        subTitle={getErrorMessage(error)}
        extra={onRetry && <Button onClick={onRetry}>Thử lại</Button>}
      />
    );
  if (empty) return <Empty description={emptyText} />;
  return <>{children}</>;
}
