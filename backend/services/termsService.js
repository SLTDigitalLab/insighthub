const { terms } = require('../proposal/renderSettings');

// Product terms and conditions -> bullet items. Nothing here names a product or contains terms text: the text comes from
// each selected product's `termsAndConditions` (a string, or an array of strings, or empty).

const SENTENCE_SPLIT = new RegExp(terms.sentenceSplit);
const BULLET_PREFIX = new RegExp(terms.bulletPrefix);

// string | array | anything -> trimmed items, one per sentence / line
function splitItems(value) {
  const parts = Array.isArray(value) ? value : [value];
  return parts.flatMap(part => (typeof part === 'string' ? part : '').replace(/\r\n?/g, '\n').split('\n'))
    .flatMap(line => line.replace(BULLET_PREFIX, '').trim().split(SENTENCE_SPLIT))
    .map(s => s.replace(BULLET_PREFIX, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

const words = s => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);

function similarity(a, b) {
  if (!a.size || !b.size) return 0;
  let both = 0;
  a.forEach(w => { if (b.has(w)) both += 1; });
  return both / (a.size + b.size - both);
}

// Removes exact and near duplicates, keeping the first one (so the order of the products is kept)
function dedupe(items) {
  const kept = [];
  items.forEach(item => {
    const w = words(item);
    if (!w.length) return;
    const set = new Set(w);
    const key = w.join(' ');
    if (kept.some(k => k.key === key || similarity(k.set, set) >= terms.nearDuplicate)) return;
    kept.push({ item, key, set });
  });
  return kept.map(k => k.item);
}

// One product's terms as a single paragraph (an array is joined with spaces); '' when it has none
const termsOf = product => {
  const v = product && product.termsAndConditions;
  return (Array.isArray(v) ? v.filter(s => typeof s === 'string').join(' ') : (typeof v === 'string' ? v : '')).replace(/\s+/g, ' ').trim();
};

// The rows of the productTerms field for the selected products (in order); also the fallback for a proposal saved without them
const termsRows = products => (products || []).filter(Boolean).map(p => ({ id: p.id, name: String(p.name == null ? '' : p.name).trim(), terms: termsOf(p) }));

// products: catalogue entries in the order they were selected. [] when none of them has terms.
const termsItems = products => dedupe((products || []).flatMap(p => splitItems(p && p.termsAndConditions)));

// the edit screen keeps the terms as text, one bullet per line
const termsText = products => termsItems(products).join('\n');
// (each line stays one bullet, even when the rep wrote more than one sentence in it)
const textItems = text => dedupe(String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(BULLET_PREFIX, '').replace(/\s+/g, ' ').trim()).filter(Boolean));

// ---- Alignment of the TERMS AND CONDITIONS section (Phase 2 v3: all terms text justified) -----------------------------------------
// When a proposal is filled, every paragraph of the template's terms section is set to terms.textAlign (justified): from the heading
// whose text matches terms.headingPattern up to the next heading of the same or a higher level. So templates already uploaded print
// justified terms without being uploaded again. A short title line looks the same justified or left (only wrapped lines are stretched),
// so titles need no special case. Centred / right-aligned paragraphs and headings are left alone. Only word/document.xml is changed;
// a template without such a heading is unchanged.
const PARA = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
const textOf = p => (p.match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('');
const HEADING_PATTERN = new RegExp(terms.headingPattern, 'i');
// pPr children that come after w:jc in Word's fixed order
const AFTER_JC = ['textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr', 'sectPr', 'pPrChange'];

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

function withJc(para, jc) {
  const jcXml = `<w:jc w:val="${jc}"/>`;
  const open = para.match(/^<w:p\b[^>]*>/)[0];
  const pPr = para.match(/<w:pPr>[\s\S]*?<\/w:pPr>|<w:pPr\/>/);
  if (!pPr || pPr.index !== open.length) return open + `<w:pPr>${jcXml}</w:pPr>` + para.slice(open.length);
  let p = pPr[0] === '<w:pPr/>' ? `<w:pPr>${jcXml}</w:pPr>` : null;
  // the paragraph mark's own w:rPr (and a section break) may hold no w:jc, so only a direct child jc is replaced
  const own = pPr[0].replace(/<w:rPr>[\s\S]*?<\/w:rPr>|<w:sectPr\b[\s\S]*?<\/w:sectPr>/g, m => ' '.repeat(m.length));
  const jcAt = own.search(/<w:jc\b[^>]*\/>/);
  if (!p && jcAt !== -1) { const len = own.slice(jcAt).match(/^<w:jc\b[^>]*\/>/)[0].length; p = pPr[0].slice(0, jcAt) + jcXml + pPr[0].slice(jcAt + len); }
  if (!p) {
    const at = AFTER_JC.map(n => own.search(new RegExp(`<w:${n}\\b`))).filter(i => i > 0);
    const i = at.length ? Math.min(...at) : pPr[0].length - '</w:pPr>'.length;
    p = pPr[0].slice(0, i) + jcXml + pPr[0].slice(i);
  }
  return para.slice(0, pPr.index) + p + para.slice(pPr.index + pPr[0].length);
}

// the alignment a paragraph has of its own (its pPr, not the paragraph mark's rPr), '' when none
const ownJc = para => {
  const pPr = (para.match(/<w:pPr>[\s\S]*?<\/w:pPr>/) || [''])[0].replace(/<w:rPr>[\s\S]*?<\/w:rPr>/g, '');
  return (pPr.match(/<w:jc w:val="(\w+)"/) || [])[1] || '';
};

// xml of word/document.xml -> the same xml with the terms section's paragraphs aligned (unchanged when there is no terms heading)
function alignTermsSection(xml, jc = terms.textAlign) {
  if (!jc) return xml;
  const paras = [];
  let m;
  PARA.lastIndex = 0;
  while ((m = PARA.exec(xml)) !== null) paras.push({ start: m.index, xml: m[0], level: headingLevel(m[0]), text: textOf(m[0]).trim() });
  const open = paras.findIndex(p => p.level && HEADING_PATTERN.test(p.text));
  if (open === -1) return xml;
  let close = paras.findIndex((p, i) => i > open && p.level && p.level <= paras[open].level);
  if (close === -1) close = paras.length;
  const body = paras.slice(open + 1, close).filter(p => p.text && !p.level && ['', 'left', 'start', 'both', 'distribute'].includes(ownJc(p.xml)) && ownJc(p.xml) !== jc);
  let out = xml;
  body.slice().reverse().forEach(p => { out = out.slice(0, p.start) + withJc(p.xml, jc) + out.slice(p.start + p.xml.length); });
  return out;
}

// zip = PizZip of a template about to be filled (Product, Solution and Product + Solution)
function justifyTerms(zip) {
  const main = zip.file('word/document.xml');
  if (!main) return;
  const xml = main.asText();
  const next = alignTermsSection(xml);
  if (next !== xml) zip.file('word/document.xml', next);
}

module.exports = { splitItems, dedupe, termsItems, termsText, textItems, termsOf, termsRows, alignTermsSection, justifyTerms };
