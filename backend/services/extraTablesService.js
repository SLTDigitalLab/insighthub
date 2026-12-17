// Extra tables the rep adds under "Your Investment" (Phase 2 v4 #3): a server specification, a package table ...
//   stored   a list [{ title, header, rows: [[cell, ...], ...] }]
//              Product            fields.extraTables
//              Product + Solution fields.__meta.extraTables
//   printed  right after the Your Investment table: a bold title line, then a table with the same total width. header = the first row is bold
//            on a light background. The template needs no change: a marker paragraph is put after the investment table before the template
//            is filled, and replaced by the tables afterwards (so nothing the rep typed is ever read as a template tag).
// Limits keep the page layout sane: MAX_TABLES tables, MAX_COLS columns, MAX_ROWS rows, MAX_CELL characters per cell.

const MAX_TABLES = 5;
const MAX_COLS = 8;
const MAX_ROWS = 40;
const MAX_CELL = 200;
const MARKER = 'EXTRATABLESMARKER';
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const text = v => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_CELL);
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The stored list, cleaned and rectangular (every row as long as the longest one). Tables with no cell text at all are dropped. [] = none.
function normalize(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  list.slice(0, MAX_TABLES).forEach(t => {
    if (!isObj(t)) return;
    let rows = (Array.isArray(t.rows) ? t.rows : []).slice(0, MAX_ROWS).map(r => (Array.isArray(r) ? r : []).slice(0, MAX_COLS).map(text));
    const width = Math.max(0, ...rows.map(r => r.length));
    rows = rows.map(r => r.concat(Array(width - r.length).fill('')));
    if (!width || !rows.some(r => r.some(Boolean))) return;
    out.push({ title: text(t.title), header: t.header === true, rows });
  });
  return out;
}

// meta after a change: undefined = no change, null / [] = none, a list = the new tables. A new object.
function withTables(meta, change) {
  const next = { ...(isObj(meta) ? meta : {}) };
  if (change === undefined) return next;
  const list = normalize(change);
  if (list.length) next.extraTables = list; else delete next.extraTables;
  return next;
}

// ---- Word XML -----------------------------------------------------------------------------------------------------------------
const BORDER = 'w:val="single" w:sz="6" w:space="0" w:color="C0C0C0"';
const FONT = '<w:rFonts w:eastAsia="Times New Roman"/>';

function cellXml(value, width, head) {
  const rPr = `<w:rPr>${FONT}${head ? '<w:b/><w:bCs/>' : ''}</w:rPr>`;
  const shade = head ? '<w:shd w:val="clear" w:color="auto" w:fill="E7EEF8"/>' : '';
  return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/><w:tcBorders><w:top ${BORDER}/><w:left ${BORDER}/><w:bottom ${BORDER}/><w:right ${BORDER}/></w:tcBorders>${shade}<w:vAlign w:val="center"/></w:tcPr>`
    + `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/>${rPr}</w:pPr><w:r>${rPr}<w:t xml:space="preserve">${esc(value)}</w:t></w:r></w:p></w:tc>`;
}

function tableXml(t, total) {
  const n = t.rows[0].length;
  const base = Math.floor(total / n);
  const widths = Array.from({ length: n }, (_, i) => (i === n - 1 ? total - base * (n - 1) : base));
  const title = t.title ? `<w:p><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/></w:pPr><w:r><w:rPr>${FONT}<w:b/><w:bCs/></w:rPr><w:t xml:space="preserve">${esc(t.title)}</w:t></w:r></w:p>` : '<w:p><w:pPr><w:spacing w:before="120" w:after="0"/></w:pPr></w:p>';
  const rows = t.rows.map((r, i) => {
    const head = t.header && i === 0;
    return `<w:tr><w:trPr><w:cantSplit/>${head ? '<w:tblHeader/>' : ''}</w:trPr>${r.map((c, k) => cellXml(c, widths[k], head)).join('')}</w:tr>`;
  }).join('');
  return `${title}<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:jc w:val="center"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="45" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="45" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="04A0"/></w:tblPr>`
    + `<w:tblGrid>${widths.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`;
}

// BEFORE the template is filled: a marker paragraph right after the table that holds {#loopName}. Returns { xml, total } (total = the
// investment table's width, used for the extra tables); the same xml and no total when there is no such table or no tables to print.
function mark(xml, loopName, tables) {
  if (!tables.length) return { xml, total: 0 };
  const at = xml.indexOf(`{#${loopName}}`);
  if (at < 0) return { xml, total: 0 };
  const start = xml.lastIndexOf('<w:tbl>', at);
  const end = xml.indexOf('</w:tbl>', at);
  if (start < 0 || end < 0) return { xml, total: 0 };
  const tbl = xml.slice(start, end + 8);
  const grid = (tbl.match(/<w:gridCol w:w="(\d+)"/g) || []).map(g => Number(/"(\d+)"/.exec(g)[1]));
  const total = grid.reduce((a, b) => a + b, 0) || 10530;
  const cut = end + 8;
  return { xml: `${xml.slice(0, cut)}<w:p><w:r><w:t>${MARKER}</w:t></w:r></w:p>${xml.slice(cut)}`, total };
}

// AFTER the template is filled: the marker paragraph becomes the tables
function fill(xml, tables, total) {
  const re = new RegExp(`<w:p>(?:(?!</w:p>)[\\s\\S])*?${MARKER}[\\s\\S]*?</w:p>`);
  if (!re.test(xml)) return xml;
  return xml.replace(re, () => tables.map(t => tableXml(t, total || 10530)).join(''));
}

module.exports = { MAX_TABLES, MAX_COLS, MAX_ROWS, MAX_CELL, normalize, withTables, mark, fill };
