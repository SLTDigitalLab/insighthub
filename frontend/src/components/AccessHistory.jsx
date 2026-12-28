import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { RefreshCw } from 'lucide-react';

// Admin Portal, "Access History" tab: who changed whose access, newest first (the backend keeps the latest 500 for this list).
const th = { padding: '0.85rem 1.25rem', fontWeight: 700 };
const td = { padding: '0.85rem 1.25rem', verticalAlign: 'top' };
const input = { padding: '0.55rem 0.85rem', fontSize: '0.85rem', border: '1px solid #cbd5e1', borderRadius: '0.6rem', background: '#fff', color: '#334155' };

const textOf = e => [e.by, e.user.name, e.user.email, ...e.changes.flatMap(c => [c.field, c.from, c.to])].join(' ').toLowerCase();

export default function AccessHistory() {
  const [entries, setEntries] = useState(null); // null while the first load is running
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    try {
      const email = (localStorage.getItem('userEmail') || '').toLowerCase().trim();
      const res = await axios.get('/api/admin/access-history', { headers: { 'x-user-email': email } });
      setEntries(res.data.entries || []);
      setError('');
    } catch (err) {
      setError((err.response && err.response.data && err.response.data.error) || 'Could not load the access history.');
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = (entries || []).filter(e => textOf(e).includes(search.trim().toLowerCase()));
  const message = error || (!entries ? 'Loading...' : !entries.length ? 'No changes yet. Changes made from now on are listed here.' : !shown.length ? 'No changes match your search.' : '');

  return (
    <>
      <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '1rem' }}>
        <input type="text" aria-label="Search the access history" placeholder="Search by person or change..." value={search} onChange={e => setSearch(e.target.value)} style={{ ...input, width: 280 }} />
        <button type="button" onClick={load} title="Refresh the history" aria-label="Refresh the history" style={{ ...input, cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}><RefreshCw size={14} /></button>
      </div>
      <div style={{ background: '#fff', borderRadius: '1rem', border: '1px solid #e2e8f0', boxShadow: '0 4px 12px rgba(0,0,0,0.03)', overflowX: 'auto' }}>
        <table style={{ width: '100%', minWidth: 720, borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
          <thead>
            <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
              <th style={th}>When</th><th style={th}>User</th><th style={th}>What changed</th><th style={th}>Changed by</th>
            </tr>
          </thead>
          <tbody>
            {message && <tr><td colSpan={4} style={{ padding: '2.5rem 1rem', textAlign: 'center', color: error ? '#dc2626' : '#64748b' }}>{message}</td></tr>}
            {!error && shown.map((e, i) => (
              <tr key={`${e.at} ${e.user.id} ${i}`} style={{ borderBottom: '1px solid #f1f5f9' }}>
                <td style={{ ...td, whiteSpace: 'nowrap', color: '#475569' }}>{new Date(e.at).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                <td style={td}><div style={{ fontWeight: 700 }}>{e.user.name}</div><div style={{ color: '#64748b', fontSize: '0.78rem' }}>{e.user.email}</div></td>
                <td style={td}>
                  {e.changes.map(c => (
                    <div key={c.field}><strong>{c.field}:</strong> {c.from || 'none'} → {c.to || 'none'}</div>
                  ))}
                </td>
                <td style={{ ...td, color: '#475569' }}>{e.by}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
