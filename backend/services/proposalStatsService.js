// The numbers of the admin Analytics page (Proposal Hub): proposals generated in a date range, what happened to them, by type, month and
// section. Everything is read from the stored proposals (status, statusHistory); nothing new is saved.
//   sent       the proposal reached the customer at least once (a Sent, Revised, Revised & Sent, Confirmed or Completed event)
//   revised1/2 it has a V1 / V2 step (docs.buildSteps: a revision after it was sent)
//   confirmed  it was Confirmed at some point (Completed counts: it can only follow Confirmed)
//   rejected   its current status is Rejected after it was sent (a Draft thrown away is not a customer rejection)
//   pending    sent, and still waiting for the customer (not confirmed, not rejected)
// Rates are of `sent`, rounded to one decimal; null when nothing was sent.
const docs = require('./proposalDocsService');
const { sectionOf } = require('./proposalReportService');

const STATUSES = docs.STATUSES; // Draft, Sent, Revised, Revised & Sent, Confirmed, Completed, Rejected
const TYPES = [['product', 'Product'], ['solution', 'Solution'], ['productSolution', 'Product+Solution']];
const SENT_EVENTS = ['Sent', 'Revised', 'Revised & Sent', 'Confirmed', 'Completed'];
const NO_SECTION = 'Not set';

const time = v => { const t = Date.parse(v || ''); return Number.isNaN(t) ? null : t; };
const rate = (n, of) => (of ? Math.round((n / of) * 1000) / 10 : null);

// What happened to one proposal
function factsOf(p) {
  const history = p.statusHistory || [];
  const seen = s => history.some(e => e && e.status === s);
  const versions = docs.buildSteps(history).filter(s => !s.finalStep).map(s => s.number);
  const revisions = versions.length ? Math.max(...versions) : 0;
  const sent = SENT_EVENTS.some(seen);
  const confirmed = seen('Confirmed') || seen('Completed');
  const rejected = p.status === 'Rejected' && sent;
  return {
    sent, confirmed, rejected, revisions,
    completed: seen('Completed'),
    pending: sent && !confirmed && !rejected,
    status: STATUSES.includes(p.status) ? p.status : 'Draft',
    type: TYPES.some(([k]) => k === p.proposalType) ? p.proposalType : 'product',
    section: sectionOf(docs.baseRefOf(p)).section || NO_SECTION,
    subSection: sectionOf(docs.baseRefOf(p)).subSection || NO_SECTION
  };
}

// 'YYYY-MM' of a timestamp in the viewer's time zone (tzOffset: minutes, as Date#getTimezoneOffset gives it)
function monthOf(t, tzOffset) {
  const d = new Date(t - (Number(tzOffset) || 0) * 60000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

// Every month from the first to the last one (inclusive), so a quiet month shows as 0 instead of being skipped
function monthsBetween(first, last) {
  const out = [];
  let [y, m] = first.split('-').map(Number);
  const [ly, lm] = last.split('-').map(Number);
  while (y < ly || (y === ly && m <= lm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

function buildStats(proposals, { from, to, tzOffset = 0 } = {}) {
  const start = time(from);
  const end = time(to);
  const list = (proposals || [])
    .filter(p => p && time(p.createdAt) !== null)
    .filter(p => (start === null || time(p.createdAt) >= start) && (end === null || time(p.createdAt) < end))
    .map(p => ({ t: time(p.createdAt), ...factsOf(p) }));

  const count = pred => list.filter(pred).length;
  const sent = count(f => f.sent);
  const confirmed = count(f => f.confirmed);
  const rejected = count(f => f.rejected);

  const totals = {
    generated: list.length,
    sent,
    revised1: count(f => f.revisions >= 1),
    revised2: count(f => f.revisions >= 2),
    confirmed,
    completed: count(f => f.completed),
    rejected,
    pending: count(f => f.pending),
    confirmationRate: rate(confirmed, sent),
    rejectionRate: rate(rejected, sent)
  };

  const byStatus = STATUSES.map(status => ({ status, count: count(f => f.status === status) }));

  const byType = TYPES.map(([key, label]) => {
    const own = list.filter(f => f.type === key);
    const s = own.filter(f => f.sent).length;
    const c = own.filter(f => f.confirmed).length;
    return { type: key, label, generated: own.length, sent: s, confirmed: c, confirmationRate: rate(c, s) };
  });

  const sections = [...new Set(list.map(f => f.section))];
  const bySection = sections
    .map(section => ({ section, generated: count(f => f.section === section) }))
    .sort((a, b) => (a.section === NO_SECTION) - (b.section === NO_SECTION) || b.generated - a.generated || a.section.localeCompare(b.section));

  // every section with its sub-sections (SME: WPC1, WPSE, ...), so the page can show the sub-section details of one section
  const subKeys = [...new Set(list.map(f => `${f.section}\u0000${f.subSection}`))];
  const bySubSection = subKeys
    .map(key => {
      const [section, subSection] = key.split('\u0000');
      const own = list.filter(f => f.section === section && f.subSection === subSection);
      return { section, subSection, generated: own.length, sent: own.filter(f => f.sent).length, confirmed: own.filter(f => f.confirmed).length };
    })
    .sort((a, b) => a.section.localeCompare(b.section) || (a.subSection === NO_SECTION) - (b.subSection === NO_SECTION) || b.generated - a.generated || a.subSection.localeCompare(b.subSection));

  const months = list.map(f => monthOf(f.t, tzOffset)).sort();
  const byMonth = months.length
    ? monthsBetween(months[0], months[months.length - 1]).map(month => {
      const own = list.filter(f => monthOf(f.t, tzOffset) === month);
      const s = own.filter(f => f.sent).length;
      const c = own.filter(f => f.confirmed).length;
      return { month, generated: own.length, sent: s, confirmed: c, confirmationRate: rate(c, s) };
    })
    : [];

  return { totals, byStatus, byType, bySection, bySubSection, byMonth };
}

module.exports = { buildStats, factsOf, monthOf, monthsBetween, NO_SECTION };
