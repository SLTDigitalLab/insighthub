// The reporting line (Privileged Assignments, step 2): Account Manager -> Manager -> DGM, a GM for a whole segment (Enterprise or SME)
// and a Chief Officer. Everyone above sees the proposals below them, view only; a Manager keeps managing their direct team's.
//   node test/hierarchy.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hierarchy-test-'));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.UPLOADS_DIR = path.join(tmp, 'uploads');
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });

const userService = require('../services/userService');

let passed = 0;
const ok = (name, fn) => { try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (e) { console.error(`FAIL  ${name}\n      ${e.message}`); process.exitCode = 1; } };

const add = (name, designation, section, subSection) => userService.inviteUser({ email: `${name}@slt.com.lk`, name, section, subSection, designation }).user;
const u = {
  co: add('co', 'Chief Officer', 'SME', 'HQ'),
  gmSme: add('gm.sme', 'GM', 'SME', 'HQ'),
  gmEnt: add('gm.ent', 'GM', 'Enterprise Large', 'HQ'),
  dgm: add('dgm', 'DGM', 'SME', 'HQ'),
  mgr: add('mgr', 'Section Manager', 'SME', 'CPN'), // covers CPN and, by choice, one CPS account manager
  lead: add('lead', 'Section Manager', 'SME', 'WPE'), // a manager over managers
  am: add('am', 'Account Manager', 'SME', 'CPN'),
  amCps: add('am.cps', 'Account Manager', 'SME', 'CPS'),
  peer: add('peer', 'Section Manager', 'SME', 'EP'),
  peer2: add('peer2', 'Section Manager', 'SME', 'EP'),
  ent: add('ent', 'Account Manager', 'Enterprise Medium', 'A'),
};
const prop = (owner, refNo) => ({ refNo, generatedBy: owner.email });
const p = {
  am: prop(u.am, 'SLTM-SME-CPN-1'), amCps: prop(u.amCps, 'SLTM-SME-CPS-2'), mgr: prop(u.mgr, 'SLTM-SME-CPN-3'),
  peer: prop(u.peer, 'SLTM-SME-EP-4'), ent: prop(u.ent, 'SLTM-ENTERPRISEMEDIUM-A-5'),
};
const viewer = who => userService.verifyAccess(who.email);
const sees = who => Object.keys(p).filter(k => userService.canSeeProposal(viewer(who), p[k])).sort();
const manages = who => Object.keys(p).filter(k => userService.canManageProposal(viewer(who), p[k])).sort();

ok('the new roles are kept as chosen', () => {
  assert.strictEqual(u.dgm.designation, 'DGM');
  userService.updateDesignation(u.dgm.id, 'GM');
  userService.updateDesignation(u.dgm.id, 'DGM');
  assert.strictEqual(userService.getUserById(u.dgm.id).userType, 'SME - HQ (DGM)');
});

userService.setManager(u.amCps.id, u.mgr.id);
userService.setManager(u.mgr.id, u.lead.id);
userService.setManager(u.lead.id, u.dgm.id);

ok('a Manager manages their direct team, including an account manager of another sub-section', () => {
  assert.deepStrictEqual(manages(u.mgr), ['am', 'amCps', 'mgr']);
  assert.deepStrictEqual(sees(u.mgr), ['am', 'amCps', 'mgr']);
});
ok('a manager over managers sees everything below, view only except the direct report\'s own', () => {
  assert.deepStrictEqual(sees(u.lead), ['am', 'amCps', 'mgr']);
  assert.deepStrictEqual(manages(u.lead), ['mgr']);
});
ok('a DGM sees everyone reporting up to them, view only', () => {
  assert.deepStrictEqual(sees(u.dgm), ['am', 'amCps', 'mgr']);
  assert.deepStrictEqual(manages(u.dgm), []);
});
ok('a GM sees their whole segment, view only; Enterprise is Large and Medium', () => {
  assert.deepStrictEqual(sees(u.gmSme), ['am', 'amCps', 'mgr', 'peer']);
  assert.deepStrictEqual(sees(u.gmEnt), ['ent']);
  assert.deepStrictEqual(manages(u.gmSme), []);
});
ok('a Chief Officer sees everything, view only', () => {
  assert.deepStrictEqual(sees(u.co), Object.keys(p).sort());
  assert.deepStrictEqual(manages(u.co), []);
});
ok('two managers of the same sub-section do not see each other', () => {
  assert.deepStrictEqual(sees(u.peer), ['peer']);
  assert.deepStrictEqual(sees(u.peer2), []);
});
ok('an account manager sees only their own', () => {
  assert.deepStrictEqual(sees(u.am), ['am']);
});
ok('who can report to whom', () => {
  assert.throws(() => userService.setManager(u.am.id, u.dgm.id), /Section Manager/i, 'an account manager reports to a manager');
  assert.throws(() => userService.setManager(u.dgm.id, u.mgr.id), /above/i);
  assert.throws(() => userService.setManager(u.mgr.id, u.am.id), /above|manager/i);
  assert.throws(() => userService.setManager(u.lead.id, u.mgr.id), /loop/i);
  userService.setManager(u.dgm.id, u.gmSme.id);
  assert.strictEqual(userService.getUserById(u.dgm.id).managerId, u.gmSme.id);
});
ok('the Secondary Contact stays a Manager: a manager reporting to a DGM prints none', () => {
  assert.strictEqual(userService.managerContact(u.am).name, 'mgr');
  assert.strictEqual(userService.managerContact(u.lead).name, '');
});
ok('the Admin Portal is told who each person reports to (no guess for managers)', () => {
  const all = userService.getAllUsers();
  const of = x => all.find(a => a.id === x.id).manager;
  assert.strictEqual(of(u.lead).name, 'dgm');
  assert.strictEqual(of(u.peer), null);
  assert.strictEqual(of(u.am).auto, true);
});
ok('a demoted person\'s old link no longer gives access', () => {
  userService.updateDesignation(u.dgm.id, 'Account Manager');
  assert.deepStrictEqual(sees(u.dgm), []);
  userService.updateDesignation(u.dgm.id, 'DGM');
});

console.log(`\n${passed} passed`);

// someone asking for access cannot pick a senior role for themselves (only an admin sets those)
{
  const r = userService.requestAccess({ name: 'x', email: 'self@slt.com.lk', section: 'SME', subSection: 'CPN', designation: 'Chief Officer' });
  try { assert.strictEqual(r.user.designation, 'Account Manager'); console.log('  ok  a self request cannot ask for a senior role'); }
  catch (e) { console.error(`FAIL  a self request cannot ask for a senior role\n      ${e.message}`); process.exitCode = 1; }
}
