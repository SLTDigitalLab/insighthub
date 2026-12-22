// Signature block alignment (Phase 2 v3): the customer acknowledgements end with two columns typed with spaces, e.g.
//   SLT Authorized Officer <tabs + spaces> Customer -
//   ……………… <tab + spaces> Name -
//   SLT Service Account No <tabs + spaces> NIC/Registration No -
// Spaces never line up (their width depends on the font and on the text before them), so the second column is ragged. When a
// proposal is filled, in the section under the heading matching signature.headingPattern, every paragraph with a gap of at least
// signature.minSpaces spaces between two words gets that whole gap (spaces and tabs) replaced by one tab, and one left tab stop at
// signature.columnTab. Templates already uploaded are fixed without being uploaded again; one without such a section is unchanged.
const { signature } = require('../proposal/renderSettings');
const { sectionBody, replaceParagraphs, withPPrChild, editDocumentXml } = require('./ooxmlSections');

const HEADING_PATTERN = new RegExp(signature.headingPattern, 'i');
const RUN = /<w:r\b[^>]*>[\s\S]*?<\/w:r>/g;
const PIECE = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:t\/>|<w:tab\/>|<w:lastRenderedPageBreak\/>|<[^>]+>/g;

// a run -> { open, rPr, chars, safe }: chars are its text characters (an entity such as &amp; is one character) and '\t' for a tab;
// safe is false when the run holds anything else than text and tabs (a field, a picture, a break ...)
function readRun(xml) {
  const open = xml.match(/^<w:r\b[^>]*>/)[0];
  const rPr = (xml.match(/^<w:r\b[^>]*>\s*(<w:rPr>[\s\S]*?<\/w:rPr>)/) || [])[1] || '';
  const body = xml.slice(open.length + (rPr ? xml.indexOf(rPr) - open.length + rPr.length : 0), -'</w:r>'.length);
  const chars = [];
  let safe = true;
  let m;
  PIECE.lastIndex = 0;
  while ((m = PIECE.exec(body)) !== null) {
    if (m[1] !== undefined) chars.push(...(m[1].match(/&[^;]+;|[\s\S]/g) || []));
    else if (m[0] === '<w:tab/>') chars.push('\t');
    else if (m[0] !== '<w:t/>' && m[0] !== '<w:lastRenderedPageBreak/>') safe = false;
  }
  return { open, rPr, chars, safe };
}

function writeRun(run, chars) {
  const parts = [];
  let text = '';
  const flush = () => { if (text) parts.push(`<w:t xml:space="preserve">${text}</w:t>`); text = ''; };
  chars.forEach(c => { if (c === '\t') { flush(); parts.push('<w:tab/>'); } else text += c; });
  flush();
  return `${run.open}${run.rPr}${parts.join('')}</w:r>`;
}

// [start, end) of the first whitespace gap between two non-space characters holding minSpaces consecutive spaces, or null
function columnGap(text, minSpaces) {
  const wide = ' '.repeat(minSpaces);
  const gaps = /[ \t]+/g;
  let m;
  while ((m = gaps.exec(text)) !== null) {
    const end = m.index + m[0].length;
    if (m.index > 0 && end < text.length && m[0].includes(wide)) return [m.index, end];
  }
  return null;
}

// one paragraph -> the same paragraph with its column gap turned into a tab to the column stop (unchanged when it has none)
function alignColumns(para, { minSpaces = signature.minSpaces, columnTab = signature.columnTab } = {}) {
  if (/<w:(?:fldChar|instrText|drawing|pict|object|hyperlink|ins|del)\b/.test(para)) return para;
  const runs = [];
  let m;
  RUN.lastIndex = 0;
  while ((m = RUN.exec(para)) !== null) runs.push({ start: m.index, xml: m[0], ...readRun(m[0]) });
  const flat = runs.flatMap((r, i) => r.chars.map(c => ({ c, i })));
  const gap = columnGap(flat.map(x => (x.c.length > 1 ? 'x' : x.c)).join(''), minSpaces);
  if (!gap) return para;
  const [from, to] = gap;
  let at = 0;
  let out = para;
  // rebuild only the runs the gap touches, last first so earlier offsets hold
  const rebuilt = runs.map(r => {
    const first = at;
    at += r.chars.length;
    if (at <= from || first >= to) return null;
    if (!r.safe) return undefined;
    const before = r.chars.slice(0, Math.max(0, from - first));
    const after = r.chars.slice(Math.max(0, to - first));
    return [before.length ? writeRun(r, before) : '', first <= from ? writeRun(r, ['\t']) : '', after.length ? writeRun(r, after) : ''].join('');
  });
  if (rebuilt.includes(undefined)) return para;
  runs.map((r, i) => ({ r, xml: rebuilt[i] })).reverse().forEach(({ r, xml }) => {
    if (xml === null) return;
    out = out.slice(0, r.start) + xml + out.slice(r.start + r.xml.length);
  });
  return withPPrChild(out, 'tabs', `<w:tabs><w:tab w:val="left" w:pos="${columnTab}"/></w:tabs>`);
}

// xml of word/document.xml -> the same xml with the signature columns aligned
const alignSignatureSection = xml => replaceParagraphs(xml, sectionBody(xml, HEADING_PATTERN), para => alignColumns(para));

// zip = PizZip of a template about to be filled (Product, Solution and Product + Solution)
const alignSignatureColumns = zip => editDocumentXml(zip, alignSignatureSection);

module.exports = { alignColumns, alignSignatureSection, alignSignatureColumns };
