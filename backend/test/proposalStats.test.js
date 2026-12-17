// The admin Analytics numbers (services/proposalStatsService.js).
//   node test/proposalStats.test.js
const assert = require('assert');
const { buildStats, factsOf, monthOf, monthsBetween } = require('../services/proposalStatsService');

let seq = 0;
const ev = (status, day, versionNumber = 1) => ({ id: `e${++seq}`, status, createdAt: `2026-${day}T05:00:00.000Z`, versionNumber, sequence: seq });
const proposal = (refNo, type, created, events) => ({
  refNo, proposalType: type, createdAt: `2026-${created}T05:00:00.000Z`, status: events[events.length - 1].status, statusHistory: events
});

const list = [
  proposal('SLTM-SME-WPC1-1', 'product', '11-02', [ev('Draft', '11-02'), ev('Sent', '11-03'), ev('Confirmed', '11-05'), ev('Completed', '11-09')]),
  proposal('SLTM-SME-WPC1-2', 'solution', '11-10', [ev('Draft', '11-10'), ev('Sent', '11-11'), ev('Revised', '11-12', 2), ev('Revised & Sent', '11-13', 2),
    ev('Revised', '11-14', 3), ev('Revised & Sent', '11-15', 3), ev('Confirmed', '11-20', 3)]),
  proposal('SLTM-ENTERPRISELARGE-WPC1-3', 'solution', '12-01', [ev('Draft', '12-01'), ev('Sent', '12-02'), ev('Revised', '12-03', 2), ev('Revised & Sent', '12-04', 2), ev('Rejected', '12-05', 2)]),
  proposal('SLTM-', 'productSolution', '12-03', [ev('Draft', '12-03'), ev('Sent', '12-04')]),
  proposal('SLTM-', 'product', '12-04', [ev('Draft', '12-04'), ev('Rejected', '12-04')]),
  proposal('SLTM-SME-WPC1-6', 'product', '12-06', [ev('Draft', '12-06')])
];

let n = 0;
const test = (name, fn) => { fn(); n += 1; console.log('ok -', name); };

test('facts: sent, revisions, confirmed, rejected after sent', () => {
  assert.deepStrictEqual(
    (({ sent, confirmed, completed, rejected, pending, revisions }) => ({ sent, confirmed, completed, rejected, pending, revisions }))(factsOf(list[1])),
    { sent: true, confirmed: true, completed: false, rejected: false, pending: false, revisions: 2 });
  assert.strictEqual(factsOf(list[2]).rejected, true);
  assert.strictEqual(factsOf(list[2]).revisions, 1);
  assert.strictEqual(factsOf(list[3]).pending, true);
  // a Draft thrown away was never sent: not a customer rejection
  assert.strictEqual(factsOf(list[4]).sent, false);
  assert.strictEqual(factsOf(list[4]).rejected, false);
});

test('totals and rates (of the sent proposals)', () => {
  assert.deepStrictEqual(buildStats(list).totals, {
    generated: 6, sent: 4, revised1: 2, revised2: 1, confirmed: 2, completed: 1, rejected: 1, pending: 1, confirmationRate: 50, rejectionRate: 25
  });
});

test('current status counts cover every status', () => {
  const byStatus = Object.fromEntries(buildStats(list).byStatus.map(s => [s.status, s.count]));
  assert.deepStrictEqual(byStatus, { Draft: 1, Sent: 1, Revised: 0, 'Revised & Sent': 0, Confirmed: 1, Completed: 1, Rejected: 2 });
});

test('by type', () => {
  const byType = buildStats(list).byType.map(t => [t.label, t.generated, t.sent, t.confirmed, t.confirmationRate]);
  assert.deepStrictEqual(byType, [['Product', 3, 1, 1, 100], ['Solution', 2, 2, 1, 50], ['Product+Solution', 1, 1, 0, 0]]);
});

test('by section: blank references are "Not set", listed last', () => {
  assert.deepStrictEqual(buildStats(list).bySection, [
    { section: 'SME', generated: 3 }, { section: 'Enterprise Large', generated: 1 }, { section: 'Not set', generated: 2 }
  ]);
});

test('by sub-section: old REBM references count as SME', () => {
  const withOld = [...list, proposal('SLTM-REBM-WPSE-7', 'product', '12-07', [ev('Draft', '12-07'), ev('Sent', '12-08')])];
  const stats = buildStats(withOld);
  assert.deepStrictEqual(stats.bySection.find(s => s.section === 'SME'), { section: 'SME', generated: 4 });
  assert.ok(!stats.bySection.some(s => s.section === 'REBM'));
  assert.deepStrictEqual(stats.bySubSection.filter(s => s.section === 'SME'), [
    { section: 'SME', subSection: 'WPC1', generated: 3, sent: 2, confirmed: 2 },
    { section: 'SME', subSection: 'WPSE', generated: 1, sent: 1, confirmed: 0 }
  ]);
});

test('by month, in the viewer time zone, with no gaps', () => {
  assert.deepStrictEqual(buildStats(list).byMonth.map(m => [m.month, m.generated, m.sent, m.confirmed]), [['2026-11', 2, 2, 2], ['2026-12', 4, 2, 0]]);
  assert.strictEqual(monthOf(Date.parse('2026-11-30T20:00:00.000Z'), -330), '2026-12'); // Colombo is UTC+5:30
  assert.strictEqual(monthOf(Date.parse('2026-11-30T20:00:00.000Z'), 0), '2026-11');
  assert.deepStrictEqual(monthsBetween('2026-11', '2027-02'), ['2026-11', '2026-12', '2027-01', '2027-02']);
});

test('the date range and an empty result', () => {
  const dec = buildStats(list, { from: '2026-12-01T00:00:00.000Z', to: '2027-01-01T00:00:00.000Z' });
  assert.strictEqual(dec.totals.generated, 4);
  const none = buildStats(list, { from: '2030-01-01T00:00:00.000Z' });
  assert.strictEqual(none.totals.generated, 0);
  assert.strictEqual(none.totals.confirmationRate, null);
  assert.deepStrictEqual(none.byMonth, []);
});

console.log(`\n${n} passed`);
