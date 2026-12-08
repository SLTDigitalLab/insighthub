// Product + Solution: the "Product Investment" table is filled from the selected products (one row each, prices typed by the rep), never by
// the AI from the quotation Excel.
//   node test/productInvestment.test.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { extractTags } = require('../services/templateTagService');
const schemaSvc = require('../services/solutionSchemaService');
const ps = require('../services/productSolutionService');

let passed = 0;
const ok = (name, fn) => { try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (e) { console.error(`FAIL  ${name}\n      ${e.message}`); process.exitCode = 1; } };

const schema = schemaSvc.buildSchema(extractTags(fs.readFileSync(path.join(__dirname, '..', 'templates', 'Product_Solution_Proposal_Template.docx'))).tags);
const products = [{ id: 'a', name: 'Enet' }, { id: 'b', name: 'Kaspersky End Point Security' }];

ok('the shipped Product + Solution template has the product investment table', () => {
  const t = schema.find(x => x.name === schemaSvc.PRODUCT_INVESTMENT_TAG);
  assert.ok(t && t.type === 'loop');
  assert.deepStrictEqual(t.children.map(c => c.name), ['name', 'speed', 'qos', 'oneTime', 'monthly']);
});

ok('one row per product, named after it, prices empty', () => {
  assert.deepStrictEqual(ps.productInvestment(schema, products), [
    { name: 'Enet', speed: '', qos: '', oneTime: '', monthly: '' },
    { name: 'Kaspersky End Point Security', speed: '', qos: '', oneTime: '', monthly: '' },
  ]);
});

ok('Regenerate keeps the prices the rep typed; rows for other things (an old AI-filled Excel item) are dropped', () => {
  const before = [
    { name: 'E-Tel 65" Smart Board', speed: '', qos: '', oneTime: '418,464.00', monthly: '' },
    { name: 'enet', speed: '100 Mbps', qos: 'Gold', oneTime: '5000', monthly: '12000' },
  ];
  assert.deepStrictEqual(ps.productInvestment(schema, products, before), [
    { name: 'enet', speed: '100 Mbps', qos: 'Gold', oneTime: '5000', monthly: '12000' },
    { name: 'Kaspersky End Point Security', speed: '', qos: '', oneTime: '', monthly: '' },
  ]);
});

ok('a template without the table: nothing is added', () => {
  assert.strictEqual(ps.productInvestment(schema.filter(t => t.name !== 'investment'), products), null);
});

console.log(`\n${passed} passed`);
