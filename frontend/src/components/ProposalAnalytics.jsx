import React, { useEffect, useState } from 'react';
import axios from 'axios';
import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line, PieChart, Pie, XAxis, YAxis, CartesianGrid, Tooltip, Legend, Cell, LabelList
} from 'recharts';
import { AlertCircle, Loader2, FileText, Send, RotateCcw, CheckCircle2, Flag, XCircle, Clock, Percent } from 'lucide-react';
import { DATE_PRESETS, dayOf, dayRange } from '../utils/proposalReport';

// Analytics tab of the Proposal Hub (the proposals the signed-in user may see): what happened to the proposals generated in a date range.
// The numbers come from GET /api/proposals/stats (backend/services/proposalStatsService.js), which only counts the proposals the caller may see.
// Colours: one series = slot 1 blue; the monthly chart's two series = blue + orange (validated pair, with visible count labels because the
// orange is under 3:1 on white); the funnel = an ordinal blue ramp (validated, light end 2.06:1); the donuts = categorical slots in fixed
// order, each slice keeping its own colour whatever else is empty (validated adjacent and around the ring; several slots are under 3:1 on
// white, so every donut has a legend with the count and share beside each colour). Every card has a data table.

const C = {
  text: '#191919', text2: '#666666', grid: '#ececec', surface: '#ffffff',
  series1: '#257de0', series2: '#f47230',
  funnel: ['#84b9f3', '#519ced', '#257de0', '#1b64be', '#0f4a96'],
  slots: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17']
};

// Donut slices: the status donut folds Revised + Revised & Sent into one "In revision" slice (6 slices, not 7)
const STATUS_SLICES = [
  { name: 'Draft', of: ['Draft'] },
  { name: 'Sent', of: ['Sent'] },
  { name: 'In revision', of: ['Revised', 'Revised & Sent'] },
  { name: 'Confirmed', of: ['Confirmed'] },
  { name: 'Completed', of: ['Completed'] },
  { name: 'Rejected', of: ['Rejected'] }
].map((s, i) => ({ ...s, color: C.slots[i] }));
const TYPE_COLORS = { product: C.slots[0], solution: C.slots[1], productSolution: C.slots[2] };

const pct = v => (v === null || v === undefined ? '—' : `${v}%`);
const monthLabel = m => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }); };

const card = { background: '#ffffff', borderRadius: 12, border: '1px solid #e2e8f0', padding: '18px 20px', boxShadow: '0 1px 3px rgba(0,0,0,0.03)', minWidth: 0 };
const axisTick = { fill: C.text2, fontSize: 12 };
const inputStyle = { padding: '7px 10px', fontSize: '0.85rem', border: '1px solid #cbd5e1', borderRadius: 8, outline: 'none', background: '#ffffff', color: '#334155' };

function TipBox({ active, payload, label, format }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 10px', boxShadow: '0 4px 12px rgba(0,0,0,0.08)', fontSize: 12, color: C.text }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>{label}</div>
      {payload.map(p => (
        <div key={p.dataKey} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 8, height: 8, borderRadius: 2, background: p.color || p.fill }} />
          <span style={{ color: C.text2 }}>{p.name}</span>
          <span style={{ fontWeight: 700, marginLeft: 'auto', paddingLeft: 10 }}>{format ? format(p.value, p.payload) : p.value}</span>
        </div>
      ))}
    </div>
  );
}

// A chart card with a title, a one-line note, the chart and a "View data" table
function Card({ title, note, children, table }) {
  return (
    <section style={card}>
      <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 800, color: '#0B2A6F' }}>{title}</h3>
      {note && <p style={{ margin: '3px 0 12px', fontSize: '0.78rem', color: C.text2 }}>{note}</p>}
      {children}
      {table && (
        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: 'pointer', fontSize: '0.78rem', color: '#0369a1', fontWeight: 600 }}>View data</summary>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', marginTop: 8, color: C.text }}>
            <thead><tr>{table.head.map(h => <th key={h} style={{ textAlign: 'left', padding: '5px 6px', borderBottom: '1px solid #e2e8f0', color: C.text2, fontWeight: 600 }}>{h}</th>)}</tr></thead>
            <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} style={{ padding: '5px 6px', borderBottom: '1px solid #f1f5f9' }}>{v}</td>)}</tr>)}</tbody>
          </table>
        </details>
      )}
    </section>
  );
}

