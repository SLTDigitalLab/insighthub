import React, { useState } from 'react';
import axios from 'axios';
import { Upload } from 'lucide-react';

// The network diagrams of the products of a Product + Solution proposal (Phase 2 #12). They print under "Proposed solution"; each one is
// the product's default unless the rep uploads another picture for this proposal ("Change diagram"), the same way as in the Product
// editor. The upload is checked and turned into PNG / JPEG by the server (/api/proposals/diagrams/upload); the picture is kept with the
// proposal when it is saved (fields.__meta.diagramOverrides). "Reset to default" goes back to the product's own diagram.
//
// products: [{ id, name }]    overrides: { productId: dataUrl }    onChange(nextOverrides)
const MAX_BYTES = 10 * 1024 * 1024; // the server refuses larger diagram uploads too
const BORDER = '1px solid #e2e8f0';
const btn = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#475569', fontWeight: 600, fontSize: '0.78rem', cursor: 'pointer', margin: 0 };
const wrapText = (color, top) => ({ fontSize: '0.74rem', color, marginTop: top, lineHeight: 1.4, whiteSpace: 'normal', overflowWrap: 'anywhere' });

export default function ProductDiagramsField({ products = [], overrides = {}, onChange }) {
  const [busy, setBusy] = useState('');
  const [errors, setErrors] = useState({});
  const [noThumb, setNoThumb] = useState({});
  const fail = (id, msg) => setErrors(m => ({ ...m, [id]: msg }));

  const change = async (id, file) => {
    if (!file) return;
    fail(id, '');
    if (!/^image\//i.test(file.type)) return fail(id, 'This file is not an image. Use a PNG, JPG, SVG or WebP file.');
    if (file.size > MAX_BYTES) return fail(id, 'The file is larger than 10 MB.');
    setBusy(id);
    try {
      const image = await new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(fr.result); fr.onerror = () => reject(new Error('The file could not be read.')); fr.readAsDataURL(file); });
      const { data } = await axios.post('/api/proposals/diagrams/upload', { productId: id, image, setDefault: false }, { timeout: 120000 });
      setNoThumb(m => ({ ...m, [id]: false }));
      onChange({ ...overrides, [id]: data.image });
    } catch (err) {
      fail(id, (err.response && err.response.data && err.response.data.error) || err.message || 'The diagram could not be uploaded.');
    } finally {
      setBusy('');
    }
  };
  const reset = id => {
    fail(id, '');
    setNoThumb(m => ({ ...m, [id]: false }));
    const { [id]: _drop, ...rest } = overrides;
    onChange(rest);
  };

  if (!products.length) return null;
  return (
    <div style={{ marginTop: 4, paddingTop: 12, borderTop: BORDER }}>
      <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: 6 }}>Network diagrams</div>
      {products.map(p => {
        const own = overrides[p.id];
        const working = busy === p.id;
        return (
          <div key={p.id} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '8px 0', borderBottom: BORDER }}>
            <div style={{ width: 84, height: 54, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f8fafc', border: BORDER, borderRadius: 6, overflow: 'hidden', flex: '0 0 auto' }}>
              {noThumb[p.id] && !own
                ? <span style={{ fontSize: '0.68rem', color: '#94a3b8', textAlign: 'center' }}>No diagram</span>
                : <img src={own || `/api/proposals/diagrams/${encodeURIComponent(p.id)}/default`} alt={`${p.name || 'Product'} diagram`}
                    style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} onError={() => setNoThumb(m => ({ ...m, [p.id]: true }))} />}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 600, color: '#0f172a' }}>{p.name || p.id}</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <label style={{ ...btn, cursor: working ? 'wait' : 'pointer', opacity: working ? 0.6 : 1 }}>
                  <Upload size={13} /> {working ? 'Uploading…' : 'Change diagram'}
                  <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" style={{ display: 'none' }} disabled={working}
                    onChange={e => { const file = e.target.files && e.target.files[0]; e.target.value = ''; change(p.id, file); }} />
                </label>
                <button type="button" style={{ ...btn, opacity: own ? 1 : 0.5, cursor: own ? 'pointer' : 'default' }} disabled={!own || working}
                  onClick={() => reset(p.id)} title="Remove this proposal's own diagram and go back to the product's default">Reset to default</button>
              </div>
              {errors[p.id] && <div style={wrapText('#991b1b', 0)}>{errors[p.id]}</div>}
            </div>
          </div>
        );
      })}
      <div style={wrapText('#64748b', 5)}>PNG, JPG, SVG or WebP, up to 10 MB. A changed diagram is used for this proposal only.</div>
    </div>
  );
}
