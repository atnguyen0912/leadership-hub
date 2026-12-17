import React, { useEffect, useState } from 'react';

// Reminder: items sold that no receipt accounts for. Entering the receipt
// (Purchases > Enter Purchase) clears them. Server: utils/itemCosts.js
function ReceiptsNeededBanner({ onEnterReceipt, refreshKey }) {
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/purchases/receipts-needed')
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => { if (!cancelled) setItems(Array.isArray(data) ? data : []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [refreshKey]);

  if (items.length === 0) return null;
  const units = items.reduce((t, i) => t + i.receiptNeeded, 0);
  return (
    <div className="card" style={{ borderLeft: '4px solid var(--color-warning)', marginBottom: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <strong style={{ color: 'var(--color-warning)' }}>Receipts needed for {items.length} item{items.length === 1 ? '' : 's'}</strong>
          <div style={{ fontSize: '13px', color: 'var(--color-text-subtle)' }}>
            {units} units were sold that no receipt accounts for, so their cost is a guess and the purchaser can't be paid back for them.
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button type="button" className="btn btn-small" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show items'}</button>
          {onEnterReceipt && <button type="button" className="btn btn-small btn-primary" onClick={onEnterReceipt}>Enter a receipt</button>}
        </div>
      </div>
      {open && (
        <ul style={{ margin: '10px 0 0 18px', fontSize: '13px' }}>
          {items.map((i) => (
            <li key={i.id}>
              {i.name}: {i.receiptNeeded} sold without a receipt
              {i.lastReceiptDate ? ` (last receipt ${i.lastReceiptDate})` : ' (never had a receipt)'}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default ReceiptsNeededBanner;
