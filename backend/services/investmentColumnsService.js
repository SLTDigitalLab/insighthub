// "Your Investment" table with the columns the rep chose (Phase 2 v4 #2).
//   stored   fields.investmentColumns = [{ key, label }] in print order. key = a standard column of the table (the field's own column key,
//            e.g. 'description') or 'extra1'..'extra4' (a column the rep added: its values are in each row under that key).
//            No list (an older proposal) = the template's table as it is.
//   printed  the template's table is rebuilt BEFORE it is filled: the header row and the {#loop} row get one cell per chosen column, copied from
//            the template's own cells (borders, fonts, alignment), and the columns share the table's original total width.
// Nothing here knows the template's tag names: the standard columns are found by the tag written in each cell of the loop row.

const MAX_EXTRA = 4;
const EXTRA_KEY = /^extra([1-4])$/;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const plain = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 40);

// The stored list, cleaned: known keys only (standard keys from `standardKeys`; null = any word, checked again when the table is printed), each once, labels trimmed. null = no list / unusable.
function normalize(list, standardKeys) {
  if (!Array.isArray(list)) return null;
  const seen = new Set();
  const out = [];
  list.forEach(c => {
    if (!isObj(c)) return;
    const key = String(c.key || '');
    if (seen.has(key) || !(standardKeys ? standardKeys.includes(key) : /^\w{1,40}$/.test(key)) && !EXTRA_KEY.test(key)) return;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ key, label: plain(c.label) });
  });
  return out.length ? out : null;
}

const textOf = x => x.replace(/<[^>]+>/g, '');

// The first <w:tbl>…</w:tbl> that holds `{#loop}`; null when none (or when it has a nested table)
function findTable(xml, loopName) {
  const at = xml.indexOf(`{#${loopName}}`);
  if (at < 0) return null;
  const start = xml.lastIndexOf('<w:tbl>', at);
  const end = xml.indexOf('</w:tbl>', at);
  if (start < 0 || end < 0) return null;
  const tbl = xml.slice(start, end + 8);
  return (tbl.match(/<w:tbl>/g) || []).length === 1 ? { start, end: end + 8, tbl } : null;
}

const cellsOf = row => row.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || [];

// the cell with its text replaced: its properties and the first paragraph's formatting stay, any other paragraphs go
function withText(cell, text) {
  const tcPr = (cell.match(/<w:tcPr>[\s\S]*?<\/w:tcPr>/) || [''])[0];
  const p = (cell.match(/<w:p[ >][\s\S]*?<\/w:p>/) || ['<w:p/>'])[0];
  const open = (p.match(/^<w:p[^>]*>/) || ['<w:p>'])[0].replace(/\sw14:paraId="[^"]*"/, '').replace(/\sw14:textId="[^"]*"/, '');
  const pPr = (p.match(/<w:pPr>[\s\S]*?<\/w:pPr>/) || [''])[0];
  const rPr = (p.match(/<w:r[ >][\s\S]*?(<w:rPr>[\s\S]*?<\/w:rPr>)/) || [])[1] || '';
  return `<w:tc>${tcPr}${open}${pPr}<w:r>${rPr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p></w:tc>`;
}

const withWidth = (cell, w) => cell.replace(/<w:tcW [^>]*\/>/, `<w:tcW w:w="${w}" w:type="dxa"/>`);

// xml = word/document.xml; loopName = the table's loop tag; columns = the normalized list; tagOf(key) = the template tag of a standard column.
// Returns the xml with the table rebuilt, or the same xml when it cannot be done safely (the template is then filled as it was).
function reshape(xml, loopName, columns, tagOf) {
  if (!columns) return xml;
  const found = findTable(xml, loopName);
  if (!found) return xml;
  const rows = found.tbl.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || [];
  const li = rows.findIndex(r => r.includes(`{#${loopName}}`));
  if (li < 1) return xml;
  const head = rows[li - 1];
  const loop = rows[li];
  const hCells = cellsOf(head);
  const lCells = cellsOf(loop);
  if (!hCells.length || hCells.length !== lCells.length || loop.includes('gridSpan') || head.includes('gridSpan')) return xml;
  // which template tag each loop cell holds
  const tagAt = lCells.map(c => ((textOf(c).match(/\{([A-Za-z_][\w.]*)\}/g) || []).map(t => t.slice(1, -1)).find(t => t !== undefined)) || '');
  const loopCell = lCells.map(c => textOf(c).replace(`{#${loopName}}`, '').replace(`{/${loopName}}`, ''));
  const indexOf = key => { const tag = tagOf(key); return tagAt.findIndex((t, i) => t && (t === tag || loopCell[i].includes(`{${tag}}`))); };
  const sample = Math.min(1, hCells.length - 1); // extra columns look like the template's second column
  const grid = (found.tbl.match(/<w:gridCol w:w="(\d+)"/g) || []).map(g => Number(/"(\d+)"/.exec(g)[1]));
  if (grid.length !== hCells.length) return xml;
  const total = grid.reduce((a, b) => a + b, 0);
  const picks = columns.map(c => {
    if (EXTRA_KEY.test(c.key)) return { key: c.key, h: sample, l: sample, extra: true, w: grid[sample], label: c.label || 'Column' };
    const i = indexOf(c.key);
    return i < 0 ? null : { key: c.key, h: i, l: i, extra: false, w: grid[i], label: c.label };
  }).filter(Boolean);
  if (!picks.length) return xml;
  const sum = picks.reduce((a, p) => a + p.w, 0);
  let used = 0;
  const widths = picks.map((p, k) => { const w = k === picks.length - 1 ? total - used : Math.round(p.w * total / sum); used += w; return w; });
  const hOut = picks.map((p, k) => withWidth(p.extra ? withText(hCells[p.h], p.label) : (p.label ? withText(hCells[p.h], p.label) : hCells[p.h]), widths[k]));
  const lOut = picks.map((p, k) => {
    let text = p.extra ? `{${p.key}}` : loopCell[p.l];
    if (k === 0) text = `{#${loopName}}${text}`;
    if (k === picks.length - 1) text = `${text}{/${loopName}}`;
    return withWidth(withText(lCells[p.l], text), widths[k]);
  });
  // a standard cell can hold more than the bare tag (fixed text around it): withText keeps the whole text, as loopCell has it
  const rowOf = (row, cells) => row.slice(0, row.indexOf('<w:tc>')) + cells.join('') + row.slice(row.lastIndexOf('</w:tc>') + 7);
  let tbl = found.tbl.replace(head, () => rowOf(head, hOut)).replace(loop, () => rowOf(loop, lOut));
  tbl = tbl.replace(/<w:tblGrid>[\s\S]*?<\/w:tblGrid>/, `<w:tblGrid>${widths.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`);
  return xml.slice(0, found.start) + tbl + xml.slice(found.end);
}

// The extra columns' values of a row, as { extra1: '...' } (only the columns in the list)
function extrasOf(row, columns) {
  const out = {};
  (columns || []).forEach(c => { if (EXTRA_KEY.test(c.key)) out[c.key] = row && row[c.key] != null ? String(row[c.key]) : ''; });
  return out;
}

// meta after a change: undefined = no change, null / [] = back to the template's columns, a list = the new columns. A new object.
function withColumns(meta, change, standardKeys) {
  const next = { ...(isObj(meta) ? meta : {}) };
  if (change === undefined) return next;
  const list = normalize(change, standardKeys);
  if (list) next.investmentColumns = list; else delete next.investmentColumns;
  return next;
}

module.exports = { MAX_EXTRA, EXTRA_KEY, normalize, reshape, extrasOf, withColumns };
