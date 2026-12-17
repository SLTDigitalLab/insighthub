// Body text under a heading bar (Phase 2 v3, Product + Solution "page 7 onwards", the Solution proposal the same): in the Solution and
// Product + Solution templates a section heading such as HOW WE CAN HELP YOU is a one-cell table of fixed width with a fill colour (the
// blue bar), centred on the page, and the section's text follows it directly on the page. The page margins are narrow (the bars and
// tables reach near the paper edge), so that text starts well left of the heading text and runs past the bar's right end.
// After a proposal is filled, every text paragraph of such a section that is directly on the page (not in a table) is indented by the
// bar's own inset on both sides, so it lines up with the heading text. A section runs from its bar to the next level-1 heading.
// Tables, pictures and empty paragraphs are left as they are; a paragraph's own indent (a bullet, a caption) is kept and shifted with it.
// A template without such bars is unchanged. Only word/document.xml is changed.
const { headingBars } = require('../proposal/renderSettings');
const { textOf, headingLevel, withPPrChild, editDocumentXml } = require('./ooxmlSections');

const twips = (xml, re) => { const m = xml.match(re); return m ? Number(m[1]) : null; };

// [{ start, xml }] of the elements directly in w:body (paragraphs, tables, content controls, the final w:sectPr is not one)
function bodyElements(xml) {
  const open = xml.indexOf('<w:body>');
  if (open === -1) return [];
  const from = open + '<w:body>'.length;
  const re = /<(\/?)w:(tbl|p|sdt)\b[^>]*?(\/?)>/g;
  re.lastIndex = from;
  const out = [];
  let depth = 0;
  let start = 0;
  let m;
  while ((m = re.exec(xml)) !== null) {
    if (m[3]) { if (depth === 0) out.push({ start: m.index, xml: m[0] }); continue; }
    if (!m[1]) { if (depth === 0) start = m.index; depth++; } else if (--depth === 0) out.push({ start, xml: xml.slice(start, m.index + m[0].length) });
    if (depth < 0) break;
  }
  return out;
}

// width between the margins (twips) of the section an element at `at` belongs to: the first w:sectPr at or after it
function textWidth(xml, at) {
  const rest = xml.slice(at);
  const sect = (rest.match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/) || [''])[0];
  const page = twips(sect, /<w:pgSz\b[^>]*w:w="(\d+)"/);
  const left = twips(sect, /<w:pgMar\b[^>]*w:left="(-?\d+)"/);
  const right = twips(sect, /<w:pgMar\b[^>]*w:right="(-?\d+)"/);
  return page && left != null && right != null ? page - left - right : null;
}

// a heading bar: a one-cell table of fixed width (dxa) with a fill colour whose text is a level-1 heading.
// Returns { left, right }: where the bar's text starts / ends, from the left / right margin (twips); null when it is no bar
function barInset(tbl, width) {
  if ((tbl.match(/<w:tc>|<w:tc /g) || []).length !== 1 || !/<w:shd\b[^>]*w:fill="(?!auto")[0-9A-Fa-f]{6}"/.test(tbl)) return null;
  const heading = (tbl.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) || []).some(p => headingLevel(p) === 1 && textOf(p).trim());
  const tblPr = (tbl.match(/<w:tblPr>[\s\S]*?<\/w:tblPr>/) || [''])[0];
  const w = /<w:tblW\b[^>]*w:type="dxa"/.test(tblPr) ? twips(tblPr, /<w:tblW\b[^>]*w:w="(\d+)"/) : null;
  if (!heading || !w || !width) return null;
  const jc = (tblPr.match(/<w:jc w:val="(\w+)"/) || [])[1] || 'left';
  const ind = twips(tblPr, /<w:tblInd\b[^>]*w:w="(-?\d+)"/) || 0;
  const tblLeft = jc === 'center' ? (width - w) / 2 : (jc === 'right' || jc === 'end') ? width - w : ind;
  const mar = side => twips(tblPr, new RegExp(`<w:tblCellMar>[\\s\\S]*?<w:${side}\\b[^>]*w:w="(\\d+)"`)) ?? headingBars.cellMargin;
  return { left: Math.round(tblLeft + mar('(?:left|start)')), right: Math.round(width - tblLeft - w + mar('(?:right|end)')) };
}

// a paragraph shifted in by the bar inset on both sides, its own indent kept on top of it
function indentPara(para, inset) {
  const own = (para.match(/<w:pPr>[\s\S]*?<\/w:pPr>/) || [''])[0].replace(/<w:rPr>[\s\S]*?<\/w:rPr>|<w:sectPr\b[\s\S]*?<\/w:sectPr>|<w:pPrChange\b[\s\S]*?<\/w:pPrChange>/g, '');
  const ind = (own.match(/<w:ind\b[^>]*\/>/) || [''])[0];
  const val = name => twips(ind, new RegExp(`w:${name}="(-?\\d+)"`)) || 0;
  const keep = (ind.match(/w:(?:hanging|firstLine)="-?\d+"/g) || []).join(' ');
  return withPPrChild(para, 'ind', `<w:ind w:left="${val('(?:left|start)') + inset.left}" w:right="${val('(?:right|end)') + inset.right}"${keep ? ' ' + keep : ''}/>`);
}

// xml of a filled word/document.xml -> the same xml with the body text of heading-bar sections lined up with the bars
function alignBarSections(xml) {
  const edits = [];
  let inset = null;
  bodyElements(xml).forEach(el => {
    if (el.xml.startsWith('<w:tbl')) {
      const bar = barInset(el.xml, textWidth(xml, el.start));
      if (bar) inset = bar;
      else if ((el.xml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) || []).some(p => headingLevel(p) === 1)) inset = null; // another kind of section
      return;
    }
    if (!el.xml.startsWith('<w:p') || el.xml.endsWith('/>')) return;
    if (headingLevel(el.xml) === 1) { inset = null; return; }
    if (!inset || !textOf(el.xml).trim() || /<w:(?:drawing|pict|object)\b/.test(el.xml)) return;
    const next = indentPara(el.xml, inset);
    if (next !== el.xml) edits.push({ ...el, next });
  });
  return edits.reverse().reduce((out, e) => out.slice(0, e.start) + e.next + out.slice(e.start + e.xml.length), xml);
}

// zip = PizZip of a filled Solution or Product + Solution proposal
const alignBarSectionText = zip => editDocumentXml(zip, alignBarSections);

module.exports = { bodyElements, barInset, alignBarSections, alignBarSectionText };
