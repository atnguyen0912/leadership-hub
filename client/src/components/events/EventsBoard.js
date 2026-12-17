import React, { useCallback, useEffect, useMemo, useState } from 'react';

// Spirit Week and Concessions events (server: routes/events.js).
// Students sign up for shifts; leads of the matching type create events
// (admin approves), raise caps and mark attendance, which logs hours.

const TYPES = [
  { value: 'spirit_week', label: 'Spirit Week' },
  { value: 'concessions', label: 'Concessions' }
];
const typeLabel = (v) => (TYPES.find((t) => t.value === v) || {}).label || v;

const fmtTime = (t) => {
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const fmtDate = (d) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

async function call(url, method = 'GET', body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}

const emptyShift = (date = '') => ({ date, timeIn: '16:00', timeOut: '19:00', capacity: 4, label: '' });

function CreateEvent({ allowedTypes, onCreated, onCancel }) {
  const [form, setForm] = useState({ name: '', description: '', eventType: allowedTypes[0] });
  const [shifts, setShifts] = useState([emptyShift()]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const setShift = (i, field, value) => setShifts((list) => list.map((s, j) => (j === i ? { ...s, [field]: value } : s)));

  // Spirit week: one shift per school day between two dates, same times
  const fillDays = () => {
    const first = shifts[0];
    const end = window.prompt('Add a shift for each weekday through which date? (YYYY-MM-DD)', first.date);
    if (!end || !first.date) return;
    const out = [];
    for (let d = new Date(`${first.date}T00:00:00`); d <= new Date(`${end}T00:00:00`) && out.length < 31; d.setDate(d.getDate() + 1)) {
      if (d.getDay() === 0 || d.getDay() === 6) continue;
      out.push({ ...first, date: d.toLocaleDateString('en-CA'), label: d.toLocaleDateString(undefined, { weekday: 'long' }) });
    }
    if (out.length) setShifts(out);
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const r = await call('/api/events', 'POST', { ...form, shifts });
      onCreated(r.status === 'pending' ? 'Event created. An admin needs to approve it before students can sign up.' : 'Event created and open for sign-up.');
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card">
      <h2 style={{ fontSize: '18px', color: 'var(--color-primary)', marginTop: 0 }}>New event</h2>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <input className="input" style={{ flex: 2, minWidth: '200px' }} placeholder="Name, e.g. Football vs. Lincoln" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <select className="input" style={{ flex: 1, minWidth: '150px' }} value={form.eventType} onChange={(e) => setForm({ ...form, eventType: e.target.value })} disabled={allowedTypes.length === 1}>
          {allowedTypes.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
        </select>
      </div>
      <textarea className="input" style={{ marginTop: '8px' }} rows={2} placeholder="Details (optional)" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />

      <h3 style={{ fontSize: '14px', margin: '12px 0 6px 0' }}>Shifts</h3>
      {shifts.map((s, i) => (
        <div key={i} style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '6px' }}>
          <input type="date" className="input" style={{ width: '150px' }} value={s.date} onChange={(e) => setShift(i, 'date', e.target.value)} />
          <input type="time" className="input" style={{ width: '120px' }} value={s.timeIn} onChange={(e) => setShift(i, 'timeIn', e.target.value)} />
          <span>to</span>
          <input type="time" className="input" style={{ width: '120px' }} value={s.timeOut} onChange={(e) => setShift(i, 'timeOut', e.target.value)} />
          <label style={{ fontSize: '12px' }}>Cap <input type="number" min="1" className="input" style={{ width: '64px' }} value={s.capacity} onChange={(e) => setShift(i, 'capacity', e.target.value)} /></label>
          <input className="input" style={{ width: '150px' }} placeholder="Label (optional)" value={s.label} onChange={(e) => setShift(i, 'label', e.target.value)} />
          {shifts.length > 1 && <button type="button" className="btn btn-small" onClick={() => setShifts(shifts.filter((_, j) => j !== i))}>Remove</button>}
        </div>
      ))}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-small" onClick={() => setShifts([...shifts, { ...shifts[shifts.length - 1] }])}>+ Add shift</button>
        {form.eventType === 'spirit_week' && <button type="button" className="btn btn-small" onClick={fillDays}>One shift per weekday…</button>}
      </div>
      {error && <div className="error-message" style={{ marginTop: '8px' }}>{error}</div>}
      <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving...' : 'Create event'}</button>
      </div>
    </div>
  );
}

function ShiftRow({ shift, event, today, isStudent, students, act }) {
  const [walkIn, setWalkIn] = useState('');
  const past = shift.date < today;
  const canAttend = event.canManage && event.status === 'approved' && shift.date <= today;
  const spotsLeft = shift.capacity - shift.taken;

  return (
    <div style={{ padding: '8px 0', borderTop: '1px solid var(--color-border)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        <div>
          <strong>{fmtDate(shift.date)}</strong> · {fmtTime(shift.timeIn)}–{fmtTime(shift.timeOut)}
          {shift.label && <span style={{ color: 'var(--color-text-subtle)' }}> · {shift.label}</span>}
          <div style={{ fontSize: '12px', color: shift.full ? 'var(--color-warning)' : 'var(--color-text-subtle)' }}>
            {shift.taken}/{shift.capacity} signed up{shift.full ? ' · full' : ` · ${spotsLeft} open`}
          </div>
        </div>
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
          {isStudent && event.status === 'approved' && !past && (
            shift.mine
              ? (shift.mine.attended === 1
                ? <span style={{ color: 'var(--color-primary)', fontSize: '13px' }}>✓ Hours logged</span>
                : <button type="button" className="btn btn-small" onClick={() => act(`/api/events/shifts/${shift.id}/signup`, 'DELETE', null, 'Dropped the shift')}>Drop</button>)
              : <button type="button" className="btn btn-small btn-primary" disabled={shift.full} onClick={() => act(`/api/events/shifts/${shift.id}/signup`, 'POST', null, "You're signed up")}>{shift.full ? 'Full' : 'Sign up'}</button>
          )}
          {isStudent && shift.mine && past && (
            <span style={{ fontSize: '13px', color: shift.mine.attended === 1 ? 'var(--color-primary)' : 'var(--color-text-subtle)' }}>
              {shift.mine.attended === 1 ? '✓ Hours logged' : shift.mine.attended === 0 ? 'Marked absent' : 'Waiting for a manager to confirm'}
            </span>
          )}
          {event.canManage && event.status !== 'cancelled' && (
            <>
              <button type="button" className="btn btn-small" title="Add one more spot" onClick={() => act(`/api/events/shifts/${shift.id}`, 'PUT', { capacity: shift.capacity + 1 }, 'Added a spot')}>+1 spot</button>
              {shift.taken === 0 && event.shifts.length > 1 && (
                <button type="button" className="btn btn-small" onClick={() => act(`/api/events/shifts/${shift.id}`, 'DELETE', null, 'Shift removed')}>Remove</button>
              )}
            </>
          )}
        </div>
      </div>

      {event.canManage && shift.roster && (
        <div style={{ marginTop: '6px', fontSize: '13px' }}>
          {shift.roster.length === 0 && <span style={{ color: 'var(--color-text-subtle)' }}>Nobody yet</span>}
          {shift.roster.map((r) => (
            <label key={r.studentId} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', marginRight: '14px' }}>
              {canAttend && (
                <input
                  type="checkbox"
                  checked={r.attended === 1}
                  onChange={(e) => act(`/api/events/shifts/${shift.id}/attendance`, 'POST', { studentId: r.studentId, attended: e.target.checked },
                    e.target.checked ? `Logged hours for ${r.name}` : `Removed hours for ${r.name}`)}
                />
              )}
              {r.name}{!canAttend && r.attended === 1 ? ' ✓' : ''}
            </label>
          ))}
          {canAttend && (
            <span style={{ display: 'inline-flex', gap: '4px', alignItems: 'center' }}>
              <select className="input" style={{ width: '170px', padding: '2px 4px', fontSize: '12px' }} value={walkIn} onChange={(e) => setWalkIn(e.target.value)}>
                <option value="">Add a walk-in…</option>
                {students.filter((s) => !shift.roster.some((r) => r.studentId === s.studentId)).map((s) => <option key={s.studentId} value={s.studentId}>{s.name}</option>)}
              </select>
              <button type="button" className="btn btn-small" disabled={!walkIn} onClick={() => { act(`/api/events/shifts/${shift.id}/attendance`, 'POST', { studentId: walkIn, attended: true }, 'Walk-in added and hours logged'); setWalkIn(''); }}>Add</button>
            </span>
          )}
          {canAttend && <div style={{ fontSize: '11px', color: 'var(--color-text-subtle)', marginTop: '2px' }}>Tick who showed up: their hours are logged right away. Untick to remove them.</div>}
        </div>
      )}
    </div>
  );
}

function EventCard({ event, today, isStudent, isAdmin, students, act }) {
  const [adding, setAdding] = useState(false);
  const [shift, setShift] = useState(emptyShift());
  const badge = {
    pending: ['Waiting for approval', 'var(--color-warning)'],
    approved: ['Open', 'var(--color-primary)'],
    cancelled: ['Cancelled', 'var(--color-danger)']
  }[event.status] || [event.status, 'var(--color-text-subtle)'];

  return (
    <div className="card" style={{ opacity: event.status === 'cancelled' ? 0.6 : 1 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <div>
          <span style={{ fontSize: '11px', fontWeight: 600, color: event.eventType === 'spirit_week' ? '#f59e0b' : '#22c55e' }}>{event.typeLabel.toUpperCase()}</span>
          <h3 style={{ margin: '2px 0', fontSize: '17px' }}>{event.name}</h3>
          {event.description && <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-subtle)' }}>{event.description}</p>}
          {event.canManage && <p style={{ margin: '2px 0 0 0', fontSize: '11px', color: 'var(--color-text-subtle)' }}>Created by {event.createdByName || event.createdBy}</p>}
        </div>
        <div style={{ textAlign: 'right' }}>
          <span style={{ fontSize: '12px', fontWeight: 600, color: badge[1] }}>{badge[0]}</span>
          <div style={{ display: 'flex', gap: '6px', marginTop: '4px', justifyContent: 'flex-end' }}>
            {isAdmin && event.status === 'pending' && (
              <>
                <button type="button" className="btn btn-small btn-primary" onClick={() => act(`/api/events/${event.id}/approve`, 'POST', null, 'Approved: students can sign up now')}>Approve</button>
                <button type="button" className="btn btn-small" onClick={() => window.confirm('Reject this event?') && act(`/api/events/${event.id}/reject`, 'POST', null, 'Rejected')}>Reject</button>
              </>
            )}
            {event.canManage && event.status !== 'cancelled' && (
              <button type="button" className="btn btn-small" onClick={() => window.confirm(`Cancel ${event.name}?`) && act(`/api/events/${event.id}/cancel`, 'POST', null, 'Event cancelled')}>Cancel event</button>
            )}
          </div>
        </div>
      </div>
      {event.shifts.map((s) => (
        <ShiftRow key={s.id} shift={s} event={event} today={today} isStudent={isStudent} students={students} act={act} />
      ))}
      {event.canManage && event.status !== 'cancelled' && (
        adding ? (
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', paddingTop: '8px', borderTop: '1px solid var(--color-border)' }}>
            <input type="date" className="input" style={{ width: '150px' }} value={shift.date} onChange={(e) => setShift({ ...shift, date: e.target.value })} />
            <input type="time" className="input" style={{ width: '120px' }} value={shift.timeIn} onChange={(e) => setShift({ ...shift, timeIn: e.target.value })} />
            <input type="time" className="input" style={{ width: '120px' }} value={shift.timeOut} onChange={(e) => setShift({ ...shift, timeOut: e.target.value })} />
            <label style={{ fontSize: '12px' }}>Cap <input type="number" min="1" className="input" style={{ width: '64px' }} value={shift.capacity} onChange={(e) => setShift({ ...shift, capacity: e.target.value })} /></label>
            <input className="input" style={{ width: '140px' }} placeholder="Label (optional)" value={shift.label} onChange={(e) => setShift({ ...shift, label: e.target.value })} />
            <button type="button" className="btn btn-small btn-primary" onClick={async () => { if (await act(`/api/events/${event.id}/shifts`, 'POST', shift, 'Shift added')) { setAdding(false); setShift(emptyShift()); } }}>Add</button>
            <button type="button" className="btn btn-small" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        ) : (
          <button type="button" className="btn btn-small" style={{ marginTop: '8px' }} onClick={() => setAdding(true)}>+ Add shift</button>
        )
      )}
    </div>
  );
}

function EventsBoard({ isStudent }) {
  const [data, setData] = useState(null);
  const [students, setStudents] = useState([]);
  const [filter, setFilter] = useState('all');
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await call('/api/events');
      setData(d);
      if ((d.isAdmin || d.leadType) && students.length === 0) {
        call('/api/events/students').then(setStudents).catch(() => {});
      }
    } catch (e) {
      setError(e.message);
    }
  }, [students.length]);

  useEffect(() => { load(); }, [load]);

  const act = async (url, method, body, done) => {
    setError('');
    setMessage('');
    try {
      await call(url, method, body);
      setMessage(done);
      await load();
      return true;
    } catch (e) {
      setError(e.message);
      await load();
      return false;
    }
  };

  const allowedTypes = useMemo(() => {
    if (!data) return [];
    if (data.isAdmin) return TYPES.map((t) => t.value);
    return TYPES.map((t) => t.value).filter((t) => t === data.leadType);
  }, [data]);

  if (!data) return <div className="card">{error ? <div className="error-message">{error}</div> : 'Loading events...'}</div>;

  const shown = data.events.filter((e) => filter === 'all' || e.eventType === filter);
  const upcoming = shown.filter((e) => e.endDate >= data.today && e.status !== 'cancelled');
  const needsAttendanceIds = new Set(shown.filter((e) => e.canManage && e.status === 'approved' && e.endDate < data.today &&
    e.shifts.some((s) => (s.roster || []).some((r) => r.attended === null))).map((e) => e.id));
  const pending = upcoming.filter((e) => e.status === 'pending');
  const open = upcoming.filter((e) => e.status === 'approved' && !needsAttendanceIds.has(e.id));
  // Managers: shifts that happened with sign-ups nobody has confirmed yet
  // (events still running stay under Upcoming, where today's shifts can be ticked)
  const needsAttendance = shown.filter((e) => needsAttendanceIds.has(e.id));
  const past = shown.filter((e) => (e.endDate < data.today || e.status === 'cancelled') && !needsAttendance.includes(e)).reverse();
  const myShifts = isStudent
    ? data.events.flatMap((e) => e.shifts.filter((s) => s.mine).map((s) => ({ ...s, event: e })))
    : [];
  const managerNote = data.leadType ? `You're a ${typeLabel(data.leadType)} lead: you can create ${typeLabel(data.leadType)} events and take attendance.` : null;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <h1 className="page-title" style={{ margin: 0 }}>Events</h1>
        {allowedTypes.length > 0 && !creating && <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>+ New event</button>}
      </div>
      {managerNote && <p style={{ fontSize: '13px', color: 'var(--color-text-subtle)' }}>{managerNote}</p>}
      <div style={{ display: 'flex', gap: '6px', margin: '12px 0' }}>
        {[['all', 'All'], ...TYPES.map((t) => [t.value, t.label])].map(([v, l]) => (
          <button key={v} type="button" className={`btn btn-small ${filter === v ? 'btn-primary' : ''}`} onClick={() => setFilter(v)}>{l}</button>
        ))}
      </div>
      {message && <div className="success-message" style={{ marginBottom: '8px' }}>{message}</div>}
      {error && <div className="error-message" style={{ marginBottom: '8px' }}>{error}</div>}

      {creating && (
        <CreateEvent
          allowedTypes={allowedTypes}
          onCancel={() => setCreating(false)}
          onCreated={(msg) => { setCreating(false); setMessage(msg); load(); }}
        />
      )}

      {myShifts.length > 0 && (
        <div className="card">
          <h2 style={{ fontSize: '16px', color: 'var(--color-primary)', marginTop: 0 }}>My shifts</h2>
          {myShifts.map((s) => (
            <div key={s.id} style={{ fontSize: '14px', padding: '3px 0' }}>
              {fmtDate(s.date)} · {fmtTime(s.timeIn)}–{fmtTime(s.timeOut)} · {s.event.name}
              <span style={{ marginLeft: '8px', fontSize: '12px', color: s.mine.attended === 1 ? 'var(--color-primary)' : 'var(--color-text-subtle)' }}>
                {s.mine.attended === 1 ? '✓ hours logged' : s.mine.attended === 0 ? 'marked absent' : s.date < data.today ? 'waiting for confirmation' : 'signed up'}
              </span>
            </div>
          ))}
        </div>
      )}

      {needsAttendance.length > 0 && <h2 style={{ fontSize: '16px', color: 'var(--color-warning)' }}>Needs attendance</h2>}
      {needsAttendance.map((e) => <EventCard key={`a${e.id}`} event={e} today={data.today} isStudent={isStudent} isAdmin={data.isAdmin} students={students} act={act} />)}

      {pending.length > 0 && <h2 style={{ fontSize: '16px' }}>Waiting for approval</h2>}
      {pending.map((e) => <EventCard key={e.id} event={e} today={data.today} isStudent={isStudent} isAdmin={data.isAdmin} students={students} act={act} />)}

      <h2 style={{ fontSize: '16px' }}>Upcoming</h2>
      {open.length === 0 && <div className="card" style={{ color: 'var(--color-text-subtle)' }}>No upcoming events right now.</div>}
      {open.map((e) => <EventCard key={e.id} event={e} today={data.today} isStudent={isStudent} isAdmin={data.isAdmin} students={students} act={act} />)}

      {past.length > 0 && (
        <details style={{ marginTop: '16px' }}>
          <summary style={{ cursor: 'pointer', fontSize: '16px', fontWeight: 600 }}>Past events this school year ({past.length})</summary>
          {past.map((e) => <EventCard key={e.id} event={e} today={data.today} isStudent={isStudent} isAdmin={data.isAdmin} students={students} act={act} />)}
        </details>
      )}
    </div>
  );
}

export default EventsBoard;
