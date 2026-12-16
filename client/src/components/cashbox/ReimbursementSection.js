import React, { useState } from 'react';
import { formatCurrency } from '../../utils/formatters';

const BILLS = [['bills_100', 100], ['bills_50', 50], ['bills_20', 20], ['bills_10', 10], ['bills_5', 5], ['bills_1', 1], ['quarters', 0.25]];

function Row({ label, value, bold, negative }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderTop: bold ? '1px solid var(--color-border)' : 'none', fontWeight: bold ? 'bold' : 'normal' }}>
      <span style={{ color: bold ? 'inherit' : 'var(--color-text-subtle)' }}>{label}</span>
      <span style={{ color: negative && value !== 0 ? 'var(--color-danger)' : 'inherit' }}>{value < 0 ? `-${formatCurrency(-value)}` : formatCurrency(value)}</span>
    </div>
  );
}

// Record cash handed to the purchaser; the bills come out of the cashbox count.
function PayCash({ suggested, onPaid }) {
  const [counts, setCounts] = useState({});
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const total = BILLS.reduce((t, [k, v]) => t + (parseInt(counts[k], 10) || 0) * v, 0);

  const submit = async (allowOverpay = false) => {
    setSaving(true);
    setError('');
    try {
      const res = await fetch('/api/cashbox/reimbursement/pay-cash', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...counts, notes, allowOverpay })
      });
      const data = await res.json();
      if (res.status === 400 && data.needsConfirm) {
        if (window.confirm(`${data.error}. Pay it anyway?`)) return submit(true);
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Could not record the payment');
      setCounts({});
      setNotes('');
      if (onPaid) onPaid(data.amount);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ marginTop: '12px', padding: '12px', background: 'var(--color-bg-input)', borderRadius: '8px' }}>
      <strong style={{ fontSize: '14px' }}>Pay the purchaser from the cashbox</strong>
      <p style={{ fontSize: '12px', color: 'var(--color-text-subtle)', margin: '4px 0 8px 0' }}>
        Suggested: {formatCurrency(suggested)}. Enter the bills you hand over; they come out of the cashbox count.
      </p>
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        {BILLS.map(([k, v]) => (
          <label key={k} style={{ fontSize: '12px', display: 'flex', flexDirection: 'column', width: '64px' }}>
            {v < 1 ? '25¢' : `$${v}`}
            <input type="number" min="0" className="input" value={counts[k] || ''} onChange={(e) => setCounts((c) => ({ ...c, [k]: e.target.value }))} style={{ padding: '4px' }} />
          </label>
        ))}
      </div>
      <input className="input" placeholder="Who was paid, e.g. Paid Ms. Lopez for Costco receipts" value={notes} onChange={(e) => setNotes(e.target.value)} style={{ marginTop: '8px' }} />
      {error && <div className="error-message" style={{ marginTop: '8px' }}>{error}</div>}
      <button className="btn btn-primary" style={{ marginTop: '8px' }} disabled={saving || total <= 0 || !notes.trim()} onClick={() => submit()}>
        {saving ? 'Saving...' : `Record cash payment of ${formatCurrency(total)}`}
      </button>
    </div>
  );
}

