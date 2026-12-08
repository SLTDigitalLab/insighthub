const assert = require('assert');
const { normalizeDataSource, normalizeLeadDataSources } = require('../services/leadSourceService');

assert.strictEqual(
  normalizeDataSource('Google Maps + Google Search + RainbowPages + Booking'),
  'Google Search + Google Maps + Rainbow Pages + Booking.com'
);
assert.strictEqual(
  normalizeDataSource(['Google Maps Search', 'Rainbow Pages']),
  'Google Maps + Rainbow Pages'
);
assert.strictEqual(
  normalizeDataSource('Google Search + LinkedIn'),
  'Google Search + LinkedIn'
);

const original = { 'Company Name': 'Example', 'Data Source': 'Google search' };
const normalized = normalizeLeadDataSources([original]);
assert.strictEqual(normalized[0]['Data Source'], 'Google Search');
assert.strictEqual(original['Data Source'], 'Google search');
assert.strictEqual(normalizeLeadDataSources([null])[0], null);

console.log('leadSourceService tests passed');
