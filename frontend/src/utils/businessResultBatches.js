const normalizeCompanyName = value => String(value || '')
  .toLowerCase()
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/\b(?:private|pvt|limited|ltd|plc|incorporated|inc)\b/g, ' ')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim()
  .replace(/\s+/g, ' ');

export const getUniqueBusinessBatch = (existingResults, candidates, limit = 10) => {
  const seen = new Set(
    existingResults
      .map(row => normalizeCompanyName(row?.['Company Name']))
      .filter(Boolean)
  );
  const nextBatch = [];

  for (const candidate of candidates) {
    const key = normalizeCompanyName(candidate?.['Company Name']);
    if (!key || seen.has(key)) continue;

    seen.add(key);
    nextBatch.push(candidate);
    if (nextBatch.length === limit) break;
  }

  return nextBatch;
};