function ReimbursementSection({
  loadingReimbursement,
  reimbursementData,
  reimbursementLedger,
  onPaid
}) {
  return (
    <div>
      <h1 className="page-title">Reimbursement</h1>

      {loadingReimbursement ? (
        <div className="card"><p style={{ color: 'var(--color-text-subtle)', textAlign: 'center' }}>Loading reimbursement data...</p></div>
      ) : reimbursementData && (
        <>
          {/* How the purchaser gets paid back */}
          <div className="card" style={{ marginBottom: '16px' }}>
            <h2 style={{ marginBottom: '12px', fontSize: '16px', color: 'var(--color-primary)' }}>What the purchaser is owed</h2>
            <Row label="Goods sold (including comps)" value={reimbursementData.totalCogsOwed} />
            <Row label="Bulk ingredients used (cheese, jalapeños)" value={reimbursementData.bulkOwed} />
            <Row label="Supplies charged to programs" value={reimbursementData.supplyOwed} />
            <Row label="Losses the purchaser covers" value={-reimbursementData.asbLosses} negative />
            <Row label="Total owed" value={reimbursementData.grossOwed} bold />
          </div>

          <div className="card" style={{ marginBottom: '16px' }}>
            <h2 style={{ marginBottom: '12px', fontSize: '16px', color: 'var(--color-primary)' }}>Already paid back</h2>
            <Row label="Zelle sales (go straight to the purchaser)" value={reimbursementData.zelleReceived} />
            <Row label="CashApp sales (go straight to the purchaser)" value={reimbursementData.cashappReceived} />
            <Row label="Cash paid from the cashbox" value={reimbursementData.cashboxReimbursed} />
            <Row label="Total paid back" value={reimbursementData.totalReceived} bold />
          </div>

          <div className="card" style={{
            marginBottom: '16px',
            borderLeft: `4px solid ${reimbursementData.remaining > 0 ? 'var(--color-warning)' : 'var(--color-primary)'}`
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '16px', color: reimbursementData.remaining > 0 ? 'var(--color-warning)' : 'var(--color-primary)' }}>
                  {reimbursementData.remaining > 0 ? 'Still owed to the purchaser' : reimbursementData.remaining < 0 ? 'Purchaser has been paid more than owed' : 'Fully paid back'}
                </h2>
                <p style={{ margin: '4px 0 0 0', color: 'var(--color-text-subtle)', fontSize: '13px' }}>
                  Paid from cash beyond what the programs hold.
                </p>
              </div>
              <p style={{ color: reimbursementData.remaining > 0 ? 'var(--color-warning)' : 'var(--color-primary)', fontSize: '28px', fontWeight: 'bold', margin: 0 }}>
                {formatCurrency(Math.abs(reimbursementData.remaining))}
              </p>
            </div>
          </div>

          <div className="card" style={{ marginBottom: '16px' }}>
            <h2 style={{ marginBottom: '12px', fontSize: '16px', color: 'var(--color-primary)' }}>Extra cash available</h2>
            <Row label="Cash in the cashbox" value={reimbursementData.cashboxTotal} />
            <Row label="Belongs to programs (their balances)" value={-reimbursementData.programBalances} negative />
            <Row label="Extra cash" value={reimbursementData.extraCash} bold />
            {reimbursementData.extraCash < 0 && (
              <p style={{ color: 'var(--color-danger)', fontSize: '13px', margin: '8px 0 0 0' }}>
                The cashbox holds less than the program balances add up to. Recount the cashbox, or check Books Check for unexplained balances, before paying anyone.
              </p>
            )}
            {reimbursementData.remaining > 0 && (
              <PayCash suggested={reimbursementData.suggestedPayment} onPaid={onPaid} />
            )}
          </div>

          {/* Ledger History */}
          {reimbursementLedger.length > 0 && (
            <div className="card">
              <h2 style={{ marginBottom: '16px', fontSize: '16px', color: 'var(--color-primary)' }}>
                Recent Ledger Entries
              </h2>
              <div style={{ overflowX: 'auto' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Type</th>
                      <th>Session</th>
                      <th style={{ textAlign: 'right' }}>Amount</th>
                      <th>Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reimbursementLedger.map(entry => (
                      <tr key={entry.id}>
                        <td style={{ fontSize: '12px', whiteSpace: 'nowrap' }}>
                          {new Date(entry.created_at).toLocaleDateString()}
                        </td>
                        <td>
                          <span style={{
                            padding: '2px 8px',
                            borderRadius: '4px',
                            fontSize: '11px',
                            background: entry.entry_type.includes('received') || entry.entry_type.includes('withdrawal') || entry.entry_type.includes('reimbursement') ? 'rgba(34, 197, 94, 0.2)' : 'rgba(59, 130, 246, 0.2)',
                            color: entry.entry_type.includes('received') || entry.entry_type.includes('withdrawal') || entry.entry_type.includes('reimbursement') ? 'var(--color-primary)' : 'var(--color-info)'
                          }}>
                            {entry.entry_type.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td>{entry.session_name || '—'}</td>
                        <td style={{ textAlign: 'right', color: 'var(--color-primary)' }}>{formatCurrency(entry.amount)}</td>
                        <td style={{ fontSize: '12px', color: 'var(--color-text-subtle)' }}>{entry.notes || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default ReimbursementSection;
