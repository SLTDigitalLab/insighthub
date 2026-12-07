const KNOWN_SOURCES = [
  { label: 'Google Search', pattern: /\bgoogle\s+search\b|\bgoogle\b(?!\s+maps?\b)/i },
  { label: 'Google Maps', pattern: /\bgoogle\s+maps?\b/i },
  { label: 'Rainbow Pages', pattern: /\brainbow\s*pages?\b|\brainbowpages\b/i },
  { label: 'Booking.com', pattern: /\bbooking(?:\.com)?\b/i }
];

function normalizeDataSource(value) {
  const sourceValues = Array.isArray(value) ? value : [value];
  const sourceText = sourceValues
    .filter(source => source !== null && source !== undefined)
    .map(String)
    .join(' + ')
    .trim();

  if (!sourceText) return value;

  const matchedSources = KNOWN_SOURCES
    .filter(source => source.pattern.test(sourceText))
    .map(source => source.label);
  const unmatchedSources = sourceText
    .split(/[+;,|]/)
    .map(source => source.trim())
    .filter(Boolean)
    .filter(source => !KNOWN_SOURCES.some(known => known.pattern.test(source)));

  return [...matchedSources, ...unmatchedSources].join(' + ');
}

function normalizeLeadDataSources(results) {
  return results.map(result => {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return result;

    return {
      ...result,
      'Data Source': normalizeDataSource(result['Data Source'])
    };
  });
}

module.exports = { normalizeDataSource, normalizeLeadDataSources };
