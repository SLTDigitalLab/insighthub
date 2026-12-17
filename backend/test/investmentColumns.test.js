// "Your Investment" columns the rep chose (Phase 2 v4 #2): the Product template's table is rebuilt from fields.investmentColumns.
//   node test/investmentColumns.test.js
const assert = require('assert');
const PizZip = require('pizzip');
const render = require('../services/renderService');
const store = require('../services/templateStoreService');
const inv = require('../services/investmentColumnsService');

let passed = 0;
const ok = async (name, fn) => { try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (e) { console.error(`FAIL  ${name}\n      ${e.message}`); process.exitCode = 1; } };

const rows = [
  { description: 'Enet', bandwidth: '100 Mbps', qosTemplate: 'Gold', oneTimeCharge: '5000', monthlyRental: '12000', extra1: 'Rack A' },
  { description: 'WiFi', bandwidth: '', qosTemplate: '', oneTimeCharge: '1000', monthlyRental: '', extra1: 'Rack B' },
];
const entry = store.getActive('product');
const tableOf = async cols => {
  const out = await render.fillTemplate(store.readFile(entry.id), entry, { companyName: 'T', requirements: [], investment: rows, investmentColumns: cols });
  const x = new PizZip(out).file('word/document.xml').asText();
  const i = x.indexOf('Enet');
  const t = x.slice(x.lastIndexOf('<w:tbl>', i), x.indexOf('</w:tbl>', i) + 8);
  return {
    grid: (t.match(/<w:gridCol w:w="(\d+)"/g) || []).map(g => Number(/"(\d+)"/.exec(g)[1])),
    rows: (t.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []).map(r => (r.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || []).map(c => c.replace(/<[^>]+>/g, ''))),
  };
};

(async () => {
  await ok('no list: the template table is printed as it was', async () => {
    const t = await tableOf(undefined);
    assert.strictEqual(t.grid.length, 5);
    assert.deepStrictEqual(t.rows[1], ['Enet', '100 Mbps', 'Gold', '5,000.00', '12,000.00']);
  });
  await ok('a removed column and an added one: same total width, values in place, renamed header', async () => {
    const t = await tableOf([{ key: 'description', label: '' }, { key: 'extra1', label: 'Server spec' }, { key: 'oneTimeCharge', label: '' }, { key: 'monthlyRental', label: 'Monthly (LKR)' }]);
    assert.strictEqual(t.grid.reduce((a, b) => a + b, 0), 10530);
    assert.deepStrictEqual(t.rows[0], ['Name/ Description', 'Server spec', 'One Time Charge(LKR)', 'Monthly (LKR)']);
    assert.deepStrictEqual(t.rows[1], ['Enet', 'Rack A', '5,000.00', '12,000.00']);
    assert.strictEqual(t.rows.length, 3);
  });
  await ok('unknown keys, duplicates and an empty list are ignored', () => {
    const std = ['description', 'bandwidth'];
    assert.deepStrictEqual(inv.normalize([{ key: 'description' }, { key: 'description' }, { key: 'evil' }, { key: 'extra9' }, { key: 'extra2', label: '  Spec  ' }], std), [{ key: 'description', label: '' }, { key: 'extra2', label: 'Spec' }]);
    assert.strictEqual(inv.normalize([], std), null);
    assert.strictEqual(inv.normalize('x', std), null);
  });
  await ok('Product + Solution: the same, with the columns stored in __meta and the extra values kept by sanitize', async () => {
    const psr = require('../services/productSolutionRenderService');
    const schemaSvc = require('../services/solutionSchemaService');
    const e = store.getActive('productSolution');
    const schema = schemaSvc.buildSchema(e.tags);
    const values = schemaSvc.sanitize(schema, { investment: [
      { name: 'Enet', speed: '100 Mbps', qos: 'Gold', oneTime: '5000', monthly: '12000', extra2: 'Rack A', evil: 'x' },
    ] });
    assert.strictEqual(values.investment[0].extra2, 'Rack A');
    assert.strictEqual(values.investment[0].evil, undefined);
    const run = async meta => {
      const out = await psr.fill(store.readFile(e.id), e.tags, { ...values, __meta: meta }, { products: [] });
      const x = new PizZip(out).file('word/document.xml').asText();
      const i = x.indexOf('Enet');
      const t = x.slice(x.lastIndexOf('<w:tbl>', i), x.indexOf('</w:tbl>', i) + 8);
      return { grid: (t.match(/<w:gridCol w:w="(\d+)"/g) || []).length, rows: (t.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []).map(r => (r.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || []).map(c => c.replace(/<[^>]+>/g, ''))) };
    };
    assert.strictEqual((await run({})).grid, 5);
    const t = await run({ investmentColumns: [{ key: 'name', label: '' }, { key: 'extra2', label: 'Server spec' }, { key: 'monthly', label: '' }] });
    assert.strictEqual(t.grid, 3);
    assert.deepStrictEqual(t.rows[0], ['Name/ Description', 'Server spec', 'Monthly Rental Without Taxes(LKR)']);
    assert.deepStrictEqual(t.rows[1], ['Enet', 'Rack A', '12,000.00']);
  });
  await ok('extra tables: printed after the investment table in both templates; braces in cells stay text; bad input dropped', async () => {
    const et = require('../services/extraTablesService');
    const tables = [{ title: 'Server spec', header: false, rows: [['VRAM', '16 GB {name}'], ['VCPU', '8']] }, { title: 'Packages', header: true, rows: [['Package', 'Speed'], ['Gold', '100 Mbps']] }];
    const grab = async buf => {
      const x = new PizZip(buf).file('word/document.xml').asText();
      const i = x.indexOf('Server spec');
      assert.ok(i > 0, 'title printed');
      assert.ok(!x.includes('EXTRATABLESMARKER'));
      return { txt: x.slice(i, i + 4000).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|'), before: x.slice(0, i) };
    };
    const a = await render.fillTemplate(store.readFile(entry.id), entry, { companyName: 'T', requirements: [], investment: rows, extraTables: tables });
    const ga = await grab(a);
    assert.ok(ga.txt.includes('VRAM|16 GB {name}|VCPU|8'), ga.txt.slice(0, 200));
    assert.ok(ga.before.lastIndexOf('Enet') > 0, 'after the investment table');
    const psr = require('../services/productSolutionRenderService');
    const schemaSvc = require('../services/solutionSchemaService');
    const e = store.getActive('productSolution');
    const values = schemaSvc.sanitize(schemaSvc.buildSchema(e.tags), { investment: [{ name: 'Enet' }] });
    const b = await grab(await psr.fill(store.readFile(e.id), e.tags, { ...values, __meta: { extraTables: tables } }, { products: [] }));
    assert.ok(b.txt.includes('Packages'), 'second table');
    assert.deepStrictEqual(et.normalize([{ rows: [[' a ', 'b'], ['c']] }, { rows: [['', '']] }, 'x', { title: 't', rows: 'no' }]), [{ title: '', header: false, rows: [['a', 'b'], ['c', '']] }]);
    assert.strictEqual(et.normalize(Array(9).fill({ rows: [['x']] })).length, 5);
  });
  console.log(`${passed} passed`);
})();
