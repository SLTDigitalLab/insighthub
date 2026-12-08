// Phase 2 #4: the Section Manager of a user, chosen by an admin (or the one of the same section / sub-section), is the Secondary
// Contact of the user's proposals: the Product proposal fields rebm*, and the rebm* tags of a Solution / Product + Solution template
// (filled from the manager's account, never asked from the AI agent). Runs against a temporary data folder.
//   node test/sectionManager.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'section-manager-test-'));
process.env.DATA_DIR = path.join(tmp, 'data');
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });

const userService = require('../services/userService');
const { resolveRep } = require('../services/draftService');
const schemaSvc = require('../services/solutionSchemaService');

let passed = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => { passed += 1; console.log(`  ok  ${name}`); }).catch(e => { console.error(`FAIL  ${name}\n      ${e.message}`); process.exitCode = 1; });

(async () => {
  const am = userService.inviteUser({ email: 'am@slt.com.lk', name: 'Account Person', section: 'SME', subSection: 'CPN', mobileNumber: '0711111111' }).user;
  const cpn = userService.inviteUser({ email: 'chandima@slt.com.lk', name: 'Chandima Dharmadasa', section: 'SME', subSection: 'CPN', designation: 'Section Manager', mobileNumber: '0714037578' }).user;
  const ep = userService.inviteUser({ email: 'ep@slt.com.lk', name: 'EP Manager', section: 'SME', subSection: 'EP', designation: 'Section Manager' }).user;
  const mob = userService.inviteUser({ email: 'mob@mobitel.lk', name: 'No Sub Section', company: 'Mobitel', section: 'Mobitel SME' }).user;

  await ok('automatic: the one Section Manager of the same section and sub-section', () => {
    const m = userService.managerOf(am);
    assert.strictEqual(m.user.id, cpn.id); assert.strictEqual(m.auto, true);
    assert.deepStrictEqual(userService.managerContact(am), { name: 'Chandima Dharmadasa', designation: 'Regional Enterprise Business Manager', phone: '0714037578', email: 'chandima@slt.com.lk', division: 'SME - CPN' });
    assert.strictEqual(userService.managerOf(mob), null, 'no sub-section: no automatic manager');
    assert.deepStrictEqual(userService.managerContact(mob), { name: '', designation: '', phone: '', email: '', division: '' });
  });

  await ok('an admin chooses another Section Manager, none, or back to automatic', () => {
    userService.setManager(am.id, ep.id);
    assert.strictEqual(userService.managerOf(am).user.id, ep.id); assert.strictEqual(userService.managerOf(am).auto, false);
    assert.strictEqual(userService.getAllUsers().find(u => u.id === am.id).manager.name, 'EP Manager');
    userService.setManager(am.id, 'none');
    assert.strictEqual(userService.managerOf(am), null);
    userService.setManager(am.id, '');
    assert.strictEqual(userService.managerOf(am).user.id, cpn.id);
    assert.throws(() => userService.setManager(am.id, mob.id), /Section Manager/, 'an Account Manager cannot be chosen');
    assert.throws(() => userService.setManager(cpn.id, cpn.id), /Section Manager/, 'not oneself');
  });

  await ok('Product proposal: resolveRep carries the manager for the rebm* fields', () => {
    assert.strictEqual(resolveRep({ email: 'am@slt.com.lk' }).manager.name, 'Chandima Dharmadasa');
    assert.strictEqual(resolveRep({ email: 'unknown@slt.com.lk' }).manager.name, '');
  });

  await ok('Solution templates: rebm* tags are filled from the manager, never from the agent, and are not "missing"', () => {
    const schema = schemaSvc.buildSchema(['customer', 'rebmName', 'rebmPhone', 'rebmDivision'].map(name => ({ name, type: 'text', context: '' })));
    assert.deepStrictEqual(schemaSvc.agentSchema(schema).map(t => t.name), ['customer'], 'the agent is not asked for them');
    const raw = { values: { customer: 'ACME', rebmName: 'Coordinated SLT Manager from the sheet' }, userSource: [{ tag: 'rebmName', field: 'name' }] };
    const r = schemaSvc.validate(schema, raw, { cells: [] }, [], resolveRep({ email: 'am@slt.com.lk' }));
    assert.strictEqual(r.values.rebmName, 'Chandima Dharmadasa'); assert.strictEqual(r.values.rebmPhone, '0714037578'); assert.strictEqual(r.values.rebmDivision, 'SME - CPN');
    assert.ok(!r.missing.some(n => n.startsWith('rebm'))); assert.ok(!r.userSource.some(u => u.tag === 'rebmName'));
    const none = schemaSvc.validate(schema, raw, { cells: [] }, [], resolveRep({ email: 'mob@mobitel.lk' }));
    assert.strictEqual(none.values.rebmName, '', 'no manager: empty'); assert.ok(!none.missing.includes('rebmName'));
  });

  await ok('Phase 2 v3: fixed contact designations (Primary = Account Manager; Secondary = Regional Enterprise Business Manager in SME, Manager elsewhere)', () => {
    assert.strictEqual(resolveRep({ email: 'am@slt.com.lk', designation: 'Administrator' }).designation, 'Account Manager', 'what the browser sends is ignored');
    assert.strictEqual(resolveRep({ email: 'chandima@slt.com.lk' }).designation, 'Account Manager', 'a Section Manager generating prints Account Manager too');
    assert.strictEqual(resolveRep({ email: 'unknown@slt.com.lk' }).designation, 'Account Manager');
    assert.strictEqual(resolveRep({ email: 'am@slt.com.lk' }).manager.designation, 'Regional Enterprise Business Manager');
    const gm = userService.inviteUser({ email: 'gov.sm@slt.com.lk', name: 'Gov Manager', section: 'Government', subSection: 'G1', designation: 'Section Manager' }).user;
    const gov = userService.inviteUser({ email: 'gov.am@slt.com.lk', name: 'Gov Person', section: 'Government', subSection: 'G1' }).user;
    assert.strictEqual(userService.managerOf(gov).user.id, gm.id);
    assert.strictEqual(userService.managerContact(gov).designation, 'Manager');
    assert.strictEqual(userService.managerContact(mob).designation, '', 'no manager: empty');
    // the creator's section decides: an Enterprise Large user with an SME manager (chosen by an admin) prints "Manager"
    const el = userService.inviteUser({ email: 'el.am@slt.com.lk', name: 'EL Person', section: 'Enterprise Large', subSection: 'WPC1' }).user;
    userService.setManager(el.id, cpn.id);
    assert.strictEqual(userService.managerContact(el).name, 'Chandima Dharmadasa');
    assert.strictEqual(userService.managerContact(el).designation, 'Manager');
  });

  console.log(`\n${passed} passed`);
  fs.rmSync(tmp, { recursive: true, force: true });
})();
