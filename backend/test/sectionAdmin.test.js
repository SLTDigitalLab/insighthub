// Section admins (Privileged Assignments): an admin for one business (Government / Enterprise / SME) only.
//   node test/sectionAdmin.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'section-admin-test-'));
process.env.DATA_DIR = path.join(tmp, 'data');
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });

const userService = require('../services/userService');
const scope = require('../services/adminScope');
const history = require('../services/accessHistoryService');

let passed = 0;
const ok = (name, fn) => { try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (e) { console.error(`FAIL  ${name}\n      ${e.message}`); process.exitCode = 1; } };

const add = (name, section, subSection, designation) => userService.inviteUser({ email: `${name}@slt.com.lk`, name, section, subSection, designation }).user;
const co = add('co', 'Enterprise Large', 'HQ', 'Chief Officer');
const govGm = add('govgm', 'Government', 'GOV', 'GM');
const govDgm = add('govdgm', 'Government', 'GSA', 'DGM');
const govAm = add('govam', 'Government', 'GSA', 'Account Manager');
const smeAm = add('smeam', 'SME', 'WPE', 'Account Manager');
const smeGm = add('smegm', 'SME', 'HQ', 'GM');
const govAdmin = add('govsa', 'Government', 'GOV', 'Account Manager');
const otherAdmin = add('govsa2', 'Government', 'GOV', 'Account Manager');
userService.setSectionAdmin(govAdmin.id, true);
userService.setSectionAdmin(otherAdmin.id, true);

// viewer / proposal as the app passes them
const viewer = u => ({ approved: true, role: 'user', user: { email: u.email } });
const proposalBy = u => ({ generatedBy: u.email });
const refused = (action, body) => scope.refusal('Government', action, body);

