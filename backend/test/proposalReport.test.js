// The admin proposal report rows (services/proposalReportService.js), the client's report format.
//   node test/proposalReport.test.js
const assert = require('assert');
const { buildReport, toRow, sectionOf } = require('../services/proposalReportService');

const ev = (status, createdAt, versionNumber = 1, sequence) => ({ id: `${status}-${createdAt}`, status, createdAt, versionNumber, sequence });

const base = {
  refNo: 'SLTM-SME-WPC1-62471543',
  generatedBy: 'am@slt.com.lk',
  companyName: 'ABC Company',
  proposalType: 'product',
  createdAt: '2026-12-01T05:00:00.000Z',
  status: 'Draft',
  currentVersion: 1,
  versions: [{ versionNumber: 1, createdAt: '2026-12-01T05:00:00.000Z' }],
  statusHistory: [ev('Draft', '2026-12-01T05:00:00.000Z', 1, 1)]
};

let n = 0;
const test = (name, fn) => { fn(); n += 1; console.log('ok -', name); };

test('section and sub section come from the reference; the section token maps back to its name', () => {
  assert.deepStrictEqual(sectionOf('SLTM-SME-WPC1-62471543'), { section: 'SME', subSection: 'WPC1' });
  assert.deepStrictEqual(sectionOf('SLTM-ENTERPRISELARGE-WPC1-SP875999'), { section: 'Enterprise Large', subSection: 'WPC1' });
  assert.deepStrictEqual(sectionOf('SLTM-MOBITELSME-WPE-12345678'), { section: 'Mobitel SME', subSection: 'WPE' });
});

test('a bare SLTM- reference (creator with no section, e.g. an admin) leaves both blank', () => {
  assert.deepStrictEqual(sectionOf('SLTM-'), { section: '', subSection: '' });
  assert.deepStrictEqual(sectionOf(''), { section: '', subSection: '' });
});

test('a Draft row: base reference, all columns filled', () => {
  assert.deepStrictEqual(toRow(base), {
    refNo: 'SLTM-SME-WPC1-62471543', section: 'SME', subSection: 'WPC1', preparedBy: 'am@slt.com.lk', customerCompany: 'ABC Company',
    proposalType: 'Product', createdAt: '2026-12-01T05:00:00.000Z', updatedAt: '2026-12-01T05:00:00.000Z', status: 'Draft'
  });
});

test('proposal type labels', () => {
  assert.strictEqual(toRow({ ...base, proposalType: 'solution' }).proposalType, 'Solution');
  assert.strictEqual(toRow({ ...base, proposalType: 'productSolution' }).proposalType, 'Product+Solution');
});

test('after a revision the reference is the latest version and Last updated is the latest event', () => {
  const p = { ...base, status: 'Revised & Sent', currentVersion: 2, statusHistory: [
    ev('Draft', '2026-12-01T05:00:00.000Z', 1, 1), ev('Sent', '2026-12-02T05:00:00.000Z', 1, 2),
    ev('Revised', '2026-12-03T05:00:00.000Z', 2, 3), ev('Revised & Sent', '2026-12-04T05:00:00.000Z', 2, 4)
  ] };
  const row = toRow(p);
  assert.strictEqual(row.refNo, 'SLTM-SME-WPC1-62471543-V1');
  assert.strictEqual(row.updatedAt, '2026-12-04T05:00:00.000Z');
  assert.strictEqual(row.createdAt, '2026-12-01T05:00:00.000Z');
});

test('Rejected after a revision keeps the last version that was sent; a bare SLTM- prints SLTM-V1', () => {
  const p = { ...base, refNo: 'SLTM-', status: 'Rejected', statusHistory: [
    ev('Draft', '2026-12-01T05:00:00.000Z', 1, 1), ev('Sent', '2026-12-02T05:00:00.000Z', 1, 2),
    ev('Revised', '2026-12-03T05:00:00.000Z', 2, 3), ev('Revised & Sent', '2026-12-04T05:00:00.000Z', 2, 4), ev('Rejected', '2026-12-05T05:00:00.000Z', 2, 5)
  ] };
  const row = toRow(p);
  assert.strictEqual(row.refNo, 'SLTM-V1');
  assert.strictEqual(row.section, '');
  assert.strictEqual(row.updatedAt, '2026-12-05T05:00:00.000Z');
});

test('the date range keeps proposals generated in [from, to), oldest first', () => {
  const list = [
    { ...base, refNo: 'SLTM-SME-WPC1-3', createdAt: '2026-12-10T00:00:00.000Z' },
    { ...base, refNo: 'SLTM-SME-WPC1-1', createdAt: '2026-11-30T23:59:59.000Z' },
    { ...base, refNo: 'SLTM-SME-WPC1-2', createdAt: '2026-12-05T00:00:00.000Z' },
    { ...base, refNo: 'SLTM-SME-WPC1-0', createdAt: 'not a date' }
  ];
  const refs = rows => rows.map(r => r.refNo);
  assert.deepStrictEqual(refs(buildReport(list, { from: '2026-12-01T00:00:00.000Z', to: '2026-12-10T00:00:00.000Z' })), ['SLTM-SME-WPC1-2']);
  assert.deepStrictEqual(refs(buildReport(list)), ['SLTM-SME-WPC1-1', 'SLTM-SME-WPC1-2', 'SLTM-SME-WPC1-3']);
  assert.deepStrictEqual(refs(buildReport(list, { from: '2026-12-05T00:00:00.000Z' })), ['SLTM-SME-WPC1-2', 'SLTM-SME-WPC1-3']);
});

console.log(`\n${n} passed`);
