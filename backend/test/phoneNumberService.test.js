const assert = require('assert');
const {
  formatSriLankanPhoneNumber,
  normalizeLeadContactNumbers
} = require('../services/phoneNumberService');

assert.strictEqual(formatSriLankanPhoneNumber('081 223 4365'), '+94 81 223 4365');
assert.strictEqual(formatSriLankanPhoneNumber('0777694580'), '+94 77 769 4580');
assert.strictEqual(formatSriLankanPhoneNumber('+94 812 234 365'), '+94 81 223 4365');
assert.strictEqual(formatSriLankanPhoneNumber('0094 71 234 5678'), '+94 71 234 5678');
assert.strictEqual(formatSriLankanPhoneNumber('N/A'), 'N/A');
assert.strictEqual(
  formatSriLankanPhoneNumber('0812054908, 0777694580'),
  '+94 81 205 4908, +94 77 769 4580'
);
assert.strictEqual(formatSriLankanPhoneNumber('+1 202 555 0199'), '+1 202 555 0199');

const original = { 'Company Name': 'Example', 'Contact Number': '0812054908' };
const normalized = normalizeLeadContactNumbers([original]);
assert.strictEqual(normalized[0]['Contact Number'], '+94 81 205 4908');
assert.strictEqual(original['Contact Number'], '0812054908');

console.log('phoneNumberService tests passed');
