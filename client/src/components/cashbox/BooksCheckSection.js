import React, { useEffect, useState } from 'react';
import { formatCurrency, formatDateTime } from '../../utils/formatters';

// Read-only audit: does every cost land in profit, reimbursement or a recorded loss?
// Server: GET /api/admin/books-check (server/utils/booksCheck.js)

const SEVERITY = {
  error: { label: 'Fix now', color: 'var(--color-danger)' },
  warning: { label: 'Check', color: 'var(--color-warning)' },
  info: { label: 'Note', color: 'var(--color-info)' }
};

function BooksCheckSection() {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState({});

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/books-check');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Books check failed');
      setReport(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', gap: '8px', flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: '18px', color: 'var(--color-primary)', margin: 0 }}>Books Check</h2>
        <button className="btn btn-small" onClick={load} disabled={loading}>{loading ? 'Checking...' : 'Run again'}</button>
      </div>
      <p style={{ fontSize: '13px', color: 'var(--color-text-subtle)', marginTop: 0 }}>
        Checks that every cost reaches profit, what the purchaser is owed, or a recorded loss, and that the records agree.
        Nothing here changes data.
      </p>
      {error && <div className="error-message">{error}</div>}
      {report && (
        <>
          <div style={{ fontSize: '13px', marginBottom: '12px', color: 'var(--color-text-muted)' }}>
            {report.counts.error} to fix · {report.counts.warning} to check · {report.counts.info} notes · checked {formatDateTime(report.checkedAt)}
          </div>
          {report.findings.map((f) => {
            const sev = SEVERITY[f.severity] || SEVERITY.info;
            return (
              <div key={f.key} style={{ borderLeft: `4px solid ${sev.color}`, background: 'var(--color-bg-input)', borderRadius: '6px', padding: '10px 12px', marginBottom: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                  <strong>
                    <span style={{ color: sev.color, fontSize: '11px', textTransform: 'uppercase', marginRight: '8px' }}>{sev.label}</span>
                    {f.title}
                  </strong>
                  {f.amount !== 0 && <span style={{ whiteSpace: 'nowrap' }}>{formatCurrency(f.amount)}</span>}
                </div>
                <div style={{ fontSize: '13px', color: 'var(--color-text-subtle)', marginTop: '4px' }}>{f.detail}</div>
                {f.items.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setOpen((o) => ({ ...o, [f.key]: !o[f.key] }))}
                      style={{ background: 'none', border: 'none', color: 'var(--color-info)', cursor: 'pointer', padding: '4px 0', fontSize: '12px' }}
                    >
                      {open[f.key] ? 'Hide' : `Show ${f.items.length}`}
                    </button>
                    {open[f.key] && (
                      <ul style={{ margin: '4px 0 0 18px', fontSize: '13px' }}>
                        {f.items.map((i) => <li key={i}>{i}</li>)}
                      </ul>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}

export default BooksCheckSection;
