// Small helpers for render-time layout fixes on word/document.xml as text: the paragraphs of the document, their heading level,
// and the body paragraphs of the section under a heading. Used by termsService (justified terms) and signatureColumnsService.
// Only top-level paragraph text is read; nothing here names a proposal field or contains proposal wording.

const PARA = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
const textOf = p => (p.match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('');

// heading level of a paragraph (1 = Heading 1 / outline level 0), 0 when it is not a heading; contents (TOC) lines are not headings
function headingLevel(para) {
  const style = (para.match(/<w:pStyle w:val="([^"]+)"/) || [])[1] || '';
  if (/^toc/i.test(style)) return 0;
  const outline = para.match(/<w:outlineLvl w:val="(\d)"/);
  if (outline && Number(outline[1]) < 9) return Number(outline[1]) + 1;
  const named = style.match(/^(?:heading|berschrift|titre)\s*(\d)$/i);
  if (named) return Number(named[1]);
  return /^title$/i.test(style) ? 1 : 0;
}

// [{ start, xml, level, text }] of every paragraph, in document order
function paragraphsOf(xml) {
  const out = [];
  let m;
  PARA.lastIndex = 0;
  while ((m = PARA.exec(xml)) !== null) out.push({ start: m.index, xml: m[0], level: headingLevel(m[0]), text: textOf(m[0]).trim() });
  return out;
}

// The non-heading paragraphs with text of the section under the first heading whose text matches `pattern`, up to the next heading
// of the same or a higher level. [] when there is no such heading.
function sectionBody(xml, pattern) {
  const paras = paragraphsOf(xml);
  const open = paras.findIndex(p => p.level && pattern.test(p.text));
  if (open === -1) return [];
  let close = paras.findIndex((p, i) => i > open && p.level && p.level <= paras[open].level);
  if (close === -1) close = paras.length;
  return paras.slice(open + 1, close).filter(p => p.text && !p.level);
}

// Replaces paragraphs (from sectionBody / paragraphsOf, with their original `start`) by edit(p.xml); later ones first so offsets hold
function replaceParagraphs(xml, paras, edit) {
  let out = xml;
  paras.slice().sort((a, b) => b.start - a.start).forEach(p => {
    const next = edit(p.xml);
    if (next !== p.xml) out = out.slice(0, p.start) + next + out.slice(p.start + p.xml.length);
  });
  return out;
}

// pPr children in Word's fixed order (ECMA-376 CT_PPrBase), to insert a new child at the right place
const PPR_ORDER = ['pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl', 'numPr', 'suppressLineNumbers', 'pBdr', 'shd', 'tabs',
  'suppressAutoHyphens', 'kinsoku', 'wordWrap', 'overflowPunct', 'topLinePunct', 'autoSpaceDE', 'autoSpaceDN', 'bidi', 'adjustRightInd', 'snapToGrid',
  'spacing', 'ind', 'contextualSpacing', 'mirrorIndents', 'suppressOverlap', 'jc', 'textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl',
  'divId', 'cnfStyle', 'rPr', 'sectPr', 'pPrChange'];

// The paragraph with its own (direct) pPr child `name` set to `childXml`: replaced when there is one, otherwise inserted in order.
// The paragraph mark's w:rPr and a section break are never looked into.
function withPPrChild(para, name, childXml) {
  const open = para.match(/^<w:p\b[^>]*>/)[0];
  const pPr = para.match(/<w:pPr>[\s\S]*?<\/w:pPr>|<w:pPr\/>/);
  if (!pPr || pPr.index !== open.length) return open + `<w:pPr>${childXml}</w:pPr>` + para.slice(open.length);
  if (pPr[0] === '<w:pPr/>') return para.slice(0, pPr.index) + `<w:pPr>${childXml}</w:pPr>` + para.slice(pPr.index + pPr[0].length);
  // blank out the parts that may hold children of the same name that are not ours
  const own = pPr[0].replace(/<w:rPr>[\s\S]*?<\/w:rPr>|<w:sectPr\b[\s\S]*?<\/w:sectPr>|<w:pPrChange\b[\s\S]*?<\/w:pPrChange>/g, m => ' '.repeat(m.length));
  const existing = own.match(new RegExp(`<w:${name}\\b[^>]*/>|<w:${name}\\b[^>]*>[\\s\\S]*?</w:${name}>`));
  let next;
  if (existing) next = pPr[0].slice(0, existing.index) + childXml + pPr[0].slice(existing.index + existing[0].length);
  else {
    const after = PPR_ORDER.slice(PPR_ORDER.indexOf(name) + 1).map(n => own.search(new RegExp(`<w:${n}\\b`))).filter(i => i > 0);
    const at = after.length ? Math.min(...after) : pPr[0].length - '</w:pPr>'.length;
    next = pPr[0].slice(0, at) + childXml + pPr[0].slice(at);
  }
  return para.slice(0, pPr.index) + next + para.slice(pPr.index + pPr[0].length);
}

// the value of the paragraph's own (direct) pPr child attribute, e.g. ownPPrVal(p, 'jc') -> 'left'; '' when none
function ownPPrVal(para, name) {
  const pPr = (para.match(/<w:pPr>[\s\S]*?<\/w:pPr>/) || [''])[0].replace(/<w:rPr>[\s\S]*?<\/w:rPr>|<w:sectPr\b[\s\S]*?<\/w:sectPr>|<w:pPrChange\b[\s\S]*?<\/w:pPrChange>/g, '');
  return (pPr.match(new RegExp(`<w:${name} w:val="([^"]*)"`)) || [])[1] || '';
}

// Runs a (string -> string) fix over word/document.xml of a PizZip
function editDocumentXml(zip, fix) {
  const main = zip.file('word/document.xml');
  if (!main) return;
  const xml = main.asText();
  const next = fix(xml);
  if (next !== xml) zip.file('word/document.xml', next);
}

module.exports = { PARA, textOf, headingLevel, paragraphsOf, sectionBody, replaceParagraphs, withPPrChild, ownPPrVal, editDocumentXml };
