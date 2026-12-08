export const DATA_SOURCE_FILTERS = [
  { id: 'Google Search', pattern: /\bgoogle\s+search\b|\bgoogle\b(?!\s+maps?\b)/i, activeColor: '#10b981', idleColor: 'rgba(16, 185, 129, 0.12)', idleTextColor: '#059669' },
  { id: 'Google Maps', pattern: /\bgoogle\s+maps?\b/i, activeColor: '#3b82f6', idleColor: 'rgba(59, 130, 246, 0.12)', idleTextColor: '#2563eb' },
  { id: 'Rainbow Pages', pattern: /\brainbow\s*pages?\b|\brainbowpages\b/i, activeColor: '#6366f1', idleColor: 'rgba(99, 102, 241, 0.12)', idleTextColor: '#4f46e5' },
  { id: 'Booking.com', pattern: /\bbooking(?:\.com)?\b/i, activeColor: '#f59e0b', idleColor: 'rgba(245, 158, 11, 0.12)', idleTextColor: '#d97706' }
];

export const rowHasDataSource = (row, filter) => {
  if (filter === 'all') return true;
  const value = row['Data Source'];
  const source = (Array.isArray(value) ? value.join(' + ') : String(value || '')).trim();
  const sourceFilter = DATA_SOURCE_FILTERS.find(item => item.id === filter);
  return Boolean(sourceFilter && sourceFilter.pattern.test(source));
};
