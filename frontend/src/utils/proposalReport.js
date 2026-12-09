// The admin proposal report in the client's format (Sample Report Format.xlsx): one sheet, one row per generated proposal.
// The rows come from GET /api/proposals/report (backend/services/proposalReportService.js).

export const REPORT_COLUMNS = [
  'Ref Number', 'Section', 'Sub Section', 'Prepared By', 'Customer Company', 'Proposal Type', 'Date', 'Last updated Date', 'Current Proposal Status'
];

export const DATE_FORMAT = 'dd-mmm-yyyy';

// An ISO timestamp as an Excel date serial of its calendar day in the viewer's time zone (no time part), or '' when there is none
export function excelDate(iso) {
  const d = new Date(iso || '');
  if (Number.isNaN(d.getTime())) return '';
  return (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 86400000;
}

// Header + one array per row, in REPORT_COLUMNS order; the two date columns hold Excel date serials
export function reportAoa(rows) {
  return [REPORT_COLUMNS, ...(rows || []).map(r => [
    r.refNo, r.section, r.subSection, r.preparedBy, r.customerCompany, r.proposalType, excelDate(r.createdAt), excelDate(r.updatedAt), r.status
  ])];
}

// The [from, to) ISO bounds of the inclusive day range 'YYYY-MM-DD'..'YYYY-MM-DD' in the viewer's time zone; a missing end stays open
export function dayRange(fromDay, toDay) {
  const start = day => { const [y, m, d] = String(day || '').split('-').map(Number); return y && m && d ? new Date(y, m - 1, d) : null; };
  const from = start(fromDay);
  const toStart = start(toDay);
  const to = toStart ? new Date(toStart.getFullYear(), toStart.getMonth(), toStart.getDate() + 1) : null;
  return { from: from ? from.toISOString() : '', to: to ? to.toISOString() : '' };
}

const pad = n => String(n).padStart(2, '0');
// 'YYYY-MM-DD' of a Date in the viewer's time zone
export const dayOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// The quick date ranges of the report bar and the Analytics page: [first day, last day] for today `t`
export const DATE_PRESETS = [
  { label: 'This Month', range: t => [new Date(t.getFullYear(), t.getMonth(), 1), t] },
  { label: 'Last Month', range: t => [new Date(t.getFullYear(), t.getMonth() - 1, 1), new Date(t.getFullYear(), t.getMonth(), 0)] },
  { label: 'This Quarter', range: t => [new Date(t.getFullYear(), Math.floor(t.getMonth() / 3) * 3, 1), t] },
  { label: 'This Year', range: t => [new Date(t.getFullYear(), 0, 1), t] }
];

export function reportFileName(fromDay, toDay, ext = 'xlsx') {
  const part = fromDay && toDay ? `${fromDay}_to_${toDay}` : fromDay ? `from_${fromDay}` : toDay ? `to_${toDay}` : 'all';
  return `Proposal_Report_${part}.${ext}`;
}

// A date for the PDF: "09 Dec 2026" in the viewer's time zone, '' when there is none
export function textDate(iso) {
  const d = new Date(iso || '');
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

// The PDF table body: the same columns and order as the Excel, dates as text
export function reportPdfBody(rows) {
  return (rows || []).map(r => [
    r.refNo, r.section, r.subSection, r.preparedBy, r.customerCompany, r.proposalType, textDate(r.createdAt), textDate(r.updatedAt), r.status
  ]);
}

// "01 Dec 2026 – 09 Dec 2026" for the PDF heading
export function rangeLabel(fromDay, toDay) {
  const label = day => (day ? textDate(new Date(...day.split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0))).toISOString()) : '');
  if (fromDay && toDay) return `${label(fromDay)} – ${label(toDay)}`;
  if (fromDay) return `From ${label(fromDay)}`;
  if (toDay) return `Up to ${label(toDay)}`;
  return 'All dates';
}
