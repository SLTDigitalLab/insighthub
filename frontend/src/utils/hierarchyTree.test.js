//   node src/utils/hierarchyTree.test.js
import assert from 'node:assert';
import { buildHierarchy } from './hierarchyTree.js';

const user = (id, designation, boss, more = {}) => ({ id, name: id, email: `${id}@slt.com.lk`, status: 'approved', role: 'user', section: 'SME', designation, manager: boss ? { id: boss, name: boss, auto: false } : null, ...more });
const shape = nodes => nodes.map(n => (n.children.length ? { [n.user.id]: shape(n.children) } : n.user.id));

const { tree, notSet } = buildHierarchy([
  user('am2', 'Account Manager', 'mgr'), user('am1', 'Account Manager', 'mgr'), user('mgr', 'Section Manager', 'dgm'), user('dgm', 'DGM'),
  user('co', 'Chief Officer'), user('gm', 'GM'), user('alone', 'Account Manager'), user('mgr2', 'Section Manager'),
  user('gone', 'Account Manager', 'mgr', { status: 'declined' }), user('boss', 'Enterprise Administrator', null, { role: 'admin' }),
]);
// highest role first, then by name
assert.deepStrictEqual(shape(tree), ['co', 'gm', { dgm: [{ mgr: ['am1', 'am2'] }] }]);
assert.deepStrictEqual(notSet.map(u => u.id), ['mgr2', 'alone']);

// nobody disappears: a loop in old data, or a boss who is not in the list
const odd = buildHierarchy([user('a', 'Section Manager', 'b'), user('b', 'Section Manager', 'a'), user('c', 'Account Manager', 'missing')]);
const ids = [];
const walk = n => { ids.push(n.user.id); n.children.forEach(walk); };
odd.tree.forEach(walk);
assert.deepStrictEqual([...ids, ...odd.notSet.map(u => u.id)].sort(), ['a', 'b', 'c']);

console.log('hierarchyTree: ok');

// Government, Enterprise, SME columns in that order, and section admins who have no place in the reporting line listed apart
const cols = buildHierarchy([
  user('co', 'Chief Officer'), user('a-sme', 'GM', 'co'), user('b-ent', 'GM', 'co', { section: 'Enterprise Large' }), user('c-gov', 'GM', 'co', { section: 'Government' }),
  user('govsa', 'Account Manager', null, { section: 'Government', sectionAdmin: true }),
]);
assert.deepStrictEqual(shape(cols.tree), [{ co: ['c-gov', 'b-ent', 'a-sme'] }]);
assert.deepStrictEqual(cols.sectionAdmins.map(u => u.id), ['govsa']);
assert.deepStrictEqual(cols.notSet, []);
console.log('hierarchyTree columns: ok');
