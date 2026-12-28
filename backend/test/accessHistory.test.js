// Access history (Privileged Assignments, step 3): every change to a user's access is kept with who made it, when, and old -> new.
//   node test/accessHistory.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'access-history-test-'));
process.env.DATA_DIR = path.join(tmp, 'data');
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });

const userService = require('../services/userService');
const history = require('../services/accessHistoryService');

let passed = 0;
const ok = (name, fn) => { try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (e) { console.error(`FAIL  ${name}\n      ${e.message}`); process.exitCode = 1; } };

const ADMIN = 'admin@slt.com.lk';
const invite = (name, designation, subSection) => ({ email: `${name}@slt.com.lk`, name, section: 'SME', subSection, designation });
const mgr = userService.inviteUser(invite('mgr', 'Section Manager', 'WPE')).user;
const dgm = userService.inviteUser(invite('dgm', 'DGM', 'HQ')).user;
const last = () => history.list()[0];
const count = () => history.list().length;

ok('nothing is listed before the first change', () => assert.deepStrictEqual(history.list(), []));

ok('adding a user is kept', () => {
  const { user, isNew } = history.track(ADMIN, 'am@slt.com.lk', () => userService.inviteUser(invite('am', 'Account Manager', 'WPE')));
  assert.strictEqual(isNew, true); // the change's own result comes back
  const e = last();
  assert.deepStrictEqual(e.user, { id: user.id, name: 'am', email: 'am@slt.com.lk' });
  assert.strictEqual(e.by, ADMIN);
  assert.ok(!Number.isNaN(Date.parse(e.at)));
  assert.deepStrictEqual(e.changes.find(c => c.field === 'Access'), { field: 'Access', from: '', to: 'Approved' });
  assert.deepStrictEqual(e.changes.find(c => c.field === 'Section'), { field: 'Section', from: '', to: 'SME - WPE' });
});
const am = userService.getUserByEmail('am@slt.com.lk');

ok('extra access: given and removed', () => {
  history.track(ADMIN, mgr.id, () => userService.setExtraAccess(mgr.id, [{ section: 'SME', subSection: 'WPS' }]));
  assert.deepStrictEqual(last().changes, [{ field: 'Extra access', from: '', to: 'SME - WPS' }]);
  history.track(ADMIN, mgr.id, () => userService.setExtraAccess(mgr.id, []));
  assert.deepStrictEqual(last().changes, [{ field: 'Extra access', from: 'SME - WPS', to: '' }]);
});
ok('reports to: shown by name', () => {
  history.track(ADMIN, mgr.id, () => userService.setManager(mgr.id, dgm.id));
  assert.deepStrictEqual(last().changes, [{ field: 'Reports to', from: 'Not set', to: 'dgm' }]);
  history.track(ADMIN, am.id, () => userService.setManager(am.id, 'none'));
  assert.deepStrictEqual(last().changes, [{ field: 'Reports to', from: 'Automatic', to: 'Nobody' }]);
});
ok('designation and section', () => {
  history.track(ADMIN, am.id, () => userService.updateSectionProfile(am.id, { section: 'SME', subSection: 'EP' }));
  assert.deepStrictEqual(last().changes, [{ field: 'Section', from: 'SME - WPE', to: 'SME - EP' }]);
  history.track(ADMIN, dgm.id, () => userService.updateDesignation(dgm.id, 'GM'));
  assert.deepStrictEqual(last().changes, [{ field: 'Designation', from: 'DGM', to: 'GM' }]);
});
ok('saving without a change is not kept', () => {
  const before = count();
  history.track(ADMIN, dgm.id, () => userService.updateDesignation(dgm.id, 'GM'));
  assert.strictEqual(count(), before);
});
ok('a refused change is not kept, and its error still comes through', () => {
  const before = count();
  assert.throws(() => history.track(ADMIN, am.id, () => userService.setManager(am.id, 'nobody-known')), /Section Manager/);
  assert.strictEqual(count(), before);
});
ok('revoke, approve and delete', () => {
  history.track(ADMIN, am.id, () => userService.revokeAccess(am, 'Admin Portal'));
  assert.deepStrictEqual(last().changes, [{ field: 'Access', from: 'Approved', to: 'Revoked' }]);
  history.track(ADMIN, am.id, () => userService.approveUser(am, 'Admin Portal'));
  assert.deepStrictEqual(last().changes, [{ field: 'Access', from: 'Revoked', to: 'Approved' }]);
  history.track(ADMIN, am.id, () => userService.declineUser(am, 'x', 'Admin Portal'));
  assert.deepStrictEqual(last().changes, [{ field: 'Access', from: 'Approved', to: 'Declined' }]);
  history.track(ADMIN, am.id, () => userService.deleteUser(am));
  assert.deepStrictEqual(last().changes, [{ field: 'Access', from: 'Declined', to: 'Deleted' }]);
  assert.strictEqual(last().user.email, 'am@slt.com.lk');
});
ok('newest first, limited, and a damaged line does not hide the rest', () => {
  const all = count();
  fs.appendFileSync(path.join(process.env.DATA_DIR, 'access_history.jsonl'), '{"at": broken\n');
  assert.strictEqual(count(), all);
  assert.strictEqual(history.list(2).length, 2);
  assert.strictEqual(history.list(2)[0].changes[0].to, 'Deleted');
});
ok('the change is still made when the history cannot be written', () => {
  const file = path.join(process.env.DATA_DIR, 'access_history.jsonl');
  fs.rmSync(file); fs.mkdirSync(file);
  const error = console.error; console.error = () => {};
  try { history.track(ADMIN, dgm.id, () => userService.updateDesignation(dgm.id, 'DGM')); } finally { console.error = error; }
  assert.strictEqual(userService.getUserById(dgm.id).designation, 'DGM');
});

console.log(`\n${passed} passed`);
