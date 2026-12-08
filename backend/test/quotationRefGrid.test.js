// The sheet fallback for the quotation reference (Phase 2 #13): refService.findQuotationRefInGrid reads only the cell straight to the
// right of a "Reference :" label (after the label's merged range), never the cell below and never another label. A client sheet with
// an empty "Reference :" row and "Customer Location:" under it gave SLTM-<SEC>-<SUB>-SPCustomer-Location.
//   node test/quotationRefGrid.test.js
const assert = require('assert');
const ref = require('../services/refService');

let passed = 0;
const ok = (name, fn) => { try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (e) { console.error(`FAIL  ${name}\n      ${e.message}`); process.exitCode = 1; } };

// the top block of the client's quotation sheet: only filled cells are listed, as xlsxGridService.buildGrid gives them
const clientRows = [
  { row: 1, col: 1, value: 'Customer Name:' }, { row: 1, col: 2, value: 'S.Mayuran' }, { row: 1, col: 4, value: 'PR:' },
  { row: 2, col: 1, value: 'Reference :' },
  { row: 3, col: 1, value: 'Customer Location:' }, { row: 3, col: 2, value: 'Wellawatta' },
  { row: 4, col: 1, value: 'Coordinated SLT Manager:' }, { row: 4, col: 2, value: 'Ms Anuruddhika' },
];
const grid = (extra = [], merges = []) => ({ cells: [...clientRows, ...extra], merges });
const ACC = { section: 'SME', subSection: 'WPE' };

ok('empty Reference cell: no reference (the label below is not taken)', () => {
  assert.strictEqual(ref.findQuotationRefInGrid(grid()), '');
});

ok('empty Reference cell: the Product + Solution reference stays SLTM-<SEC>-<SUB>-SP', () => {
  const shortForm = ref.productSolutionFallbackRef(ACC);
  const found = ref.findQuotationRefInGrid(grid());
  assert.strictEqual(found ? `${shortForm}${found}` : shortForm, 'SLTM-SME-WPE-SP');
});

ok('empty Reference cell: the Solution reference stays SLTM-<SEC>-<SUB>-', () => {
  const found = ref.findQuotationRefInGrid(grid());
  assert.strictEqual(ref.safeSolutionRef(ACC, found), 'SLTM-SME-WPE-');
});

ok('filled Reference cell is still read', () => {
  const found = ref.findQuotationRefInGrid(grid([{ row: 2, col: 2, value: 'Q-2026/045' }]));
  assert.strictEqual(found, 'Q-2026-045');
  assert.strictEqual(ref.sanitizeProductSolutionRef(`${ref.productSolutionFallbackRef(ACC)}${found}`), 'SLTM-SME-WPE-SPQ-2026-045');
  assert.strictEqual(ref.safeSolutionRef(ACC, found), 'SLTM-SME-WPE-Q-2026-045');
});

ok('a numeric reference is read', () => {
  assert.strictEqual(ref.findQuotationRefInGrid(grid([{ row: 2, col: 2, value: 70793142 }])), '70793142');
});

ok('label merged over two columns: the value after the merge is read', () => {
  const g = grid([{ row: 2, col: 3, value: 'Q-77' }], [{ startRow: 2, endRow: 2, startCol: 1, endCol: 2 }]);
  assert.strictEqual(ref.findQuotationRefInGrid(g), 'Q-77');
});

ok('a label next to the Reference label is not a value', () => {
  assert.strictEqual(ref.findQuotationRefInGrid(grid([{ row: 2, col: 2, value: 'Date:' }])), '');
});

ok('a value under the Reference label is not taken', () => {
  const cells = [{ row: 1, col: 1, value: 'Reference' }, { row: 2, col: 1, value: 'Q-99' }];
  assert.strictEqual(ref.findQuotationRefInGrid({ cells, merges: [] }), '');
});

ok('a value far to the right (not the next cell) is not taken', () => {
  assert.strictEqual(ref.findQuotationRefInGrid(grid([{ row: 2, col: 5, value: 'Q-55' }])), '');
});

// ---- the check on the AI agent's answer: a quotation reference is kept only when the sheet holds it beside a Reference / PR label ----
ok('AI says "Customer Location" on the client sheet: rejected', () => {
  assert.strictEqual(ref.isQuotationRefInGrid(grid(), 'Customer Location'), false);
  assert.strictEqual(ref.isQuotationRefInGrid(grid(), 'Customer-Location'), false);
});

ok('AI returns the customer name or a made-up number: rejected', () => {
  assert.strictEqual(ref.isQuotationRefInGrid(grid(), 'S.Mayuran'), false);
  assert.strictEqual(ref.isQuotationRefInGrid(grid(), '70793142'), false);
  assert.strictEqual(ref.isQuotationRefInGrid(grid(), ''), false);
});

ok('AI returns the value beside "Reference :": kept (raw or cleaned, any case)', () => {
  const g = grid([{ row: 2, col: 2, value: 'Q-2026/045' }]);
  assert.strictEqual(ref.isQuotationRefInGrid(g, 'Q-2026/045'), true);
  assert.strictEqual(ref.isQuotationRefInGrid(g, 'q-2026-045'), true);
  assert.strictEqual(ref.isQuotationRefInGrid(g, 'Ref: Q-2026/045'), true);
});

ok('AI returns the value beside "PR:": kept', () => {
  assert.strictEqual(ref.isQuotationRefInGrid(grid([{ row: 1, col: 5, value: 'PR-5521' }]), 'PR-5521'), true);
});

ok('reference written in the label cell itself ("PR: 2026/045"): kept', () => {
  const cells = [{ row: 1, col: 1, value: 'PR: 2026/045' }];
  assert.strictEqual(ref.isQuotationRefInGrid({ cells, merges: [] }, '2026/045'), true);
});

ok('a value that is somewhere in the sheet but not beside a reference label: rejected', () => {
  assert.strictEqual(ref.isQuotationRefInGrid(grid(), 'Wellawatta'), false);
  assert.strictEqual(ref.isQuotationRefInGrid(grid(), 'Ms Anuruddhika'), false);
});

ok('"Proposal for ..." heading is not a reference label', () => {
  const cells = [{ row: 1, col: 1, value: 'Proposal for ABC Hotels' }];
  assert.strictEqual(ref.isQuotationRefInGrid({ cells, merges: [] }, 'for-ABC-Hotels'), false);
});

process.on('exit', () => console.log(`${passed} passed`));
