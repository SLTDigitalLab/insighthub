// The version history timeline of a proposal. Same rules as the backend (services/proposalDocsService.js buildSteps / stepRef).
// Every status change is a history event, sorted by createdAt then sequence; consecutive events are grouped into BOXES (the cards):
//  - Draft → Sent (and an edit while Draft): same box (the first, "Original"); Rejected straight from Draft ends in it too
//  - Sent / Revised & Sent → Revised: new box V1, V2, V3...; Revised → Revised & Sent: same box
//  - Confirmed, Completed and Rejected (except from Draft): always a new box, no V label
//  - a box shows its LAST event; the document reference of a box: Original and Rejected = the base reference,
//    Vn = <base>-Vn ("SLTM-V2" when the base ends with "-"); Confirmed / Completed = the reference of the last Vn before them (base if none)

export const STATUS_ORDER = ['Draft', 'Sent', 'Revised', 'Revised & Sent', 'Confirmed', 'Completed', 'Rejected'];
// Confirmed / Completed / Rejected: no V label, and (Confirmed apart, which still moves on to Completed) the end of the flow
export const isFinalStatus = status => status === 'Confirmed' || status === 'Completed' || status === 'Rejected';
// Only a Draft or a Revised proposal can be edited (Phase 2 #15). Sent / Revised & Sent are moved to Revised first; the rest are view-only.
// Same list in the backend (proposalDocsService.EDITABLE_STATUSES).
export const EDITABLE_STATUSES = ['Draft', 'Revised'];
export const isEditableStatus = status => EDITABLE_STATUSES.includes(status || 'Draft');

// The flow: the statuses a proposal can be moved to from each status. Completed and Rejected end it.
const NEXT_STATUSES = {
  'Draft': ['Sent', 'Rejected'],
  'Sent': ['Revised', 'Confirmed', 'Rejected'],
  'Revised': ['Revised & Sent', 'Confirmed', 'Rejected'],
  'Revised & Sent': ['Revised', 'Confirmed', 'Rejected'],
  'Confirmed': ['Completed'],
  'Completed': [],
  'Rejected': [],
};
export const nextStatuses = current => [...(NEXT_STATUSES[current] || STATUS_ORDER)];

// Documents that MUST be attached before a status can be saved: none for now, the UAT is optional (same list in the backend, proposalDocsService.REQUIRED_DOCS)
export const REQUIRED_DOCS = { 'Confirmed': [], 'Completed': [] };

const time = iso => Date.parse(iso) || 0;
export const sortHistory = list => [...(list || [])].sort((a, b) => time(a.createdAt) - time(b.createdAt) || (a.sequence || 0) - (b.sequence || 0));

// Does `status` join the box whose last event has status `last`?
function joinsBox(last, status) {
  if (status === 'Draft' || status === 'Sent') return last === 'Draft' || last === 'Sent';
  if (status === 'Revised' || status === 'Revised & Sent') return last === 'Revised';
  if (status === 'Rejected') return last === 'Draft';
  return false; // Confirmed, Completed
}

// Confirmed / Completed carry the number of the last V step before them (Phase 2 v3), so they print <base>-Vn like that step
// (0 = the base when they come straight from the Original). Rejected keeps the base.
const carriedNumber = (status, lastNumber) => (status === 'Confirmed' || status === 'Completed' ? lastNumber : 0);

// [{ event, events, label, number, finalStep, contentVersion, contentLabel }]
//   event / events: the box's last event (what it shows) / all its events
//   contentVersion: the content version the step shows (Confirmed / Completed / Rejected: the last numbered step's)
//   contentLabel:   the earlier step the content is unchanged since (null when this step changed / created the content)
export function buildSteps(history) {
  const boxes = [];
  sortHistory(history).forEach(event => {
    const box = boxes[boxes.length - 1];
    if (box && joinsBox(box[box.length - 1].status, event.status)) box.push(event);
    else boxes.push([event]);
  });
  let n = 0;
  const steps = boxes.map((events, i) => {
    const event = events[events.length - 1];
    const finalStep = isFinalStatus(event.status);
    if (i > 0 && !finalStep) n += 1;
    return { event, events, label: i === 0 ? 'Original' : (finalStep ? '' : `V${n}`), number: i === 0 ? 0 : (finalStep ? carriedNumber(event.status, n) : n), finalStep, contentVersion: event.versionNumber, contentLabel: null };
  });
  steps.forEach((s, i) => {
    if (!s.finalStep) return;
    for (let k = i - 1; k >= 0; k--) if (!steps[k].finalStep) { s.contentVersion = steps[k].contentVersion; break; }
  });
  steps.forEach((s, i) => {
    const first = steps.findIndex(x => x.contentVersion === s.contentVersion);
    if (first >= 0 && first < i) s.contentLabel = steps[first].label || steps[first].event.status;
  });
  return steps;
}

export const baseRefOf = proposal => String((proposal && (proposal.refNo || (proposal.fields && proposal.fields.refNo))) || '').trim();

export function stepRef(base, step) {
  const b = String(base || '').trim();
  if (!b || !step || !step.number) return b;
  return b.endsWith('-') ? `${b}V${step.number}` : `${b}-V${step.number}`;
}

// What the step is called on screen: its label, or just the status for Confirmed / Completed / Rejected
export const stepName = step => step.label || step.event.status;

// The current (latest) step of a proposal, from the history it carries
export const currentStepOf = proposal => { const s = buildSteps(proposal && proposal.statusHistory); return s[s.length - 1] || null; };

// Every document reference of a proposal (base, <base>-V1, ...): what the archive search matches
export const allRefsOf = proposal => {
  const base = baseRefOf(proposal);
  return [...new Set([base, ...buildSteps(proposal && proposal.statusHistory).map(s => stepRef(base, s))].filter(Boolean))];
};

// The ONE place that decides a proposal's current status: the latest history event (what the timeline shows), else its `status`, else Draft
export const currentStatusOf = proposal => {
  const step = currentStepOf(proposal);
  const status = step ? step.event.status : proposal && proposal.status;
  return STATUS_ORDER.includes(status) ? status : 'Draft';
};

// Which button an archive row shows in the Edit position: Edit for Draft / Revised, View (read-only) for every other status
export const rowActionOf = proposal => (!proposal.viewOnly && isEditableStatus(currentStatusOf(proposal)) ? 'Edit' : 'View');
// Word download is off for Confirmed / Completed (Phase 2 #18); a Sent proposal can still be downloaded as Word
export const wordBlockedFor = status => status === 'Confirmed' || status === 'Completed';
