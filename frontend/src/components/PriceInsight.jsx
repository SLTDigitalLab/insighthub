import React, { useRef, useState } from 'react';
import axios from 'axios';
import * as XLSX from 'xlsx';
import { AlertCircle, CheckCircle2, FileSpreadsheet, Loader2, Upload } from 'lucide-react';
import { BACKEND_ENDPOINTS } from '../config';

const cellAddress = (row, column) => {
  let n = column + 1;
  let letters = '';
  while (n) {
    const remainder = (n - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return `${letters}${row + 1}`;
};

const number = value => (value === null || value === undefined ? '' : value);
const money = (value, currency) => {
  if (value === null || value === undefined || value === '') return '—';
  return `${currency ? `${currency} ` : ''}${Number(value).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
};

function resultStyle(position) {
  if (position === 'above_market') return { background: '#fef2f2', borderColor: '#fecaca', accent: '#b91c1c', label: 'Above market' };
  if (position === 'below_market') return { background: '#f0fdf4', borderColor: '#bbf7d0', accent: '#15803d', label: 'Below market' };
  if (position === 'within_market') return { background: '#eff6ff', borderColor: '#bfdbfe', accent: '#1d4ed8', label: 'Within market' };
  return { background: '#fffbeb', borderColor: '#fde68a', accent: '#a16207', label: 'Needs review' };
}

export default function PriceInsight() {
  const inputRef = useRef(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [sheetNames, setSheetNames] = useState([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [response, setResponse] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');

  const selectFile = async file => {
    if (!file || !/\.xlsx$/i.test(file.name)) {
      setError('Please select an Excel (.xlsx) file.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('The Excel file must be 10 MB or smaller.');
      return;
    }
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      if (!workbook.SheetNames.length) throw new Error('The workbook does not contain a worksheet.');
      setSelectedFile(file);
      setFileName(file.name);
      setSheetNames(workbook.SheetNames);
      setSelectedSheet(workbook.SheetNames[0]);
      setError('');
      setResponse(null);
    } catch (err) {
      setError(err.message || 'The selected workbook could not be read.');
    }
  };

  const analyze = async (file = selectedFile, chosenSheet = selectedSheet) => {
    setError('');
    setResponse(null);
    if (!file || !/\.xlsx$/i.test(file.name)) {
      setError('Please select an Excel (.xlsx) file.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('The Excel file must be 10 MB or smaller.');
      return;
    }

    setBusy(true);
    setFileName(file.name);
    setStatusMessage('Starting price analysis...');
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
      const sheetName = chosenSheet || workbook.SheetNames[0];
      if (!sheetName) throw new Error('The workbook does not contain a worksheet.');
      const sheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
      const cells = rows.flatMap((row, rowIndex) => row.map((value, columnIndex) => ({
        address: cellAddress(rowIndex, columnIndex),
        value: number(value),
        text: value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? '')
      })).filter(cell => cell.text !== '' || cell.value !== ''));
      if (!cells.length) throw new Error('The selected worksheet is empty.');

      const { data: started } = await axios.post(BACKEND_ENDPOINTS.priceInsight, {
        requestId: `price-insight-${Date.now()}`,
        grid: { sheetName, cells },
        analysisConfig: { includeMarketPrices: true, includeSources: true, includeExplanation: true, includeRecommendations: true },
        marketCountryCode: 'lk'
      }, { timeout: 30000 });

      let data = started;
      const deadline = Date.now() + 16 * 60 * 1000;
      while (data.status === 'processing' && Date.now() < deadline) {
        setStatusMessage('Searching market sources and comparing prices...');
        await new Promise(resolve => setTimeout(resolve, 5000));
        ({ data } = await axios.get(`${BACKEND_ENDPOINTS.priceInsight}/${encodeURIComponent(started.jobId)}`, { timeout: 30000 }));
      }

      if (data.status === 'processing') throw new Error('Price insight analysis timed out.');
      if (data.status === 'failed') throw new Error(data.error || 'Price insight analysis failed.');
      setResponse(data);
    } catch (err) {
      setError(err.response?.data?.message || err.response?.data?.error || err.message || 'Price insight analysis failed.');
    } finally {
      setStatusMessage('');
      setBusy(false);
    }
  };

  const results = Array.isArray(response?.results) ? response.results : [];
  return (
    <div>
      <div style={{ marginBottom: 20 }}>
        <h2 style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0B2A6F', margin: '0 0 6px' }}>Price insight</h2>
        <p style={{ margin: 0, color: '#64748b', fontSize: '0.9rem' }}>Upload a quotation Excel sheet to compare its prices with current market evidence.</p>
      </div>

      <div style={{ maxWidth: 760, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 22, boxShadow: '0 2px 8px rgba(0,0,0,0.03)' }}>
        <h3 style={{ margin: '0 0 8px', color: '#0B2A6F', display: 'flex', alignItems: 'center', gap: 8 }}><FileSpreadsheet size={19} color="#0284c7" /> Upload the price sheet</h3>
        <p style={{ margin: '0 0 16px', color: '#64748b', fontSize: '0.85rem' }}>Upload an .xlsx file (max 10 MB). The first worksheet will be analyzed by the Price insight Agent.</p>
        <input ref={inputRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={e => selectFile(e.target.files?.[0])} disabled={busy} />
        <button type="button" onClick={() => inputRef.current?.click()} disabled={busy} style={{ width: '100%', minHeight: 120, border: '2px dashed #93c5fd', borderRadius: 10, background: '#f0f9ff', cursor: busy ? 'wait' : 'pointer', color: '#0369a1', fontWeight: 700, fontSize: '0.95rem' }}>
          {busy ? <><Loader2 size={22} className="spin" /> {statusMessage || `Analyzing ${fileName}...`}</> : <><Upload size={22} /> {fileName || 'Click to choose an Excel (.xlsx) file'}</>}
        </button>
        {selectedFile && !busy && <div style={{ display: 'flex', alignItems: 'end', gap: 10, marginTop: 14 }}>
          {sheetNames.length > 1 && <label style={{ flex: 1, color: '#475569', fontSize: '0.78rem', fontWeight: 700 }}>Worksheet
            <select value={selectedSheet} onChange={e => setSelectedSheet(e.target.value)} style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: 7, background: '#fff' }}>{sheetNames.map(name => <option key={name} value={name}>{name}</option>)}</select>
          </label>}
          <button type="button" onClick={() => analyze()} style={{ padding: '9px 15px', border: 0, borderRadius: 7, background: '#0284c7', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Analyze prices</button>
        </div>}
      </div>

      {error && <div style={{ marginTop: 16, display: 'flex', gap: 8, alignItems: 'center', padding: 12, borderRadius: 8, background: '#fef2f2', color: '#b91c1c', fontSize: '0.85rem' }}><AlertCircle size={16} /> {error}</div>}

      {response && (
        <div style={{ marginTop: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, color: '#166534', fontWeight: 700 }}><CheckCircle2 size={18} /> Analysis completed — {response.summary?.totalItems ?? results.length} item(s)</div>
          <div style={{ display: 'grid', gap: 12 }}>
            {results.map((item, index) => {
              const visual = resultStyle(item.marketPosition);
              return <section key={`${item.row || index}-${item.itemName || ''}`} style={{ background: visual.background, border: `1px solid ${visual.borderColor}`, borderRadius: 10, padding: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <div><div style={{ fontWeight: 800, color: '#0f172a' }}>{item.itemName || `Item ${index + 1}`}</div><div style={{ marginTop: 4, color: '#64748b', fontSize: '0.78rem' }}>{item.itemType || 'Item'} · Confidence: {item.confidence || 'low'}</div></div>
                  <strong style={{ color: visual.accent }}>{item.marketOutcomeLabel || visual.label}</strong>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginTop: 14 }}>
                  <Metric label="Budget price" value={money(item.budgetUnitPrice, item.budgetCurrency)} />
                  <Metric label="Market minimum" value={money(item.marketMinimum, item.marketCurrency)} />
                  <Metric label="Market average" value={money(item.marketAverage, item.marketCurrency)} />
                  <Metric label="Market maximum" value={money(item.marketMaximum, item.marketCurrency)} />
                  <Metric label="Difference" value={money(item.priceDifference, item.marketCurrency)} />
                </div>
                {(item.marketAverageBasis || item.observationCount !== undefined || item.independentProviderCount !== undefined) && <div style={{ marginTop: 10, color: '#64748b', fontSize: '0.76rem' }}>
                  Market basis: {item.marketAverageBasis?.replace(/_/g, ' ') || 'not available'}
                  {item.observationCount !== undefined ? ` · ${item.observationCount} observation(s)` : ''}
                  {item.independentProviderCount !== undefined ? ` · ${item.independentProviderCount} provider(s)` : ''}
                </div>}
                {item.explanation && <p style={{ margin: '14px 0 0', color: '#334155', fontSize: '0.84rem', lineHeight: 1.5 }}>{item.explanation}</p>}
                {Array.isArray(item.limitations) && item.limitations.length > 0 && <div style={{ marginTop: 10, color: '#854d0e', fontSize: '0.78rem' }}>{item.limitations.join(' ')}</div>}
                {Array.isArray(item.partialEvidencePrices) && item.partialEvidencePrices.length > 0 && <details style={{ marginTop: 12 }}><summary style={{ cursor: 'pointer', color: '#a16207', fontWeight: 700, fontSize: '0.8rem' }}>View partial market evidence</summary><ul style={{ margin: '8px 0 0', paddingLeft: 20, fontSize: '0.78rem' }}>{item.partialEvidencePrices.map((source, sourceIndex) => <li key={`${source.url}-${sourceIndex}`} style={{ marginBottom: 5 }}><a href={source.url} target="_blank" rel="noreferrer" style={{ color: '#a16207' }}>{source.source || source.url}</a>{source.evidence ? ` - ${source.evidence}` : ''}</li>)}</ul></details>}
                {Array.isArray(item.comparablePrices) && item.comparablePrices.length > 0 && <details style={{ marginTop: 12 }}><summary style={{ cursor: 'pointer', color: '#0369a1', fontWeight: 700, fontSize: '0.8rem' }}>View matching market sources</summary><ul style={{ margin: '8px 0 0', paddingLeft: 20, fontSize: '0.78rem' }}>{item.comparablePrices.map((source, sourceIndex) => <li key={`${source.url}-${sourceIndex}`} style={{ marginBottom: 5 }}><a href={source.url} target="_blank" rel="noreferrer" style={{ color: '#0369a1' }}>{source.source || source.url}</a>{source.evidence ? ` — ${source.evidence}` : ''}</li>)}</ul></details>}
              </section>;
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function Metric({ label, value }) {
  return <div style={{ background: 'rgba(255,255,255,0.72)', borderRadius: 7, padding: '9px 10px' }}><div style={{ color: '#64748b', fontSize: '0.72rem' }}>{label}</div><div style={{ marginTop: 3, color: '#0f172a', fontWeight: 800, fontSize: '0.9rem' }}>{value}</div></div>;
}
