import type { TablePaginationConfig } from 'antd';
import type { SorterResult } from 'antd/es/table/interface';
import { useState } from 'react';

/** Server-side pagination + sorting state for antd tables. */
export function useTableQuery(defaultSort: string, defaultOrder: 'asc' | 'desc' = 'desc', pageSize = 20) {
  const [state, setState] = useState({ page: 1, pageSize, sortBy: defaultSort, sortOrder: defaultOrder });
  const onChange = (p: TablePaginationConfig, _f: unknown, s: SorterResult<unknown> | SorterResult<unknown>[]) => {
    const sorter = Array.isArray(s) ? s[0] : s;
    setState({
      page: p.current ?? 1,
      pageSize: p.pageSize ?? state.pageSize,
      sortBy: sorter?.order ? String(sorter.columnKey ?? sorter.field) : defaultSort,
      sortOrder: sorter?.order === 'ascend' ? 'asc' : sorter?.order === 'descend' ? 'desc' : defaultOrder,
    });
  };
  const resetPage = () => setState((s) => ({ ...s, page: 1 }));
  const pagination = (total?: number): TablePaginationConfig => ({
    current: state.page,
    pageSize: state.pageSize,
    total,
    showSizeChanger: true,
    pageSizeOptions: [10, 20, 50, 100],
    showTotal: (t) => `Tổng ${t.toLocaleString('vi-VN')}`,
  });
  const sortOrderOf = (key: string) => (state.sortBy === key ? (state.sortOrder === 'asc' ? 'ascend' : 'descend') : null);
  return { state, onChange, resetPage, pagination, sortOrderOf };
}
