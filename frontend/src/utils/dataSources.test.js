import assert from 'node:assert/strict';
import test from 'node:test';
import { rowHasDataSource } from './dataSources.js';

test('matches one source within combined attributions', () => {
  const row = { 'Data Source': 'Google Maps + Google Search + Rainbow Pages + Booking.com' };

  assert.equal(rowHasDataSource(row, 'Google Search'), true);
  assert.equal(rowHasDataSource(row, 'Google Maps'), true);
  assert.equal(rowHasDataSource(row, 'Rainbow Pages'), true);
  assert.equal(rowHasDataSource(row, 'Booking.com'), true);
});

test('accepts array attributions and does not confuse Maps with Search', () => {
  const row = { 'Data Source': ['Google Maps', 'RainbowPages'] };

  assert.equal(rowHasDataSource(row, 'Google Maps'), true);
  assert.equal(rowHasDataSource(row, 'Rainbow Pages'), true);
  assert.equal(rowHasDataSource(row, 'Google Search'), false);
});

test('matches Booking.com in mixed-case and combined source labels', () => {
  const row = { 'Data Source': 'Google Search + BOOKING.COM' };

  assert.equal(rowHasDataSource(row, 'Booking.com'), true);
});

test('all sources includes rows without a source; specific filters do not', () => {
  const row = { 'Company Name': 'Example' };

  assert.equal(rowHasDataSource(row, 'all'), true);
  assert.equal(rowHasDataSource(row, 'Google Search'), false);
});
