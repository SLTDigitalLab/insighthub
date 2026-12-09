import React, { useEffect, useState } from 'react';
import axios from 'axios';
import * as XLSX from 'xlsx';
import { Download, Loader2, AlertCircle, FileSpreadsheet, FileText, X } from 'lucide-react';
import { DATE_FORMAT, reportAoa, dayRange, reportFileName } from '../utils/proposalReport';
import { buildReportPdf } from '../utils/proposalReportPdf';

// Admin-only bar on the Generated Proposals archive: pick a date range and export the proposals generated in it in the client's
// report format. The server checks the admin role again (GET /api/proposals/report).

const pad = n => String(n).padStart(2, '0');
const dayOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const PRESETS = [
  { label: 'This Month', range: t => [new Date(t.getFullYear(), t.getMonth(), 1), t] },
  { label: 'Last Month', range: t => [new Date(t.getFullYear(), t.getMonth() - 1, 1), new Date(t.getFullYear(), t.getMonth(), 0)] },
  { label: 'This Quarter', range: t => [new Date(t.getFullYear(), Math.floor(t.getMonth() / 3) * 3, 1), t] },
  { label: 'This Year', range: t => [new Date(t.getFullYear(), 0, 1), t] }
];

const inputStyle = { padding: '7px 10px', fontSize: '0.85rem', border: '1px solid #cbd5e1', borderRadius: 8, outline: 'none', background: '#ffffff', color: '#334155' };
const labelStyle = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.75rem', fontWeight: 700, color: '#475569' };

function writeReport(rows, fromDay, toDay) {
  const ws = XLSX.utils.aoa_to_sheet(reportAoa(rows));
  // the two date columns (G, H) hold Excel date serials: show them as dates
  for (let r = 1; r <= rows.length; r++) {
    ['G', 'H'].forEach(col => { const c = ws[`${col}${r + 1}`]; if (c && c.t === 'n') c.z = DATE_FORMAT; });
  }
  ws['!cols'] = [36, 18, 12, 30, 30, 18, 14, 18, 22].map(wch => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Proposal Report');
  XLSX.writeFile(wb, reportFileName(fromDay, toDay));
}

function writeReportPdf(rows, fromDay, toDay) {
  buildReportPdf(rows, fromDay, toDay).save(reportFileName(fromDay, toDay, 'pdf'));
}

export default function ProposalReportPanel({ onClose }) {
  const today = new Date();
  const [fromDay, setFromDay] = useState(dayOf(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [toDay, setToDay] = useState(dayOf(today));
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const email = (localStorage.getItem('userEmail') || '').toLowerCase().trim();
    setLoading(true);
    setError('');
    axios.get('/api/proposals/report', { params: dayRange(fromDay, toDay), headers: { 'x-user-email': email }, timeout: 60000 })
      .then(res => { if (!cancelled) setRows(res.data.rows || []); })
      .catch(err => { if (!cancelled) { setRows([]); setError((err.response && err.response.data && err.response.data.error) || err.message); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [fromDay, toDay]);

  const badRange = fromDay && toDay && fromDay > toDay;
  const disabled = loading || !rows.length || badRange;

  return (
    <div style={{ background: '#ffffff', padding: '16px 20px', borderRadius: 12, border: '1px solid #bfdbfe', boxShadow: '0 4px 12px rgba(0,0,0,0.03)', marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <FileSpreadsheet size={18} color="#0284c7" />
          <span style={{ fontWeight: 800, color: '#0B2A6F', fontSize: '0.95rem' }}>Export Proposal Report</span>
          <span style={{ color: '#64748b', fontSize: '0.8rem' }}>proposals generated in the chosen dates</span>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} title="Close" style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#64748b', display: 'flex' }}>
            <X size={18} />
          </button>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
        <label style={labelStyle}>
          From
          <input type="date" value={fromDay} max={toDay || undefined} onChange={e => setFromDay(e.target.value)} style={inputStyle} />
        </label>
        <label style={labelStyle}>
          To
          <input type="date" value={toDay} min={fromDay || undefined} onChange={e => setToDay(e.target.value)} style={inputStyle} />
        </label>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {PRESETS.map(p => (
            <button key={p.label} type="button"
              onClick={() => { const [f, t] = p.range(new Date()); setFromDay(dayOf(f)); setToDay(dayOf(t)); }}
              style={{ padding: '7px 11px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#334155', fontWeight: 600, fontSize: '0.8rem', cursor: 'pointer' }}>
              {p.label}
            </button>
          ))}
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: 6 }}>
            {loading ? <><Loader2 size={14} className="spin" /> Loading…</> : badRange ? 'From is after To' : `${rows.length} proposal${rows.length === 1 ? '' : 's'}`}
          </span>
          <button type="button" onClick={() => writeReport(rows, fromDay, toDay)} disabled={disabled}
            style={{
              padding: '8px 16px', borderRadius: 8, border: 'none', background: disabled ? '#94a3b8' : '#0284c7', color: '#ffffff',
              fontWeight: 700, fontSize: '0.85rem', cursor: disabled ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: 6
            }}>
            <Download size={15} /> Export to Excel
          </button>
          <button type="button" onClick={() => writeReportPdf(rows, fromDay, toDay)} disabled={disabled}
            style={{
              padding: '8px 16px', borderRadius: 8, border: disabled ? '1px solid #cbd5e1' : '1px solid #0284c7', background: '#ffffff',
              color: disabled ? '#94a3b8' : '#0284c7', fontWeight: 700, fontSize: '0.85rem', cursor: disabled ? 'not-allowed' : 'pointer',
              display: 'flex', alignItems: 'center', gap: 6
            }}>
            <FileText size={15} /> Export to PDF
          </button>
        </div>
      </div>

      {error && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderRadius: 8, background: '#fef2f2', color: '#b91c1c', fontSize: '0.85rem', marginTop: 12 }}>
          <AlertCircle size={16} /> {error}
        </div>
      )}
    </div>
  );
}
