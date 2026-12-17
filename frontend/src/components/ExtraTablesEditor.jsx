import React from 'react';
import { Plus, Trash2 } from 'lucide-react';

// Extra tables printed under "Your investment" (Phase 2 v4 #3): a server specification, a package table ... The rep types a title and the cells;
// "first row is a header" prints that row bold on a light background. Limits match backend/services/extraTablesService.js.
export const EXTRA_LIMITS = { tables: 5, cols: 8, rows: 40 };

const box = { border: '1px solid #e2e8f0', borderRadius: 8, padding: 10, marginBottom: 10, background: '#fff' };
const input = { width: '100%', boxSizing: 'border-box', padding: '6px 8px', border: '1px solid #cbd5e1', borderRadius: 6, fontSize: '0.84rem' };
const btn = { display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', border: '1px dashed #94a3b8', borderRadius: 6, background: '#fff', color: '#334155', fontSize: '0.78rem', cursor: 'pointer' };
const del = { ...btn, border: '1px solid #fecaca', background: '#fef2f2', color: '#ef4444', padding: '3px 8px', fontWeight: 700, fontSize: '0.9rem', lineHeight: 1.2 };

const blank = () => ({ title: '', header: true, rows: [['', ''], ['', '']] });

export default function ExtraTablesEditor({ tables, onChange }) {
  const list = Array.isArray(tables) ? tables : [];
  const setTable = (i, next) => onChange(list.map((t, n) => (n === i ? next : t)));
  const cols = t => (t.rows[0] || []).length;

  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: 2 }}>Extra tables (optional)</div>
      <div style={{ fontSize: '0.76rem', color: '#64748b', marginBottom: 8 }}>
        Printed after the investment table (for example a server specification). Type the text of each cell. Use the small × to remove a row or a column.
      </div>
      {list.map((t, i) => (
        <div key={i} style={box}>
          <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
            <input style={{ ...input, flex: 1, fontWeight: 600 }} placeholder="Table title, printed above the table (optional)" maxLength={200} value={t.title || ''} onChange={e => setTable(i, { ...t, title: e.target.value })} />
            <button type="button" style={del} title="Remove this whole table" onClick={() => onChange(list.filter((_, n) => n !== i))}><Trash2 size={14} /></button>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: '#475569', marginBottom: 6 }}>
            <input type="checkbox" checked={t.header === true} onChange={e => setTable(i, { ...t, header: e.target.checked })} /> The first row is a header (printed in bold)
          </label>
          <div style={{ overflowX: 'auto', paddingBottom: 4 }}>
            <table style={{ borderCollapse: 'separate', borderSpacing: 3, width: '100%' }}>
              <tbody>
                {t.rows.map((r, ri) => (
                  <tr key={ri}>
                    <td style={{ fontSize: '0.72rem', color: '#64748b', whiteSpace: 'nowrap', paddingRight: 4 }}>{t.header && ri === 0 ? 'Header' : `Row ${t.header ? ri : ri + 1}`}</td>
                    {r.map((c, ci) => (
                      <td key={ci} style={{ minWidth: 70 }}>
                        <input style={{ ...input, fontWeight: t.header && ri === 0 ? 700 : 400, background: t.header && ri === 0 ? '#eef3fb' : '#fff' }} maxLength={200} value={c} placeholder={`Column ${ci + 1}`}
                          onChange={e => setTable(i, { ...t, rows: t.rows.map((row, n) => (n === ri ? row.map((x, m) => (m === ci ? e.target.value : x)) : row)) })} />
                      </td>
                    ))}
                    <td style={{ width: 1 }}>
                      <button type="button" style={del} disabled={t.rows.length <= 1} title="Remove this row" onClick={() => setTable(i, { ...t, rows: t.rows.filter((_, n) => n !== ri) })}>×</button>
                    </td>
                  </tr>
                ))}
                <tr>
                  <td />
                  {(t.rows[0] || []).map((_, ci) => (
                    <td key={ci} style={{ textAlign: 'center' }}>
                      <button type="button" style={del} disabled={cols(t) <= 1} title={`Remove column ${ci + 1}`} onClick={() => setTable(i, { ...t, rows: t.rows.map(row => row.filter((_, m) => m !== ci)) })}>×</button>
                    </td>
                  ))}
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            <button type="button" style={btn} disabled={t.rows.length >= EXTRA_LIMITS.rows} onClick={() => setTable(i, { ...t, rows: [...t.rows, Array(cols(t)).fill('')] })}><Plus size={14} /> Add row</button>
            <button type="button" style={btn} disabled={cols(t) >= EXTRA_LIMITS.cols} onClick={() => setTable(i, { ...t, rows: t.rows.map(row => [...row, '']) })}><Plus size={14} /> Add column</button>
          </div>
        </div>
      ))}
      <button type="button" style={btn} disabled={list.length >= EXTRA_LIMITS.tables} onClick={() => onChange([...list, blank()])}><Plus size={14} /> Add table</button>
    </div>
  );
}
