import React, { useRef, useState } from 'react';
import { Image as ImageIcon, Trash2, Upload, Info } from 'lucide-react';

// The solution diagram of a Solution proposal (Phase 2 #9): a picture the rep uploads in the "Proposed solution" section. It prints
// under the BOQ table, centred and fitted to the page width; with no diagram nothing is printed. The server checks the file and turns
// SVG / WebP into PNG; the diagram is kept with the proposal when it is saved.
//
// diagram: the data URL now shown ('' = none)    onChange(dataUrl | '')    place: the template has a {@solutionDiagram} place
const MAX_BYTES = 10 * 1024 * 1024;
const BORDER = '1px solid #e2e8f0';
const btn = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#475569', fontWeight: 600, fontSize: '0.82rem', cursor: 'pointer' };
const wrapText = (color, size, top) => ({ fontSize: size, color, marginTop: top, lineHeight: 1.4, whiteSpace: 'normal', overflowWrap: 'anywhere' });

export default function SolutionDiagramField({ diagram, onChange, place = true }) {
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  const pick = (file) => {
    setError('');
    if (!file) return;
    if (!/^image\//i.test(file.type) && !/\.(png|jpe?g|svg|webp)$/i.test(file.name)) { setError('Use a PNG, JPG, SVG or WebP image.'); return; }
    if (file.size > MAX_BYTES) { setError('The diagram is larger than 10 MB. Please use a smaller image.'); return; }
    const reader = new FileReader();
    reader.onload = ev => onChange(String(ev.target.result || ''));
    reader.onerror = () => setError('The image could not be read. Please try another file.');
    reader.readAsDataURL(file);
  };

  return (
    <div style={{ marginTop: 4, paddingTop: 12, borderTop: BORDER }}>
      <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: 6 }}>Solution diagram</div>
      {!place ? (
        <div style={{ ...wrapText('#92400e', '0.78rem', 0), display: 'flex', gap: 5, alignItems: 'flex-start' }}>
          <Info size={13} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>The Solution template this proposal was made with has no place for a diagram. Proposals made with the latest Solution template have it (an admin uploads it under Upload Latest Template).</span>
        </div>
      ) : (
        <>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp,.png,.jpg,.jpeg,.svg,.webp" style={{ display: 'none' }}
            onChange={e => { pick(e.target.files[0]); e.target.value = ''; }} />
          <div style={{ border: BORDER, borderRadius: 8, background: '#f8fafc', minHeight: 90, maxHeight: 220, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', marginBottom: 8 }}>
            {diagram
              ? <img src={diagram} alt="Solution diagram" style={{ maxWidth: '100%', maxHeight: 216, objectFit: 'contain' }} />
              : <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, color: '#94a3b8', fontSize: '0.78rem' }}><ImageIcon size={24} /> No diagram</div>}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" onClick={() => fileRef.current && fileRef.current.click()} style={btn}><Upload size={14} /> {diagram ? 'Replace diagram' : 'Upload diagram'}</button>
            {diagram && <button type="button" onClick={() => { setError(''); onChange(''); }} style={{ ...btn, color: '#ef4444', borderColor: '#fecaca', background: '#fef2f2' }}><Trash2 size={14} /> Remove</button>}
          </div>
          <div style={wrapText('#64748b', '0.74rem', 5)}>PNG, JPG, SVG or WebP, up to 10 MB. It prints under the BOQ table, fitted to the page width. Without a diagram nothing is printed there.</div>
        </>
      )}
      {error && <div style={wrapText('#991b1b', '0.78rem', 4)}>{error}</div>}
    </div>
  );
}
