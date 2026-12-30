import { ArrowLeft, Eye } from 'lucide-react';

// Top of a proposal opened from the archive with View (any status but Draft / Revised): "<status> — view only" and a Back button (to the
// archive, row still expanded). A sent proposal also says how to change it: set its status to Revised first.
const SENT = ['Sent', 'Revised & Sent'];
// `shared`: view only because of extra access, whatever the status - so no "set it to Revised" hint.
export default function ViewOnlyBanner({ status, onBack, shared = false }) {
  return (
    <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14, padding: '10px 16px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, color: '#b45309', fontWeight: 700, fontSize: '0.9rem' }}>
      {onBack && (
        <button type="button" onClick={onBack} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: 6, fontSize: '0.82rem', fontWeight: 700, color: '#0B2A6F', cursor: 'pointer' }}>
          <ArrowLeft size={14} /> Back
        </button>
      )}
      <Eye size={16} /> {status} — view only
      {!shared && SENT.includes(status) && <span style={{ fontWeight: 600, color: '#92400e' }}>To make changes, set the status to Revised first.</span>}
    </div>
  );
}
