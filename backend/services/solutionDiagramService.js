const { parseDataUrl, normalize } = require('./diagramService');
const { diagramParagraph } = require('./ooxml');

// The solution diagram the rep uploads on the Solution proposal edit screen (Phase 2 #9).
//   template  a {@solutionDiagram} paragraph where the picture goes (the Solution template has it under the BOQ table of "Proposed solution")
//   stored    fields.__meta.solutionDiagram = a PNG / JPEG data URL, saved with the proposal like the customer logo (every version keeps its own)
//   printed   centred, fitted to the text width; no diagram = the tag's paragraph is dropped (no empty line)
// The tag is not a text field: it is left out of the edit form's schema and of what the AI agent is asked to fill.

const TAG = 'solutionDiagram';
const META_FIELD = 'solutionDiagram';
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

// meta after a diagram change: undefined = no change, '' / null = removed, a data URL (PNG, JPG, SVG, WebP ...) = the new diagram, checked and
// stored as PNG / JPEG. Returns a new object; the other picture settings (logo ...) are kept. Throws a 4xx with a message for the screen.
async function withDiagram(meta, change) {
  const next = { ...(isObj(meta) ? meta : {}) };
  if (change === undefined) return next;
  if (change === null || change === '') { delete next[META_FIELD]; return next; }
  let parsed;
  try { parsed = parseDataUrl(change); } catch (e) { throw Object.assign(new Error('The diagram could not be read as an image.'), { status: 400 }); }
  const norm = await normalize(parsed.buf, parsed.mime);
  next[META_FIELD] = `data:image/${norm.ext === 'jpeg' ? 'jpeg' : 'png'};base64,${norm.buf.toString('base64')}`;
  return next;
}

// The heading (section) of the template's diagram place, or null when the template has none
function placeOf(entry) {
  const tag = entry && Array.isArray(entry.tags) ? entry.tags.find(t => t && t.name === TAG) : null;
  return tag ? { section: tag.section || '' } : null;
}

// The raw XML for the {@solutionDiagram} tag: the picture paragraph, or '' (docxtemplater then drops the paragraph)
async function diagramXml(zip, meta) {
  const url = isObj(meta) ? meta[META_FIELD] : '';
  if (!url) return '';
  try {
    const { mime, buf } = parseDataUrl(url);
    const norm = await normalize(buf, mime);
    return diagramParagraph(zip, { name: 'Solution', _image: norm }) || '';
  } catch (e) {
    console.warn('[solutionDiagram] stored diagram not printed:', e.message);
    return '';
  }
}

module.exports = { TAG, META_FIELD, withDiagram, placeOf, diagramXml };
