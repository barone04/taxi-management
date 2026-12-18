import { CaretRightOutlined } from '@ant-design/icons';
import { useMutation } from '@tanstack/react-query';
import { Alert, Button, Card, Input, Table, Typography } from 'antd';
import { useRef, useState } from 'react';
import { getErrorMessage, send } from '../api/client';
import { PageHeader } from '../components/PageHeader';

interface SqlResult {
  columns: string[];
  rows: Record<string, unknown>[];
  truncated: boolean;
  durationMs: number;
}

const mono = { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 13 };

function cell(v: unknown) {
  if (v === null || v === undefined) return <Typography.Text type="secondary">NULL</Typography.Text>;
  return <span style={{ ...mono, whiteSpace: 'pre' }}>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</span>;
}

export default function SqlConsolePage() {
  const [sql, setSql] = useState('SELECT status, count(*) AS so_chuyen\nFROM trips\nGROUP BY status;');
  const box = useRef<HTMLDivElement>(null);
  const run = useMutation({ mutationFn: (q: string) => send<SqlResult>('post', '/sql-console', { sql: q }) });

  // Runs the selected text if any, otherwise the whole editor
  const execute = () => {
    const el = box.current?.querySelector('textarea');
    const picked = el && el.selectionEnd > el.selectionStart ? sql.slice(el.selectionStart, el.selectionEnd) : sql;
    run.mutate(picked);
  };

  const data = run.data;
  return (
    <div>
      <PageHeader
        title="Truy vấn SQL"
        subtitle="Chỉ đọc dữ liệu · mỗi lần chạy 1 câu · tối đa 1000 dòng · giới hạn 10 giây"
        extra={
          <Button type="primary" icon={<CaretRightOutlined />} loading={run.isPending} onClick={execute}>
            Chạy (Ctrl+Enter)
          </Button>
        }
      />
      <Card styles={{ body: { padding: 12 } }} className="mb-4">
        <div ref={box}>
          <Input.TextArea
            value={sql}
            onChange={(e) => setSql(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                execute();
              }
            }}
            autoSize={{ minRows: 8, maxRows: 24 }}
            spellCheck={false}
            style={mono}
            placeholder="SELECT ... (bôi đen một phần để chỉ chạy phần đó)"
          />
        </div>
      </Card>

      {run.isError && <Alert type="error" showIcon message="Lỗi truy vấn" description={<span style={mono}>{getErrorMessage(run.error)}</span>} />}

      {data && (
        <Card
          title={`${data.rows.length} dòng${data.truncated ? ' (đã cắt ở 1000 dòng)' : ''}`}
          extra={<Typography.Text type="secondary">{data.durationMs} ms</Typography.Text>}
          styles={{ body: { padding: 0 } }}
        >
          <Table
            size="small"
            rowKey={(_, i) => String(i)}
            dataSource={data.rows}
            columns={data.columns.map((c) => ({ key: c, title: c, render: (_: unknown, r: Record<string, unknown>) => cell(r[c]) }))}
            pagination={{ pageSize: 50, hideOnSinglePage: true, showSizeChanger: false }}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: 'Không có dòng nào' }}
          />
        </Card>
      )}
    </div>
  );
}
