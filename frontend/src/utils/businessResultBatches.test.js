import assert from 'node:assert/strict';
import test from 'node:test';
import { getUniqueBusinessBatch } from './businessResultBatches.js';

test('returns up to ten new businesses and excludes name variants already shown', () => {
  const existing = [{ 'Company Name': 'Amaya Hills (Pvt) Ltd' }];
  const candidates = [
    { 'Company Name': 'AMAYA HILLS LIMITED' },
    ...Array.from({ length: 12 }, (_, index) => ({ 'Company Name': `New Hotel ${index + 1}` }))
  ];

  const nextBatch = getUniqueBusinessBatch(existing, candidates);

  assert.equal(nextBatch.length, 10);
  assert.equal(nextBatch[0]['Company Name'], 'New Hotel 1');
  assert.equal(nextBatch.some(row => row['Company Name'].includes('Amaya')), false);
});

test('does not fall back to duplicates or unnamed candidates', () => {
  const existing = [{ 'Company Name': 'Radisson Hotel Kandy' }];
  const candidates = [
    { 'Company Name': 'Radisson Hotel Kandy' },
    { 'Company Name': 'Radisson Hotel Kandy Pvt Ltd' },
    { Industry: 'Hospitality' }
  ];

  assert.deepEqual(getUniqueBusinessBatch(existing, candidates), []);
});
