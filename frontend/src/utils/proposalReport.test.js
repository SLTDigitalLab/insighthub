import assert from 'node:assert/strict';
import test from 'node:test';
import { REPORT_COLUMNS, excelDate, reportAoa, dayRange, reportFileName, reportPdfBody, rangeLabel } from './proposalReport.js';

test('the header is the client format, in order', () => {
  assert.deepEqual(reportAoa([])[0], REPORT_COLUMNS);
  assert.equal(REPORT_COLUMNS.length, 9);
});

test('dates become Excel serials of the local calendar day', () => {
  const local = new Date(2026, 7, 12, 15, 30); // 12 Aug 2026, afternoon
  assert.equal(excelDate(local.toISOString()), 46246); // the serial in the client's sample file
  assert.equal(excelDate(''), '');
  assert.equal(excelDate('nope'), '');
});

test('a row keeps the column order', () => {
  const at = new Date(2026, 7, 12).toISOString();
  const [, row] = reportAoa([{ refNo: 'SLTM-SME-WPE-1-V1', section: 'SME', subSection: 'WPE', preparedBy: 'a@slt.com.lk', customerCompany: 'ABC', proposalType: 'Solution', createdAt: at, updatedAt: at, status: 'Sent' }]);
  assert.deepEqual(row, ['SLTM-SME-WPE-1-V1', 'SME', 'WPE', 'a@slt.com.lk', 'ABC', 'Solution', 46246, 46246, 'Sent']);
});

test('the day range includes the whole last day', () => {
  const { from, to } = dayRange('2026-12-01', '2026-12-09');
  assert.equal(from, new Date(2026, 11, 1).toISOString());
  assert.equal(to, new Date(2026, 11, 10).toISOString());
  assert.deepEqual(dayRange('', ''), { from: '', to: '' });
});

test('file name', () => {
  assert.equal(reportFileName('2026-12-01', '2026-12-09'), 'Proposal_Report_2026-12-01_to_2026-12-09.xlsx');
  assert.equal(reportFileName('', ''), 'Proposal_Report_all.xlsx');
  assert.equal(reportFileName('2026-12-01', '2026-12-09', 'pdf'), 'Proposal_Report_2026-12-01_to_2026-12-09.pdf');
});

test('the PDF rows keep the Excel column order, with dates as text', () => {
  const at = new Date(2026, 7, 12).toISOString();
  assert.deepEqual(reportPdfBody([{ refNo: 'R', section: 'SME', subSection: 'WPE', preparedBy: 'a', customerCompany: 'ABC', proposalType: 'Solution', createdAt: at, updatedAt: '', status: 'Sent' }]),
    [['R', 'SME', 'WPE', 'a', 'ABC', 'Solution', '12 Aug 2026', '', 'Sent']]);
});

test('the PDF heading range', () => {
  assert.equal(rangeLabel('2026-12-01', '2026-12-09'), '01 Dec 2026 – 09 Dec 2026');
  assert.equal(rangeLabel('', ''), 'All dates');
});
