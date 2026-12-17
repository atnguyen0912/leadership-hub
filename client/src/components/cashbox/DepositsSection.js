import React, { useCallback, useEffect, useState } from 'react';
import { formatCurrency } from '../../utils/formatters';

// Session profit waits in the box for programs until it is deposited.
// Server: /api/cashbox/deposits (utils/deposits.js)

const today = () => new Date().toLocaleDateString('en-CA');

function Stat({ label, value, note, color }) {
  return (
    <div className="card" style={{ textAlign: 'center', margin: 0 }}>
      <p style={{ color: 'var(--color-text-subtle)', fontSize: '12px', margin: '0 0 4px 0' }}>{label}</p>
      <p style={{ color: color || 'var(--color-primary)', fontSize: '22px', fontWeight: 'bold', margin: 0 }}>{formatCurrency(value)}</p>
      {note && <p style={{ color: 'var(--color-text-subtle)', fontSize: '11px', margin: '4px 0 0 0' }}>{note}</p>}
    </div>
  );
}

function DepositsSection({ onChanged }) {
  const [summary, setSummary] = useState(null);
  const [deposits, setDeposits] = useState([]);
  const [amounts, setAmounts] = useState({});
  const [open, setOpen] = useState({});
  const [date, setDate] = useState(today());
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [s, d] = await Promise.all([
      fetch('/api/cashbox/deposits/summary').then((r) => r.json()),
      fetch('/api/cashbox/deposits').then((r) => r.json())
    ]);
    if (s && s.programs) {
      setSummary(s);
      const pre = {};
      s.programs.forEach((p) => { if (p.undeposited > 0.004) pre[p.programId] = p.undeposited.toFixed(2); });
      setAmounts(pre);
    }
    if (Array.isArray(d)) setDeposits(d);
  }, []);

  useEffect(() => { load(); }, [load]);

  const total = Object.values(amounts).reduce((t, v) => t + (parseFloat(v) || 0), 0);

  const save = async (confirmed = false) => {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch('/api/cashbox/deposits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          depositDate: date,
          notes,
          confirmed,
          items: Object.entries(amounts).map(([programId, amount]) => ({ programId, amount }))
        })
      });
      const data = await res.json();
      if (res.status === 400 && data.needsConfirm) {
        if (window.confirm(`${data.error}. Record it anyway?`)) return save(true);
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Could not record the deposit');
      setMessage(`Recorded a deposit of ${formatCurrency(data.total)} on ${date}`);
      setNotes('');
      setDate(today());
      await load();
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const undo = async (d) => {
    if (!window.confirm(`Remove the ${formatCurrency(d.total)} deposit of ${d.deposit_date}? The money goes back to "not yet deposited".`)) return;
    const res = await fetch(`/api/cashbox/deposits/${d.id}`, { method: 'DELETE' });
    if (res.ok) { await load(); if (onChanged) onChanged(); }
  };

  if (!summary) return <div className="card"><p style={{ textAlign: 'center', color: 'var(--color-text-subtle)' }}>Loading...</p></div>;

  const programs = summary.programs.filter((p) => p.active || Math.abs(p.undeposited) > 0.004);

  return (
    <div>
      <h1 className="page-title">Deposits</h1>
      <p style={{ fontSize: '13px', color: 'var(--color-text-subtle)', marginTop: '-8px' }}>
        School year {summary.schoolYear}: profit and deposits since {summary.since}.
      </p>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px', marginBottom: '16px' }}>
        <Stat
          label="Cash on hand"
          value={summary.cashOnHand}
          note={summary.lastCount ? `Counted at close of ${summary.lastCount.sessionName}` : 'No session closed yet'}
        />
        <Stat label="Profit waiting to deposit" value={summary.toDeposit} />
        <Stat label="Owed to purchaser" value={summary.payPurchaser} note="Paid from this cash" color="var(--color-warning)" />
        <Stat label="Keep for change" value={summary.float} />
        <Stat
          label="Available to deposit"
          value={Math.max(0, summary.availableToDeposit)}
          color={summary.shortBy > 0 ? 'var(--color-warning)' : undefined}
          note={summary.shortBy > 0 ? `${formatCurrency(summary.shortBy)} short of the profit waiting` : 'Cash − purchaser − change'}
        />
      </div>

      {summary.shortBy > 0 && (
        <div className="card" style={{ borderLeft: '4px solid var(--color-warning)' }}>
          <p style={{ margin: 0, fontSize: '13px' }}>
            The cash on hand doesn't cover all the profit waiting. Usually that means a deposit or a payment to the purchaser
            wasn't recorded here yet. Record past deposits below with their real dates.
          </p>
        </div>
      )}

      <div className="card">
        <h2 style={{ fontSize: '16px', color: 'var(--color-primary)', marginBottom: '12px' }}>Record a deposit</h2>
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>Program</th>
                <th style={{ textAlign: 'right' }}>Earned</th>
                <th style={{ textAlign: 'right' }}>Deposited</th>
                <th style={{ textAlign: 'right' }}>Waiting</th>
                <th style={{ textAlign: 'right', width: '130px' }}>Deposit now</th>
              </tr>
            </thead>
            <tbody>
              {programs.map((p) => (
                <React.Fragment key={p.programId}>
                <tr>
                  <td>
                    {p.name}
                    {(p.sessions.length > 0 || p.adjustments.length > 0) && (
                      <button
                        type="button"
                        onClick={() => setOpen((o) => ({ ...o, [p.programId]: !o[p.programId] }))}
                        style={{ display: 'block', background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '11px', color: 'var(--color-primary)' }}
                      >
                        {open[p.programId] ? '▾' : '▸'} {p.sessions.length} session{p.sessions.length === 1 ? '' : 's'}
                        {p.adjustments.length > 0 ? ` + ${p.adjustments.length} other` : ''}
                      </button>
                    )}
                    {p.lastDeposit && <div style={{ fontSize: '11px', color: 'var(--color-text-subtle)' }}>last deposit {p.lastDeposit}</div>}
                  </td>
                  <td style={{ textAlign: 'right' }}>{formatCurrency(p.earned)}</td>
                  <td style={{ textAlign: 'right' }}>{formatCurrency(p.deposited)}</td>
                  <td style={{ textAlign: 'right', fontWeight: 'bold', color: p.undeposited < 0 ? 'var(--color-danger)' : undefined }}>{formatCurrency(p.undeposited)}</td>
                  <td style={{ textAlign: 'right' }}>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="input"
                      style={{ width: '110px', textAlign: 'right', padding: '4px 6px' }}
                      value={amounts[p.programId] || ''}
                      onChange={(e) => setAmounts((a) => ({ ...a, [p.programId]: e.target.value }))}
                    />
                  </td>
                </tr>
                {open[p.programId] && (
                  <tr>
                    <td colSpan={5} style={{ padding: '0 0 10px 16px', background: 'var(--color-bg-subtle, transparent)' }}>
                      <table style={{ width: '100%', fontSize: '12px' }}>
                        <thead>
                          <tr>
                            <th>Date</th><th>Session</th>
                            <th style={{ textAlign: 'right' }}>Sales</th>
                            <th style={{ textAlign: 'right' }}>Cost</th>
                            <th style={{ textAlign: 'right' }}>Profit</th>
                          </tr>
                        </thead>
                        <tbody>
                          {p.sessions.map((x) => (
                            <tr key={`s${x.id}`}>
                              <td>{x.date}</td><td>{x.name}</td>
                              <td style={{ textAlign: 'right' }}>{formatCurrency(x.revenue)}</td>
                              <td style={{ textAlign: 'right' }}>−{formatCurrency(x.cost)}</td>
                              <td style={{ textAlign: 'right' }}>{formatCurrency(x.profit)}</td>
                            </tr>
                          ))}
                          {p.adjustments.map((a, i) => (
                            <tr key={`a${i}`}>
                              <td>{a.date}</td><td colSpan={3}>{a.label}{a.description ? ` — ${a.description}` : ''}</td>
                              <td style={{ textAlign: 'right' }}>{formatCurrency(a.amount)}</td>
                            </tr>
                          ))}
                          <tr style={{ fontWeight: 'bold' }}>
                            <td colSpan={4}>Earned this school year</td>
                            <td style={{ textAlign: 'right' }}>{formatCurrency(p.earned)}</td>
                          </tr>
                        </tbody>
                      </table>
                    </td>
                  </tr>
                )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'flex-end', marginTop: '12px' }}>
          <label style={{ fontSize: '12px' }}>
            Deposit date
            <input type="date" className="input" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label style={{ fontSize: '12px', flex: 1, minWidth: '200px' }}>
            Note (optional, e.g. deposit slip #)
            <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <button className="btn btn-primary" disabled={saving || total <= 0} onClick={() => save()}>
            {saving ? 'Saving...' : `Record deposit of ${formatCurrency(total)}`}
          </button>
        </div>
        <p style={{ fontSize: '12px', color: 'var(--color-text-subtle)', margin: '8px 0 0 0' }}>
          Amounts start at each program's waiting profit. Change them to match what you actually deposited.
          A past deposit with an earlier date doesn't change today's cash on hand.
        </p>
        {error && <div className="error-message" style={{ marginTop: '8px' }}>{error}</div>}
        {message && <div className="success-message" style={{ marginTop: '8px' }}>{message}</div>}
      </div>

      {deposits.length > 0 && (
        <div className="card">
          <h2 style={{ fontSize: '16px', color: 'var(--color-primary)', marginBottom: '12px' }}>Past deposits</h2>
          <table>
            <thead>
              <tr><th>Date</th><th>Programs</th><th style={{ textAlign: 'right' }}>Total</th><th>Note</th><th /></tr>
            </thead>
            <tbody>
              {deposits.map((d) => (
                <tr key={d.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{d.deposit_date}</td>
                  <td style={{ fontSize: '12px' }}>{d.items.map((i) => `${i.program_name} ${formatCurrency(i.amount)}`).join(', ')}</td>
                  <td style={{ textAlign: 'right' }}>{formatCurrency(d.total)}</td>
                  <td style={{ fontSize: '12px', color: 'var(--color-text-subtle)' }}>{d.notes || '—'}</td>
                  <td><button type="button" className="btn btn-small" onClick={() => undo(d)}>Undo</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default DepositsSection;
