import React, { useState } from 'react';
import { X } from 'lucide-react';
import { accessName } from '../utils/hierarchyTree';

// Admin Portal, one user: the other sections or sub-sections whose proposals this user may also SEE (view only), e.g. while covering
// for a manager.
//   value     [{ section, subSection }] as stored; subSection '*' = the whole section
//   sections  the section names to choose from; suggestions: the sub-section codes offered while typing
//   onSave    (list) => Promise  replaces the whole list
const field = { padding: '0.25rem', border: '1px solid #cbd5e1', borderRadius: '0.4rem', fontSize: '0.72rem', background: '#fff' };
const link = { padding: 0, background: 'none', border: 'none', color: '#0066FF', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' };

export default function ExtraAccessField({ userId, value = [], sections, suggestions, onSave }) {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState('SME');
  const [subSection, setSubSection] = useState('');
  const [whole, setWhole] = useState(false);
  const [busy, setBusy] = useState(false);
  const listId = `extra-subs-${userId}`;

  const save = async list => {
    setBusy(true);
    const saved = await onSave(list);
    setBusy(false);
    if (saved) { setSubSection(''); setWhole(false); setOpen(false); }
  };

  return (
    <div style={{ marginTop: '0.5rem', fontSize: '0.72rem', color: '#475569' }}>
      {value.length > 0 && <div style={{ fontWeight: 700 }}>Extra access (view only)</div>}
      {value.map(a => (
        <span key={`${a.section} ${a.subSection}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, margin: '0.2rem 0.3rem 0 0', padding: '0.15rem 0.4rem', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 999, color: '#92400e', fontWeight: 700 }}>
          {accessName(a)}
          <button type="button" disabled={busy} onClick={() => save(value.filter(v => v !== a))} aria-label={`Remove access to ${accessName(a)}`} title="Remove" style={{ ...link, color: '#92400e', display: 'inline-flex' }}><X size={11} /></button>
        </span>
      ))}
      {open ? (
        <form onSubmit={e => { e.preventDefault(); save([...value, { section, subSection: whole ? '*' : subSection }]); }} style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: '0.3rem' }}>
          <select aria-label="Section" value={section} onChange={e => setSection(e.target.value)} style={field}>
            {sections.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontWeight: 700 }}>
            <input type="checkbox" checked={whole} onChange={e => setWhole(e.target.checked)} />Whole section
          </label>
          {!whole && <input aria-label="Sub-section" required maxLength={20} list={listId} value={subSection} onChange={e => setSubSection(e.target.value.toUpperCase())} placeholder="Sub-section" style={{ ...field, width: 90 }} />}
          <datalist id={listId}>{section === 'SME' && suggestions.map(s => <option key={s} value={s} />)}</datalist>
          <button type="submit" disabled={busy || (!whole && !subSection.trim())} style={link}>Add</button>
          <button type="button" onClick={() => setOpen(false)} style={{ ...link, color: '#64748b' }}>Cancel</button>
        </form>
      ) : (
        <button type="button" onClick={() => setOpen(true)} style={{ ...link, display: 'block', marginTop: '0.3rem' }}>+ Extra access</button>
      )}
    </div>
  );
}
