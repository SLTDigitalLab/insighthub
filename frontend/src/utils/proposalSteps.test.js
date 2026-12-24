// The action of an archive row: Edit for an editable status, View otherwise and always for a view-only (extra access) proposal.
//   node src/utils/proposalSteps.test.js
import assert from 'node:assert';
import { rowActionOf } from './proposalSteps.js';

assert.strictEqual(rowActionOf({ status: 'Draft' }), 'Edit');
assert.strictEqual(rowActionOf({ status: 'Sent' }), 'View');
assert.strictEqual(rowActionOf({ status: 'Draft', viewOnly: true }), 'View', 'extra access is view only');
console.log('proposalSteps: ok');