ok('a section admin looks after the business of their own section', () => {
  assert.strictEqual(userService.adminSegment(govAdmin), 'Government');
  assert.strictEqual(userService.adminSegment(govAm), '');
  assert.strictEqual(userService.verifyAccess(govAdmin.email).adminSegment, 'Government');
});
ok('not possible for a section outside the three businesses', () => {
  const u = add('carrier', 'Carrier business', 'C1', 'Account Manager');
  assert.throws(() => userService.setSectionAdmin(u.id, true), /Government, Enterprise or SME/);
});
ok('a Government GM and section admin see Government proposals, view only', () => {
  [govGm, govAdmin].forEach(u => {
    assert.strictEqual(userService.canSeeProposal(viewer(u), proposalBy(govAm)), true, u.name);
    assert.strictEqual(userService.canSeeProposal(viewer(u), proposalBy(smeAm)), false, u.name);
    assert.strictEqual(userService.canManageProposal(viewer(u), proposalBy(govAm)), false, u.name);
  });
});
ok('the list: own business and the Chief Officer, who cannot be changed', () => {
  const list = scope.usersFor('Government', userService.getAllUsers());
  const names = list.map(u => u.name).sort();
  assert.deepStrictEqual(names, ['co', 'govam', 'govdgm', 'govgm', 'govsa', 'govsa2']);
  assert.deepStrictEqual(list.filter(u => u.manageable).map(u => u.name).sort(), ['govam', 'govdgm', 'govgm']);
});
ok('adding users: own business only, never a Chief Officer or someone already elsewhere', () => {
  assert.strictEqual(refused('invite', { email: 'new@slt.com.lk', section: 'Government', designation: 'DGM' }), '');
  assert.ok(refused('invite', { email: 'new@slt.com.lk', section: 'SME' }));
  assert.ok(refused('invite', { email: 'new@slt.com.lk' }));
  assert.ok(refused('invite', { email: 'new@slt.com.lk', section: 'Government', designation: 'Chief Officer' }));
  assert.ok(refused('invite', { email: smeAm.email, section: 'Government' }));
  assert.ok(refused('invite', { email: co.email, section: 'Government' }));
});
ok('changes: only people of the own business, never admins or the Chief Officer', () => {
  assert.strictEqual(refused('action', { userId: govAm.id }), '');
  [smeAm, co, otherAdmin, govAdmin].forEach(u => assert.ok(refused('action', { userId: u.id }), u.name));
  const master = userService.users.find(u => u.role === 'admin');
  assert.ok(refused('action', { userId: master.id }));
  assert.ok(refused('action', { userId: 'nobody' }));
});
ok('section and designation stay inside the business', () => {
  assert.ok(refused('profile', { userId: govAm.id, section: 'SME' }));
  assert.strictEqual(refused('profile', { userId: govAm.id, section: 'Government' }), '');
  assert.ok(refused('designation', { userId: govAm.id, designation: 'Chief Officer' }));
  assert.strictEqual(refused('designation', { userId: govAm.id, designation: 'Section Manager' }), '');
});
ok('reports to: someone in the business, or the Chief Officer', () => {
  assert.strictEqual(refused('manager', { userId: govDgm.id, managerId: govGm.id }), '');
  assert.strictEqual(refused('manager', { userId: govGm.id, managerId: co.id }), '');
  assert.strictEqual(refused('manager', { userId: govAm.id, managerId: 'none' }), '');
  assert.ok(refused('manager', { userId: govDgm.id, managerId: smeGm.id }));
});
ok('extra access: inside the business; access given by the main admin is left alone', () => {
  const gov = { section: 'Government', subSection: 'GSB' };
  const sme = { section: 'SME', subSection: 'WPS' };
  assert.strictEqual(refused('extraAccess', { userId: govAm.id, extraAccess: [gov] }), '');
  assert.ok(refused('extraAccess', { userId: govAm.id, extraAccess: [sme] }));
  userService.setExtraAccess(govAm.id, [sme]);
  assert.strictEqual(refused('extraAccess', { userId: govAm.id, extraAccess: [sme, gov] }), '');
  assert.ok(refused('extraAccess', { userId: govAm.id, extraAccess: [gov] }));
});
ok('history: a section admin reads their own business only', () => {
  history.track('a@slt.com.lk', govAm.id, () => userService.setExtraAccess(govAm.id, []));
  history.track('a@slt.com.lk', smeAm.id, () => userService.setExtraAccess(smeAm.id, [{ section: 'SME', subSection: 'WPS' }]));
  assert.deepStrictEqual(history.list(500, 'Government').map(e => e.user.name), ['govam']);
  assert.strictEqual(history.list().length, 2);
});
ok('being made section admin is kept in the history, and can be taken away', () => {
  history.track('a@slt.com.lk', govAm.id, () => userService.setSectionAdmin(govAm.id, true));
  assert.deepStrictEqual(history.list()[0].changes, [{ field: 'Section admin', from: '', to: 'Government' }]);
  userService.setSectionAdmin(govAm.id, false);
  assert.strictEqual(userService.adminSegment(govAm), '');
});

console.log(`sectionAdmin: ${passed} passed`);

// the main administrator can give a whole other section (every sub-section of it), e.g. to a section admin
ok('extra access to a whole section: a section admin then sees it, view only', () => {
  const smeAm2 = add('smeam2', 'SME', 'WPS', 'Account Manager');
  assert.strictEqual(userService.canSeeProposal(viewer(govAdmin), proposalBy(smeAm)), false);
  history.track('a@slt.com.lk', govAdmin.id, () => userService.setExtraAccess(govAdmin.id, [{ section: 'SME', subSection: '*' }]));
  [smeAm, smeAm2].forEach(u => {
    assert.strictEqual(userService.canSeeProposal(viewer(govAdmin), proposalBy(u)), true, u.name);
    assert.strictEqual(userService.canManageProposal(viewer(govAdmin), proposalBy(u)), false, u.name);
  });
  assert.strictEqual(userService.canSeeProposal(viewer(govAdmin), proposalBy(co)), false); // another section stays hidden
  assert.strictEqual(history.list()[0].changes[0].to, 'SME (all)');
  assert.strictEqual(userService.adminSegment(govAdmin), 'Government'); // what they manage does not change
  userService.setExtraAccess(govAdmin.id, []);
  assert.strictEqual(userService.canSeeProposal(viewer(govAdmin), proposalBy(smeAm)), false);
});
