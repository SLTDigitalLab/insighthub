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

// ---- Alignment of the per-product terms loop ({#loop} title, text {/loop}) ------------------------------------------------------
// The loop's paragraphs are the template author's own; the terms TEXT lines are set to terms.textAlign (justified) when a proposal is
// filled, so templates already uploaded print justified terms without being uploaded again. With more than one line the first is the
// title and keeps its alignment. Only word/document.xml is read; a template without the loop is unchanged.
const PARA = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
const textOf = p => (p.match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('');
// pPr children that come after w:jc in Word's fixed order
const AFTER_JC = ['textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr', 'sectPr', 'pPrChange'];

function withJc(para, jc) {
  const jcXml = `<w:jc w:val="${jc}"/>`;
  const open = para.match(/^<w:p\b[^>]*>/)[0];
  const pPr = para.match(/<w:pPr>[\s\S]*?<\/w:pPr>|<w:pPr\/>/);
  if (!pPr || pPr.index !== open.length) return open + `<w:pPr>${jcXml}</w:pPr>` + para.slice(open.length);
  let p = pPr[0] === '<w:pPr/>' ? `<w:pPr>${jcXml}</w:pPr>` : null;
  if (!p && /<w:jc\b[^>]*\/>/.test(pPr[0])) p = pPr[0].replace(/<w:jc\b[^>]*\/>/, jcXml);
  if (!p) {
    const at = AFTER_JC.map(n => pPr[0].search(new RegExp(`<w:${n}\\b`))).filter(i => i > 0);
    const i = at.length ? Math.min(...at) : pPr[0].length - '</w:pPr>'.length;
    p = pPr[0].slice(0, i) + jcXml + pPr[0].slice(i);
  }
  return para.slice(0, pPr.index) + p + para.slice(pPr.index + pPr[0].length);
}

// xml of word/document.xml -> the same xml with the loop's text lines aligned (unchanged when the loop is not there)
function alignTermsLoop(xml, loop, jc = terms.textAlign) {
  if (!jc || !loop || !xml.includes(`{#${loop}}`)) return xml;
  const paras = [];
  let m;
  PARA.lastIndex = 0;
  while ((m = PARA.exec(xml)) !== null) paras.push({ start: m.index, xml: m[0], text: textOf(m[0]).trim() });
  const open = paras.findIndex(p => p.text === `{#${loop}}`);
  const close = paras.findIndex((p, i) => i > open && p.text === `{/${loop}}`);
  if (open === -1 || close === -1) return xml;
  const lines = paras.slice(open + 1, close).filter(p => p.text);
  const text = lines.length > 1 ? lines.slice(1) : lines;
  let out = xml;
  text.slice().reverse().forEach(p => { out = out.slice(0, p.start) + withJc(p.xml, jc) + out.slice(p.start + p.xml.length); });
  return out;
}

// zip = PizZip of a template about to be filled
function justifyTermsLoop(zip, loop) {
  const main = zip.file('word/document.xml');
  if (!main) return;
  const xml = main.asText();
  const next = alignTermsLoop(xml, loop);
  if (next !== xml) zip.file('word/document.xml', next);
}

module.exports = { splitItems, dedupe, termsItems, termsText, textItems, termsOf, termsRows, alignTermsLoop, justifyTermsLoop };
