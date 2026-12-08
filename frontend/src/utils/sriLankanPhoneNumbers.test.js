import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatSriLankanPhoneNumber,
  normalizeLeadContactNumbers
} from './sriLankanPhoneNumbers.js';

test('formats domestic and international Sri Lankan numbers consistently', () => {
  assert.equal(formatSriLankanPhoneNumber('081 223 4365'), '+94 81 223 4365');
  assert.equal(formatSriLankanPhoneNumber('0777694580'), '+94 77 769 4580');
  assert.equal(formatSriLankanPhoneNumber('+94 812 234 365'), '+94 81 223 4365');
  assert.equal(formatSriLankanPhoneNumber('0094 71 234 5678'), '+94 71 234 5678');
});

test('formats each phone in lists and preserves values that are not valid Sri Lankan numbers', () => {
  assert.equal(
    formatSriLankanPhoneNumber('0812054908, 0777694580'),
    '+94 81 205 4908, +94 77 769 4580'
  );
  assert.equal(formatSriLankanPhoneNumber('N/A'), 'N/A');
  assert.equal(formatSriLankanPhoneNumber('+1 202 555 0199'), '+1 202 555 0199');
});

test('normalizes contact numbers in result rows without mutating input', () => {
  const original = { 'Company Name': 'Example', 'Contact Number': '0812054908' };
  const normalized = normalizeLeadContactNumbers([original]);

  assert.equal(normalized[0]['Contact Number'], '+94 81 205 4908');
  assert.equal(original['Contact Number'], '0812054908');
});