function Tile({ icon: Icon, label, value, sub, hero }) {
  return (
    <div style={{ ...card, padding: '14px 16px', ...(hero ? { background: '#f0f7ff', borderColor: '#bfdbfe' } : {}) }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: C.text2, fontSize: '0.78rem', fontWeight: 600 }}>
        <Icon size={14} color="#0369a1" /> {label}
      </div>
      <div style={{ fontSize: hero ? '1.9rem' : '1.6rem', fontWeight: 800, color: hero ? '#0B2A6F' : C.text, marginTop: 4, lineHeight: 1.1 }}>{value}</div>
      {sub && <div style={{ fontSize: '0.75rem', color: C.text2, marginTop: 3 }}>{sub}</div>}
    </div>
  );
}

// A donut with the total in the middle and a legend (colour, name, count, share) beside it. Empty slices are left out of the ring but stay in
// the legend; each slice keeps the colour of its entity.
function Donut({ data, totalLabel }) {
  const total = data.reduce((n, d) => n + d.value, 0);
  const share = v => (total ? `${Math.round((v / total) * 1000) / 10}%` : '0%');
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
      <div style={{ position: 'relative', width: 200, height: 200, flexShrink: 0 }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Tooltip content={<TipBox format={v => `${v} (${share(v)})`} />} />
            <Pie data={data.filter(d => d.value > 0)} dataKey="value" nameKey="name" innerRadius={62} outerRadius={92} startAngle={90} endAngle={-270}
              stroke={C.surface} strokeWidth={2} isAnimationActive={false}>
              {data.filter(d => d.value > 0).map(d => <Cell key={d.name} fill={d.color} />)}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
          <div style={{ fontSize: '1.6rem', fontWeight: 800, color: C.text, lineHeight: 1 }}>{total}</div>
          <div style={{ fontSize: '0.75rem', color: C.text2, marginTop: 3 }}>{totalLabel}</div>
        </div>
      </div>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, flex: 1, minWidth: 170, display: 'grid', gap: 8 }}>
        {data.map(d => (
          <li key={d.name} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', color: C.text }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: d.color, flexShrink: 0 }} />
            <span style={{ color: d.value ? C.text : C.text2 }}>{d.name}</span>
            <span style={{ marginLeft: 'auto', fontWeight: 700 }}>{d.value}</span>
            <span style={{ width: 52, textAlign: 'right', color: C.text2 }}>{share(d.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const Empty = ({ text = 'No proposals in these dates.' }) => (
  <div style={{ height: 180, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.text2, fontSize: '0.85rem' }}>{text}</div>
);

// Horizontal bars, one colour per bar from `colors` (or slot 1), value label at the end
function HBars({ data, dataKey, name, colors, label, height, format, domainMax }) {
  return (
    <ResponsiveContainer width="100%" height={height || Math.max(150, data.length * 40 + 20)}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 96, bottom: 0, left: 0 }} barCategoryGap={8}>
        <CartesianGrid horizontal={false} stroke={C.grid} />
        <XAxis type="number" hide domain={[0, domainMax || 'auto']} allowDecimals={false} />
        <YAxis type="category" dataKey="name" width={118} tick={axisTick} axisLine={false} tickLine={false} />
        <Tooltip cursor={{ fill: 'rgba(37,125,224,0.06)' }} content={<TipBox format={format} />} />
        <Bar dataKey={dataKey} name={name} radius={[0, 4, 4, 0]} maxBarSize={24} isAnimationActive={false}>
          {data.map((d, i) => <Cell key={d.name} fill={colors ? colors[i % colors.length] : C.series1} />)}
          <LabelList dataKey={label || dataKey} position="right" style={{ fill: C.text, fontSize: 12, fontWeight: 600 }} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export default function ProposalAnalytics() {
  const today = new Date();
  const [fromDay, setFromDay] = useState(dayOf(new Date(today.getFullYear(), 0, 1)));
  const [toDay, setToDay] = useState(dayOf(today));
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [subPick, setSubPick] = useState('SME');

  useEffect(() => {
    let cancelled = false;
    const email = (localStorage.getItem('userEmail') || '').toLowerCase().trim();
    setLoading(true);
    setError('');
    axios.get('/api/proposals/stats', {
      params: { ...dayRange(fromDay, toDay), tzOffset: new Date().getTimezoneOffset() }, headers: { 'x-user-email': email }, timeout: 60000
    })
      .then(res => { if (!cancelled) setStats(res.data); })
      .catch(err => { if (!cancelled) { setStats(null); setError((err.response && err.response.data && err.response.data.error) || err.message); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [fromDay, toDay]);

  const t = stats && stats.totals;
  const none = !t || t.generated === 0;

  const funnel = t ? [
    { name: 'Sent', value: t.sent },
    { name: 'Revised (1st)', value: t.revised1 },
    { name: 'Revised (2nd)', value: t.revised2 },
    { name: 'Confirmed', value: t.confirmed },
    { name: 'Completed', value: t.completed }
  ].map(d => ({ ...d, label: t.sent ? `${d.value} · ${Math.round((d.value / t.sent) * 1000) / 10}%` : String(d.value) })) : [];

  const byType = stats ? stats.byType.map(x => ({ ...x, name: x.label, rate: x.confirmationRate || 0, label: x.sent ? `${x.confirmed}/${x.sent} · ${pct(x.confirmationRate)}` : 'none sent' })) : [];
  const statusCount = s => (stats ? stats.byStatus.filter(x => x.status === s).reduce((n, x) => n + x.count, 0) : 0);
  const statusSlices = STATUS_SLICES.map(sl => ({ name: sl.name, color: sl.color, value: sl.of.reduce((n, s) => n + statusCount(s), 0) }));
  const typeSlices = stats ? stats.byType.map(x => ({ name: x.label, color: TYPE_COLORS[x.type], value: x.generated })) : [];
  const bySection = stats ? stats.bySection.map(s => ({ name: s.section, count: s.generated })) : [];
  // sub-section details of one section (SME first); the choice lists the sections that have proposals
  const subSections = stats && stats.bySubSection ? stats.bySubSection : [];
  const sectionChoices = [...new Set(subSections.map(s => s.section))].filter(s => s !== 'Not set');
  const subSection = sectionChoices.includes(subPick) ? subPick : (sectionChoices.includes('SME') ? 'SME' : (sectionChoices[0] || ''));
  const subRows = subSections.filter(s => s.section === subSection);
  const bySub = subRows.map(s => ({ name: s.subSection, count: s.generated }));
  const byMonth = stats ? stats.byMonth.map(m => ({ ...m, name: monthLabel(m.month) })) : [];
  const rateMonths = byMonth.filter(m => m.confirmationRate !== null);

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap', marginBottom: 18 }}>
        <div>
          <h2 style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0B2A6F', margin: '0 0 6px' }}>Proposal Analytics</h2>
          <p style={{ margin: 0, color: '#64748b', fontSize: '0.9rem' }}>Proposals generated in the chosen dates and what happened to them. Rates are of the proposals sent to the customer.</p>
        </div>
      </div>

      {/* Filters: one row above the charts */}
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap', marginBottom: 20 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
          From
          <input type="date" value={fromDay} max={toDay || undefined} onChange={e => setFromDay(e.target.value)} style={inputStyle} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
          To
          <input type="date" value={toDay} min={fromDay || undefined} onChange={e => setToDay(e.target.value)} style={inputStyle} />
        </label>
        {DATE_PRESETS.map(p => (
          <button key={p.label} type="button" onClick={() => { const [f, to] = p.range(new Date()); setFromDay(dayOf(f)); setToDay(dayOf(to)); }}
            style={{ padding: '7px 11px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#334155', fontWeight: 600, fontSize: '0.8rem', cursor: 'pointer' }}>
            {p.label}
          </button>
        ))}
        {loading && <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: C.text2, fontSize: '0.85rem', marginLeft: 6 }}><Loader2 size={14} className="spin" /> Loading…</span>}
      </div>

      {error && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderRadius: 8, background: '#fef2f2', color: '#b91c1c', fontSize: '0.85rem', marginBottom: 16 }}>
          <AlertCircle size={16} /> {error}
        </div>
      )}

      {t && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(max(200px, calc((100% - 36px) / 4)), 1fr))', gap: 12, marginBottom: 16 }}>
            <Tile icon={Percent} label="Confirmation rate" value={pct(t.confirmationRate)} sub={`${t.confirmed} of ${t.sent} sent`} hero />
            <Tile icon={FileText} label="Generated" value={t.generated} />
            <Tile icon={Send} label="Sent" value={t.sent} />
            <Tile icon={RotateCcw} label="Revised" value={t.revised1} sub={`2nd revision: ${t.revised2}`} />
            <Tile icon={Clock} label="Awaiting customer" value={t.pending} />
            <Tile icon={CheckCircle2} label="Confirmed" value={t.confirmed} />
            <Tile icon={Flag} label="Completed" value={t.completed} />
            <Tile icon={XCircle} label="Rejected" value={t.rejected} sub={`${pct(t.rejectionRate)} of sent`} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 16 }}>
            <Card title="Proposal lifecycle" note="How many sent proposals reached each stage (share of sent)."
              table={{ head: ['Stage', 'Proposals', 'Of sent'], rows: funnel.map(d => [d.name, d.value, t.sent ? `${Math.round((d.value / t.sent) * 1000) / 10}%` : '—']) }}>
              {t.sent ? <HBars data={funnel} dataKey="value" name="Proposals" colors={C.funnel} label="label" domainMax={t.sent} /> : <Empty text="No proposals were sent in these dates." />}
            </Card>

            <Card title="Current status" note="Where the proposals stand now. Revised and Revised & Sent are shown together as In revision."
              table={{ head: ['Status', 'Proposals'], rows: (stats ? stats.byStatus : []).map(x => [x.status, x.count]) }}>
              {none ? <Empty /> : <Donut data={statusSlices} totalLabel="Proposals" />}
            </Card>

            <Card title="Confirmation rate by proposal type" note="Confirmed ÷ sent, per type."
              table={{ head: ['Type', 'Generated', 'Sent', 'Confirmed', 'Rate'], rows: byType.map(x => [x.name, x.generated, x.sent, x.confirmed, pct(x.confirmationRate)]) }}>
              {none ? <Empty /> : <HBars data={byType} dataKey="rate" name="Confirmation rate" label="label" domainMax={100} format={(v, d) => (d.sent ? `${v}%` : 'none sent')} height={160} />}
            </Card>

            <Card title="Proposal type mix" note="Share of the generated proposals by type."
              table={{ head: ['Type', 'Generated'], rows: typeSlices.map(x => [x.name, x.value]) }}>
              {none ? <Empty /> : <Donut data={typeSlices} totalLabel="Generated" />}
            </Card>

            <Card title="Proposals by month" note="Generated, and how many of them were confirmed."
              table={{ head: ['Month', 'Generated', 'Sent', 'Confirmed', 'Rate'], rows: byMonth.map(m => [m.name, m.generated, m.sent, m.confirmed, pct(m.confirmationRate)]) }}>
              {none ? <Empty /> : (
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={byMonth} margin={{ top: 18, right: 8, bottom: 0, left: -18 }} barGap={2} barCategoryGap="28%">
                    <CartesianGrid vertical={false} stroke={C.grid} />
                    <XAxis dataKey="name" tick={axisTick} axisLine={{ stroke: C.grid }} tickLine={false} />
                    <YAxis allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false} />
                    <Tooltip cursor={{ fill: 'rgba(37,125,224,0.06)' }} content={<TipBox />} />
                    <Legend iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12, color: C.text2 }} itemSorter={item => (item.dataKey === 'generated' ? 0 : 1)} />
                    <Bar dataKey="generated" name="Generated" fill={C.series1} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false}>
                      <LabelList dataKey="generated" position="top" style={{ fill: C.text, fontSize: 11, fontWeight: 600 }} />
                    </Bar>
                    <Bar dataKey="confirmed" name="Confirmed" fill={C.series2} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false}>
                      <LabelList dataKey="confirmed" position="top" style={{ fill: C.text, fontSize: 11, fontWeight: 600 }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </Card>

            <Card title="Confirmation rate trend" note="Of the proposals generated each month and sent, the share confirmed."
              table={{ head: ['Month', 'Sent', 'Confirmed', 'Rate'], rows: rateMonths.map(m => [m.name, m.sent, m.confirmed, pct(m.confirmationRate)]) }}>
              {rateMonths.length ? (
                <ResponsiveContainer width="100%" height={240}>
                  <LineChart data={rateMonths} margin={{ top: 18, right: 24, bottom: 0, left: -18 }}>
                    <CartesianGrid vertical={false} stroke={C.grid} />
                    <XAxis dataKey="name" tick={axisTick} axisLine={{ stroke: C.grid }} tickLine={false} padding={{ left: 20, right: 20 }} />
                    <YAxis domain={[0, 100]} tickFormatter={v => `${v}%`} tick={axisTick} axisLine={false} tickLine={false} />
                    <Tooltip cursor={{ stroke: '#cbd5e1' }} content={<TipBox format={v => `${v}%`} />} />
                    <Line type="monotone" dataKey="confirmationRate" name="Confirmation rate" stroke={C.series1} strokeWidth={2}
                      dot={{ r: 4, fill: C.series1, stroke: C.surface, strokeWidth: 2 }} activeDot={{ r: 6 }} isAnimationActive={false}>
                      <LabelList dataKey="confirmationRate" position="top" formatter={v => `${v}%`} style={{ fill: C.text, fontSize: 11, fontWeight: 600 }} />
                    </Line>
                  </LineChart>
                </ResponsiveContainer>
              ) : <Empty text="No proposals were sent in these dates." />}
            </Card>

            <Card title="Proposals by section" note="From the reference number; 'Not set' when the creator had no section (e.g. admins)."
              table={{ head: ['Section', 'Proposals'], rows: bySection.map(s => [s.name, s.count]) }}>
              {none ? <Empty /> : <HBars data={bySection} dataKey="count" name="Proposals" />}
            </Card>

            <Card title={`${subSection || 'SME'} proposals by sub-section`} note="The sub-section is the third part of the reference number (SLTM-SME-WPC1-...)."
              table={{ head: ['Sub-section', 'Generated', 'Sent', 'Confirmed'], rows: subRows.map(s => [s.subSection, s.generated, s.sent, s.confirmed]) }}>
              {sectionChoices.length > 1 && (
                <select value={subSection} onChange={e => setSubPick(e.target.value)} aria-label="Section"
                  style={{ marginBottom: 8, padding: '5px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.8rem', background: '#fff' }}>
                  {sectionChoices.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              )}
              {none || !bySub.length ? <Empty text="No proposals for this section in these dates." /> : <HBars data={bySub} dataKey="count" name="Proposals" />}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
