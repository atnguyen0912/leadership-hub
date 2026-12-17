import React, { useState, useEffect } from 'react';

// Past school years stay in the app (Hours Report and Session History can show
// any year), so nothing is deleted at year end. This page keeps backups:
// a full copy of the database you can download and keep somewhere safe.
function ArchiveSection() {
  const [backups, setBackups] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const fetchBackups = async () => {
    try {
      const res = await fetch('/api/admin/backups');
      if (res.ok) setBackups(await res.json());
    } catch { /* ignore */ }
  };

  useEffect(() => { fetchBackups(); }, []);

  const backUpNow = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch('/api/admin/backups', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Backup failed');
      setMessage(`Saved ${data.filename}`);
      fetchBackups();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  // A plain link can't send the sign-in header, so download through fetch
  const download = async (filename) => {
    setError('');
    const res = await fetch(`/api/admin/backups/${encodeURIComponent(filename)}`);
    if (!res.ok) { setError('Download failed'); return; }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="card">
      <h2 style={{ color: 'var(--color-primary)', marginBottom: '8px' }}>Past Years & Backups</h2>
      <p style={{ color: 'var(--color-text-subtle)', fontSize: '13px', marginTop: 0 }}>
        Past school years stay in the app: pick a year in the Hours Report, and Session History keeps every session.
        Nothing is deleted at year end. Back up at least once a year and download a copy to keep somewhere safe.
      </p>
      <button className="btn btn-primary" onClick={backUpNow} disabled={busy}>{busy ? 'Backing up...' : 'Back up now'}</button>
      {message && <div className="success-message" style={{ marginTop: '8px' }}>{message}</div>}
      {error && <div className="error-message" style={{ marginTop: '8px' }}>{error}</div>}

      <h3 style={{ margin: '20px 0 8px 0', fontSize: '15px' }}>Backups on the server</h3>
      {backups.length === 0 ? (
        <p style={{ color: 'var(--color-text-muted)', fontSize: '14px', margin: 0 }}>No backups yet.</p>
      ) : (
        <table>
          <thead><tr><th>File</th><th>Saved</th><th>Size</th><th /></tr></thead>
          <tbody>
            {backups.map((b) => (
              <tr key={b.filename}>
                <td style={{ fontSize: '13px' }}>{b.filename}</td>
                <td style={{ fontSize: '13px' }}>{new Date(b.created).toLocaleString()}</td>
                <td style={{ fontSize: '13px' }}>{b.sizeFormatted}</td>
                <td><button type="button" className="btn btn-small" onClick={() => download(b.filename)}>Download</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export default ArchiveSection;
