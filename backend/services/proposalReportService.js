// The admin proposal report (the client's "Sample Report Format"): one row per generated proposal, in this column order:
//   Ref Number | Section | Sub Section | Prepared By | Customer Company | Proposal Type | Date | Last updated Date | Current Proposal Status
// Everything is read from the stored proposal; nothing new is saved.
//   Ref Number   the reference of the latest document: <base>-Vn after a revision (the same rule the documents print, docs.stepRef)
//   Section /    the 2nd and 3rd parts of the base reference (SLTM-<SEC>-<SUB>-...): the creator's section when the proposal was made.
//   Sub Section  Blank for a bare "SLTM-" (a creator with no section, e.g. an admin).
//   Date         when the proposal was generated (createdAt)
//   Last updated the latest status change or content version
const docs = require('./proposalDocsService');
const { SECTIONS } = require('./userService');

const TYPE_LABELS = { product: 'Product', solution: 'Solution', productSolution: 'Product+Solution' };

// The reference token of a section is its name in upper case, letters and digits only (refService.solutionSectionOf): map it back
const norm = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const SECTION_BY_TOKEN = Object.fromEntries((SECTIONS || []).map(s => [norm(s), s]));

function sectionOf(baseRef) {
  const [prefix, sec, sub] = String(baseRef || '').trim().split('-');
  if (prefix !== 'SLTM' || !sec || !sub) return { section: '', subSection: '' };
  // old references were made when SME was called REBM (the section was renamed): they count as SME
  return { section: sec === 'REBM' ? 'SME' : (SECTION_BY_TOKEN[sec] || sec), subSection: sub };
}

// The reference of the latest document the proposal has. A Rejected step prints the base, so it is skipped: the last document before it counts.
function latestRef(p) {
  const base = docs.baseRefOf(p);
  const steps = docs.buildSteps(p.statusHistory || []);
  for (let i = steps.length - 1; i >= 0; i--) {
    if (steps[i].event.status !== 'Rejected') return docs.stepRef(base, steps[i]);
  }
  return base;
}

const time = v => { const t = Date.parse(v || ''); return Number.isNaN(t) ? null : t; };

function lastUpdatedOf(p) {
  const times = [p.createdAt, ...(p.statusHistory || []).map(e => e && e.createdAt), ...(p.versions || []).map(v => v && v.createdAt)].map(time).filter(t => t !== null);
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}

function toRow(p) {
  return {
    refNo: latestRef(p),
    ...sectionOf(docs.baseRefOf(p)),
    preparedBy: p.generatedBy || '',
    customerCompany: p.companyName || (p.fields && p.fields.companyName) || '',
    proposalType: TYPE_LABELS[p.proposalType] || TYPE_LABELS.product,
    createdAt: time(p.createdAt) === null ? null : new Date(time(p.createdAt)).toISOString(),
    updatedAt: lastUpdatedOf(p),
    status: p.status || ''
  };
}

// Rows of the proposals generated in [from, to) (ISO timestamps; either may be left out), oldest first
function buildReport(proposals, { from, to } = {}) {
  const start = time(from);
  const end = time(to);
  return (proposals || [])
    .filter(p => p && time(p.createdAt) !== null)
    .filter(p => (start === null || time(p.createdAt) >= start) && (end === null || time(p.createdAt) < end))
    .sort((a, b) => time(a.createdAt) - time(b.createdAt))
    .map(toRow);
}

module.exports = { buildReport, toRow, sectionOf, latestRef, lastUpdatedOf };
